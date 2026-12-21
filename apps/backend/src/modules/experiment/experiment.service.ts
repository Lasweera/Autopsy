import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEPENDENCY_EDGE_TYPES, type ArchitectureGraph } from '@autopsy/domain';
import type { Page } from '../../common/page.js';
import type { Env } from '../../config/env.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';
import {
  buildPlan,
  predict,
  type Parameters,
  type Template,
} from './templates.js';

export interface RequestExperiment {
  edgeId: string;
  template: Template;
  parameters: Parameters;
}

/**
 * Requests, approvals and the record of what was measured. This service never
 * touches Docker: a separate runner process does, for approved experiments
 * only.
 */
@Injectable()
export class ExperimentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  status() {
    return { enabled: this.config.get('EXPERIMENTS', { infer: true }) };
  }

  async request(userId: string, versionId: string, input: RequestExperiment) {
    const { projectId, workspaceId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    if (!this.status().enabled) {
      throw new ConflictException({
        code: 'EXPERIMENTS_DISABLED',
        message: 'Experiments are switched off on this server',
      });
    }
    const version = await this.prisma.architectureVersion.findUniqueOrThrow({
      where: { id: versionId },
      select: { status: true, snapshot: true },
    });
    if (version.status !== 'PUBLISHED') {
      throw new ConflictException({
        code: 'VERSION_NOT_PUBLISHED',
        message: 'Publish the version before testing part of it',
      });
    }
    const graph = version.snapshot as unknown as ArchitectureGraph;
    const edge = graph.edges.find((e) => e.id === input.edgeId);
    if (!edge || !DEPENDENCY_EDGE_TYPES.has(edge.type)) {
      throw new NotFoundException('No such dependency in this version');
    }
    if (input.template === 'ADD_LATENCY' && !input.parameters.addedLatencyMs) {
      throw new ConflictException({
        code: 'NEEDS_LATENCY',
        message: 'Say how much latency to add',
      });
    }
    const name = (id: string) => ({
      id,
      name: graph.nodes.find((n) => n.id === id)?.name ?? id,
    });
    const plan = buildPlan({
      template: input.template,
      source: name(edge.sourceNodeId),
      target: name(edge.targetNodeId),
      parameters: input.parameters,
      prediction: predict(
        graph,
        input.template,
        edge.sourceNodeId,
        edge.targetNodeId,
        input.parameters,
      ),
    });
    const experiment = await this.prisma.experiment.create({
      data: {
        projectId,
        versionId,
        edgeId: input.edgeId,
        template: input.template,
        parameters: input.parameters as unknown as Prisma.InputJsonValue,
        plan: plan as unknown as Prisma.InputJsonValue,
        requestedById: userId,
      },
    });
    await this.record('experiment.request', userId, workspaceId, experiment.id);
    return experiment;
  }

  async list(userId: string, projectId: string, page: Page) {
    await this.access.project(userId, projectId, 'VIEWER');
    return this.prisma.experiment.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: page.limit,
      skip: page.offset,
    });
  }

  async get(userId: string, id: string) {
    const experiment = await this.find(id);
    await this.access.project(userId, experiment.projectId, 'VIEWER');
    return experiment;
  }

  /**
   * An administrator approves, and not the person who asked, unless they are
   * the only member: someone working alone has no one else to ask.
   */
  async approve(userId: string, id: string) {
    const experiment = await this.find(id);
    const { workspaceId } = await this.access.project(
      userId,
      experiment.projectId,
      'ADMIN',
    );
    this.requireStatus(experiment.status, ['DRAFT']);
    const own = experiment.requestedById === userId;
    if (own) {
      const members = await this.prisma.workspaceMember.count({
        where: { workspaceId },
      });
      if (members > 1) {
        throw new ForbiddenException(
          'A different administrator must approve this experiment',
        );
      }
    }
    return this.decide(id, userId, workspaceId, {
      status: 'QUEUED',
      selfApproved: own,
      audit: 'experiment.approve',
    });
  }

  async reject(userId: string, id: string) {
    const experiment = await this.find(id);
    const { workspaceId } = await this.access.project(
      userId,
      experiment.projectId,
      'ADMIN',
    );
    this.requireStatus(experiment.status, ['DRAFT']);
    return this.decide(id, userId, workspaceId, {
      status: 'REJECTED',
      selfApproved: false,
      audit: 'experiment.reject',
    });
  }

  /** Before it starts. A run already under way finishes and is kept. */
  async cancel(userId: string, id: string) {
    const experiment = await this.find(id);
    const { workspaceId } = await this.access.project(
      userId,
      experiment.projectId,
      'EDITOR',
    );
    this.requireStatus(experiment.status, ['DRAFT', 'QUEUED']);
    const { count } = await this.prisma.experiment.updateMany({
      where: { id, status: { in: ['DRAFT', 'QUEUED'] } },
      data: { status: 'CANCELLED', finishedAt: new Date() },
    });
    if (!count) this.requireStatus('RUNNING', []);
    await this.record('experiment.cancel', userId, workspaceId, id);
    return this.find(id);
  }

  private async decide(
    id: string,
    userId: string,
    workspaceId: string,
    change: { status: string; selfApproved: boolean; audit: string },
  ) {
    const { count } = await this.prisma.experiment.updateMany({
      where: { id, status: 'DRAFT' },
      data: {
        status: change.status,
        selfApproved: change.selfApproved,
        decidedById: userId,
        decidedAt: new Date(),
      },
    });
    if (!count) this.requireStatus('DECIDED', []);
    await this.record(change.audit, userId, workspaceId, id);
    return this.find(id);
  }

  private requireStatus(status: string, allowed: string[]) {
    if (!allowed.includes(status)) {
      throw new ConflictException({
        code: 'EXPERIMENT_STATE',
        message: `This experiment is ${status.toLowerCase()}`,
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

  private async find(id: string) {
    const experiment = await this.prisma.experiment.findUnique({
      where: { id },
    });
    if (!experiment) throw new NotFoundException();
    return experiment;
  }
}
