import { Injectable, NotFoundException } from '@nestjs/common';
import { replayDecision } from '@autopsy/analysis-engine';
import type { ArchitectureGraph } from '@autopsy/domain';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';
import type { RecordReplay } from './schemas.js';

/** Revisits a decision against what is known now. The decision is untouched. */
@Injectable()
export class ReplayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  async preview(userId: string, decisionId: string) {
    const { decision } = await this.find(userId, decisionId, 'VIEWER');
    return this.observe(decision);
  }

  async list(userId: string, decisionId: string) {
    await this.find(userId, decisionId, 'VIEWER');
    return this.prisma.decisionReplay.findMany({
      where: { decisionId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  /** The observations are taken here, never from the caller. */
  async record(userId: string, decisionId: string, input: RecordReplay) {
    const { decision, workspaceId } = await this.find(
      userId,
      decisionId,
      'EDITOR',
    );
    const observations = await this.observe(decision);
    const replay = await this.prisma.decisionReplay.create({
      data: {
        ...input,
        decisionId,
        observations: observations as unknown as Prisma.InputJsonValue,
        createdById: userId,
      },
    });
    await this.audit.record({
      action: 'decision.replay',
      actorId: userId,
      workspaceId,
      targetId: replay.id,
    });
    return replay;
  }

  private async observe(decision: {
    projectId: string;
    createdAt: Date;
    evidenceIds: string[];
    assumptionIds: string[];
  }) {
    const { projectId, createdAt } = decision;
    const published = async (before?: Date) => {
      const version = await this.prisma.architectureVersion.findFirst({
        where: {
          projectId,
          status: 'PUBLISHED',
          publishedAt: before ? { lte: before } : undefined,
        },
        orderBy: { number: 'desc' },
      });
      return version
        ? {
            number: version.number!,
            graph: version.snapshot as unknown as ArchitectureGraph,
          }
        : undefined;
    };
    const cited = await this.prisma.evidence.findMany({
      where: { projectId, id: { in: decision.evidenceIds } },
      orderBy: { createdAt: 'asc' },
    });
    const contradicting = await this.prisma.evidence.findMany({
      where: {
        projectId,
        elementId: { in: cited.map((e) => e.elementId) },
        stance: 'CONTRADICTS',
        retiredAt: null,
        createdAt: { gt: createdAt },
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    const assumptions = await this.prisma.assumption.findMany({
      where: { projectId, id: { in: decision.assumptionIds } },
      orderBy: { createdAt: 'asc' },
    });
    return replayDecision({
      today: new Date().toISOString().slice(0, 10),
      baseline: await published(createdAt),
      current: await published(),
      cited: cited.map((e) => ({
        summary: e.summary,
        retired: e.retiredAt !== null,
      })),
      contradicting,
      assumptions: assumptions.map((a) => ({
        statement: a.statement,
        status: a.status,
        reviewDate: a.reviewDate.toISOString().slice(0, 10),
      })),
    });
  }

  private async find(userId: string, id: string, role: 'VIEWER' | 'EDITOR') {
    const decision = await this.prisma.decision.findUnique({ where: { id } });
    if (!decision) throw new NotFoundException();
    const { workspaceId } = await this.access.project(
      userId,
      decision.projectId,
      role,
    );
    return { decision, workspaceId };
  }
}
