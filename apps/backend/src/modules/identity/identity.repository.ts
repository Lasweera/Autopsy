import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';

@Injectable()
export class IdentityRepository {
  constructor(private readonly prisma: PrismaService) {}

  findUserByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email } });
  }

  /** A new account starts as the owner of its own workspace. */
  async createUserWithWorkspace(email: string, passwordHash: string) {
    const member = await this.prisma.workspaceMember.create({
      data: {
        role: 'OWNER',
        user: { create: { email, passwordHash } },
        workspace: { create: { name: 'My workspace' } },
      },
    });
    return { userId: member.userId, workspaceId: member.workspaceId };
  }

  async createSession(userId: string, tokenHash: string, expiresAt: Date) {
    await this.prisma.session.deleteMany({
      where: { userId, expiresAt: { lte: new Date() } },
    });
    await this.prisma.session.create({
      data: { userId, tokenHash, expiresAt },
    });
  }

  findSession(tokenHash: string) {
    return this.prisma.session.findFirst({
      where: { tokenHash, expiresAt: { gt: new Date() } },
      select: { id: true, userId: true },
    });
  }

  async deleteSession(id: string) {
    await this.prisma.session.deleteMany({ where: { id } });
  }

  findUser(id: string) {
    return this.prisma.user.findUniqueOrThrow({ where: { id } });
  }

  /** Changes the password and ends every session but the one kept. */
  async setPassword(userId: string, passwordHash: string, keep: string) {
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash },
      }),
      this.prisma.session.deleteMany({ where: { userId, NOT: { id: keep } } }),
    ]);
  }

  async deleteSessions(userId: string) {
    await this.prisma.session.deleteMany({ where: { userId } });
  }
}
