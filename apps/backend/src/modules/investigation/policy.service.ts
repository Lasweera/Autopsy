import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';
import type { CreatePolicy } from './policy.schemas.js';

/** Enough for any real project, and keeps a run bounded. */
const MOST = 50;

@Injectable()
export class PolicyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string, projectId: string) {
    await this.access.project(userId, projectId, 'VIEWER');
    return this.prisma.policyRule.findMany({
      where: { projectId, retiredAt: null },
      orderBy: { createdAt: 'asc' },
    });
  }

  async create(userId: string, projectId: string, input: CreatePolicy) {
    const { workspaceId } = await this.access.project(
      userId,
      projectId,
      'ADMIN',
    );
    const active = await this.prisma.policyRule.count({
      where: { projectId, retiredAt: null },
    });
    if (active >= MOST) {
      throw new ConflictException({
        code: 'TOO_MANY_POLICIES',
        message: `A project has at most ${MOST} policies`,
      });
    }
    const policy = await this.prisma.policyRule.create({
      data: { ...input, projectId, createdById: userId },
    });
    await this.audit.record({
      action: 'policy.create',
      actorId: userId,
      workspaceId,
      targetId: policy.id,
    });
    return policy;
  }

  async retire(userId: string, projectId: string, policyId: string) {
    const { workspaceId } = await this.access.project(
      userId,
      projectId,
      'ADMIN',
    );
    const { count } = await this.prisma.policyRule.updateMany({
      where: { id: policyId, projectId, retiredAt: null },
      data: { retiredAt: new Date() },
    });
    if (!count) throw new NotFoundException();
    await this.audit.record({
      action: 'policy.retire',
      actorId: userId,
      workspaceId,
      targetId: policyId,
    });
  }
}
