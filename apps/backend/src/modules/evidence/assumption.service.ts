import type { Page } from '../../common/page.js';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';
import type {
  RecordAssumption,
  ReviewAssumption,
} from './assumption.schemas.js';

const day = (date: string) => new Date(`${date}T00:00:00Z`);

/** Explicit beliefs that nobody has proved yet. They are never deleted. */
@Injectable()
export class AssumptionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string, projectId: string, page: Page) {
    await this.access.project(userId, projectId, 'VIEWER');
    return this.prisma.assumption.findMany({
      where: { projectId },
      orderBy: [{ reviewDate: 'asc' }, { createdAt: 'asc' }],
      take: page.limit,
      skip: page.offset,
    });
  }

  async record(userId: string, versionId: string, input: RecordAssumption) {
    const { projectId, workspaceId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    const elementIds = [...new Set(input.elementIds)];
    const assumption = await this.prisma.assumption.create({
      data: {
        ...input,
        elementIds,
        elementLabels: await this.labels(versionId, elementIds),
        reviewDate: day(input.reviewDate),
        projectId,
        createdById: userId,
      },
    });
    await this.audit.record({
      action: 'assumption.record',
      actorId: userId,
      workspaceId,
      targetId: assumption.id,
    });
    return assumption;
  }

  async review(userId: string, id: string, changes: ReviewAssumption) {
    const found = await this.prisma.assumption.findUnique({ where: { id } });
    if (!found) throw new NotFoundException();
    const { workspaceId } = await this.access.project(
      userId,
      found.projectId,
      'EDITOR',
    );
    const assumption = await this.prisma.assumption.update({
      where: { id },
      data: {
        status: changes.status,
        reviewDate: changes.reviewDate && day(changes.reviewDate),
      },
    });
    await this.audit.record({
      action: 'assumption.review',
      actorId: userId,
      workspaceId,
      targetId: id,
    });
    return assumption;
  }

  /** Names are copied, so the list reads well after the graph changes. */
  private async labels(versionId: string, ids: string[]) {
    const where = { versionId, id: { in: ids } };
    const nodes = await this.prisma.architectureNode.findMany({
      where: { versionId },
      select: { id: true, name: true },
    });
    const edges = await this.prisma.architectureEdge.findMany({ where });
    const names = new Map(nodes.map((n) => [n.id, n.name]));
    const labels = new Map(names);
    for (const e of edges) {
      labels.set(
        e.id,
        `${names.get(e.sourceNodeId)} → ${names.get(e.targetNodeId)}`,
      );
    }
    return ids.map((id) => {
      const label = labels.get(id);
      if (!label)
        throw new NotFoundException('No such element in this version');
      return label;
    });
  }
}
