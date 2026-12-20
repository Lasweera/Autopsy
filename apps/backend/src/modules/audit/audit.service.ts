import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';

export interface AuditEntry {
  action: string;
  actorId?: string;
  workspaceId?: string;
  targetId?: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry) {
    await this.prisma.auditEvent.create({ data: entry });
  }
}
