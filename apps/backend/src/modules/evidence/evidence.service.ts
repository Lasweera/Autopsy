import type { Page } from '../../common/page.js';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';
import type { RecordEvidence } from './schemas.js';

/**
 * The ledger. Records belong to a project and point at a component or
 * relationship by its ID, which is stable across versions. They are retired,
 * never edited or deleted.
 */
@Injectable()
export class EvidenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string, versionId: string, page: Page) {
    const { projectId } = await this.access.version(
      userId,
      versionId,
      'VIEWER',
    );
    return this.ledger(projectId, page);
  }

  async listForProject(userId: string, projectId: string, page: Page) {
    await this.access.project(userId, projectId, 'VIEWER');
    return this.ledger(projectId, page);
  }

  private ledger(projectId: string, page: Page) {
    return this.prisma.evidence.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: page.limit,
      skip: page.offset,
    });
  }

  async record(userId: string, versionId: string, input: RecordEvidence) {
    const { projectId, workspaceId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    const where = { versionId, id: input.elementId };
    const found =
      (await this.prisma.architectureNode.count({ where })) +
      (await this.prisma.architectureEdge.count({ where }));
    if (!found) throw new NotFoundException('No such element in this version');
    const evidence = await this.prisma.evidence.create({
      data: { ...input, projectId, recordedById: userId },
    });
    await this.audit.record({
      action: 'evidence.record',
      actorId: userId,
      workspaceId,
      targetId: evidence.id,
    });
    return evidence;
  }

  async retire(userId: string, id: string) {
    const evidence = await this.prisma.evidence.findUnique({ where: { id } });
    if (!evidence) throw new NotFoundException();
    const { workspaceId } = await this.access.project(
      userId,
      evidence.projectId,
      'EDITOR',
    );
    if (evidence.retiredAt) return evidence;
    const retired = await this.prisma.evidence.update({
      where: { id },
      data: { retiredAt: new Date() },
    });
    await this.audit.record({
      action: 'evidence.retire',
      actorId: userId,
      workspaceId,
      targetId: id,
    });
    return retired;
  }
}
