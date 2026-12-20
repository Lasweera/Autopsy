import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { isUniqueViolation } from '../../database/errors.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma, WorkspaceRole } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from './access.service.js';

/** Roles an administrator may give and take away. An owner may do any. */
const BY_ADMIN: WorkspaceRole[] = ['EDITOR', 'VIEWER'];

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string, workspaceId: string) {
    await this.access.workspace(userId, workspaceId, 'VIEWER');
    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: { user: { select: { email: true } } },
      orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }],
    });
    return members.map((m) => ({
      userId: m.userId,
      email: m.user.email,
      role: m.role,
      you: m.userId === userId,
    }));
  }

  /** Adds someone who already has an account. No invitation is sent. */
  async add(
    actorId: string,
    workspaceId: string,
    email: string,
    role: WorkspaceRole,
  ) {
    await this.access.workspace(actorId, workspaceId, 'ADMIN');
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    await this.change(actorId, workspaceId, async (tx, actor) => {
      this.mayManage(actor, role);
      if (!user) {
        throw new UnprocessableEntityException({
          code: 'NO_SUCH_ACCOUNT',
          message:
            'No account has that email. Ask them to create one, then add them',
        });
      }
      try {
        await tx.workspaceMember.create({
          data: { workspaceId, userId: user.id, role },
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        throw new ConflictException({
          code: 'ALREADY_MEMBER',
          message: 'They are already a member',
        });
      }
    });
    await this.record('member.add', actorId, workspaceId, user!.id);
    return { userId: user!.id, email, role, you: false };
  }

  async setRole(
    actorId: string,
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
  ) {
    await this.access.workspace(actorId, workspaceId, 'ADMIN');
    await this.change(actorId, workspaceId, async (tx, actor) => {
      const current = await this.member(tx, workspaceId, userId);
      this.mayManage(actor, current);
      this.mayManage(actor, role);
      if (current === 'OWNER' && role !== 'OWNER') {
        await this.keepAnOwner(tx, workspaceId);
      }
      await tx.workspaceMember.update({
        where: { workspaceId_userId: { workspaceId, userId } },
        data: { role },
      });
    });
    await this.record('member.role', actorId, workspaceId, userId);
    return { userId, role };
  }

  /** Removes a member. Anyone may remove themselves. */
  async remove(actorId: string, workspaceId: string, userId: string) {
    const leaving = actorId === userId;
    await this.access.workspace(
      actorId,
      workspaceId,
      leaving ? 'VIEWER' : 'ADMIN',
    );
    await this.change(actorId, workspaceId, async (tx, actor) => {
      const current = await this.member(tx, workspaceId, userId);
      if (!leaving) this.mayManage(actor, current);
      if (current === 'OWNER') await this.keepAnOwner(tx, workspaceId);
      await tx.workspaceMember.delete({
        where: { workspaceId_userId: { workspaceId, userId } },
      });
    });
    await this.record('member.remove', actorId, workspaceId, userId);
  }

  /**
   * One change at a time per workspace, with the actor's role read again
   * inside the lock, so two requests cannot remove the last owner between them.
   */
  private change(
    actorId: string,
    workspaceId: string,
    work: (tx: Prisma.TransactionClient, actor: WorkspaceRole) => Promise<void>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Workspace" WHERE id = ${workspaceId}::uuid FOR UPDATE`;
      await work(tx, await this.member(tx, workspaceId, actorId));
    });
  }

  private async member(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    userId: string,
  ) {
    const found = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });
    if (!found) throw new NotFoundException();
    return found.role;
  }

  private mayManage(actor: WorkspaceRole, role: WorkspaceRole) {
    if (actor === 'OWNER') return;
    if (actor !== 'ADMIN' || !BY_ADMIN.includes(role)) {
      throw new ForbiddenException('Your role does not allow this');
    }
  }

  private async keepAnOwner(tx: Prisma.TransactionClient, workspaceId: string) {
    const owners = await tx.workspaceMember.count({
      where: { workspaceId, role: 'OWNER' },
    });
    if (owners < 2) {
      throw new ConflictException({
        code: 'LAST_OWNER',
        message: 'A workspace needs at least one owner',
      });
    }
  }

  private record(
    action: string,
    actorId: string,
    workspaceId: string,
    targetId: string,
  ) {
    return this.audit.record({ action, actorId, workspaceId, targetId });
  }
}
