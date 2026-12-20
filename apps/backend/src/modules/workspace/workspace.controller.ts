import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { page, type Page } from '../../common/page.js';
import { CurrentUser, type Principal } from '../../common/http.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from './access.service.js';

const Create = z.strictObject({ name: z.string().trim().min(1).max(120) });

@Controller('workspaces')
export class WorkspaceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  @Get()
  async list(@CurrentUser() { userId }: Principal) {
    const rows = await this.prisma.workspaceMember.findMany({
      where: { userId },
      include: { workspace: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(({ workspace, role }) => ({
      id: workspace.id,
      name: workspace.name,
      role,
    }));
  }

  @Post()
  async create(
    @CurrentUser() { userId }: Principal,
    @Body({ schema: Create }) { name }: z.infer<typeof Create>,
  ) {
    const workspace = await this.prisma.workspace.create({
      data: { name, members: { create: { userId, role: 'OWNER' } } },
    });
    await this.audit.record({
      action: 'workspace.create',
      actorId: userId,
      workspaceId: workspace.id,
    });
    return { id: workspace.id, name, role: 'OWNER' };
  }

  @Patch(':id')
  async rename(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: Create }) { name }: z.infer<typeof Create>,
  ) {
    await this.access.workspace(userId, id, 'ADMIN');
    await this.prisma.workspace.update({ where: { id }, data: { name } });
    await this.audit.record({
      action: 'workspace.rename',
      actorId: userId,
      workspaceId: id,
    });
    return { id, name };
  }

  /** Who did what in this workspace, newest first. Sign-ins are not here. */
  @Get(':id/activity')
  async activity(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: page(100) }) paging: Page,
  ) {
    await this.access.workspace(userId, id, 'ADMIN');
    const events = await this.prisma.auditEvent.findMany({
      where: { workspaceId: id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: paging.limit,
      skip: paging.offset,
    });
    const users = await this.prisma.user.findMany({
      where: { id: { in: events.flatMap((e) => e.actorId ?? []) } },
      select: { id: true, email: true },
    });
    const emails = new Map(users.map((u) => [u.id, u.email]));
    return events.map((e) => ({
      action: e.action,
      actor: emails.get(e.actorId ?? '') ?? null,
      targetId: e.targetId,
      createdAt: e.createdAt,
    }));
  }
}
