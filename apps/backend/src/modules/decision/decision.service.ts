import type { Page } from '../../common/page.js';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { renderDecisionReport } from '@autopsy/analysis-engine';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';
import type { DecideStatus, RecordDecision } from './schemas.js';

/**
 * What was decided and why. The text is never edited: a decision that no
 * longer holds is superseded by another.
 */
@Injectable()
export class DecisionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string, projectId: string, page: Page) {
    await this.access.project(userId, projectId, 'VIEWER');
    return this.prisma.decision.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: page.limit,
      skip: page.offset,
    });
  }

  async record(userId: string, projectId: string, input: RecordDecision) {
    const { workspaceId } = await this.access.project(
      userId,
      projectId,
      'EDITOR',
    );
    const evidenceIds = [...new Set(input.evidenceIds)];
    const assumptionIds = [...new Set(input.assumptionIds)];
    // Counted within this project, so another project's record is "unknown".
    const found =
      (await this.prisma.evidence.count({
        where: { projectId, id: { in: evidenceIds } },
      })) +
      (await this.prisma.assumption.count({
        where: { projectId, id: { in: assumptionIds } },
      }));
    if (found !== evidenceIds.length + assumptionIds.length) {
      throw new UnprocessableEntityException({
        code: 'UNKNOWN_REFERENCE',
        message: 'Cite evidence and assumptions of this project only',
      });
    }
    const decision = await this.prisma.decision.create({
      data: {
        ...input,
        evidenceIds,
        assumptionIds,
        projectId,
        createdById: userId,
      },
    });
    await this.audit.record({
      action: 'decision.record',
      actorId: userId,
      workspaceId,
      targetId: decision.id,
    });
    return decision;
  }

  async setStatus(userId: string, id: string, change: DecideStatus) {
    const { decision, workspaceId } = await this.find(userId, id, 'EDITOR');
    let supersededById: string | undefined;
    if (change.status === 'SUPERSEDED') {
      supersededById = change.supersededById;
      const successor = await this.prisma.decision.count({
        where: {
          id: supersededById,
          projectId: decision.projectId,
          status: 'ACCEPTED',
          NOT: { id },
        },
      });
      if (!successor) {
        throw new UnprocessableEntityException({
          code: 'BAD_SUCCESSOR',
          message: 'Choose another accepted decision of this project',
        });
      }
    }
    // The condition is part of the update, so two changes cannot both apply.
    const from = change.status === 'SUPERSEDED' ? 'ACCEPTED' : 'PROPOSED';
    const { count } = await this.prisma.decision.updateMany({
      where: { id, status: from },
      data: { status: change.status, supersededById },
    });
    if (!count) {
      throw new ConflictException({
        code: 'BAD_STATUS_CHANGE',
        message: `Only a ${from.toLowerCase()} decision can become ${change.status.toLowerCase()}`,
      });
    }
    await this.audit.record({
      action: 'decision.status',
      actorId: userId,
      workspaceId,
      targetId: id,
    });
    return this.prisma.decision.findUniqueOrThrow({ where: { id } });
  }

  async report(userId: string, id: string) {
    const { decision, workspaceId } = await this.find(userId, id, 'VIEWER');
    const { projectId } = decision;
    const [project, evidence, assumptions, successor] = await Promise.all([
      this.prisma.project.findUniqueOrThrow({ where: { id: projectId } }),
      this.prisma.evidence.findMany({
        where: { projectId, id: { in: decision.evidenceIds } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.assumption.findMany({
        where: { projectId, id: { in: decision.assumptionIds } },
        orderBy: { createdAt: 'asc' },
      }),
      decision.supersededById
        ? this.prisma.decision.findUnique({
            where: { id: decision.supersededById },
          })
        : null,
    ]);
    await this.audit.record({
      action: 'report.export',
      actorId: userId,
      workspaceId,
      targetId: id,
    });
    return {
      fileName: `decision-${id.slice(0, 8)}.md`,
      markdown: renderDecisionReport({
        projectName: project.name,
        title: decision.title,
        status: decision.status,
        decidedOn: decision.createdAt.toISOString().slice(0, 10),
        generatedAt: new Date().toISOString(),
        context: decision.context,
        decision: decision.decision,
        consequences: decision.consequences,
        reviewCondition: decision.reviewCondition,
        alternatives: decision.alternatives as RecordDecision['alternatives'],
        supersededBy: successor?.title,
        evidence: evidence.map((e) => ({
          ...e,
          retired: e.retiredAt !== null,
        })),
        assumptions: assumptions.map((a) => ({
          ...a,
          reviewDate: a.reviewDate.toISOString().slice(0, 10),
        })),
      }),
    };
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
