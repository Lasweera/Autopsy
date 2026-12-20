import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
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
}
