import type { Page } from '../../common/page.js';
import { createHash } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  applyChanges,
  renderReport,
  ScenarioError,
  simulate,
  type Change,
  type Failure,
  type Simulation,
} from '@autopsy/analysis-engine';
import type { ArchitectureGraph } from '@autopsy/domain';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { VersionService } from '../architecture/version.service.js';
import { AuditService } from '../audit/audit.service.js';
import { activePolicies } from '../investigation/active-policies.js';
import { AccessService } from '../workspace/access.service.js';
import type { CreateScenario } from './schemas.js';

const json = (value: unknown) => value as Prisma.InputJsonValue;

/** Turns the engine's refusals into an answer the caller can act on. */
function checked<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (!(error instanceof ScenarioError)) throw error;
    throw new UnprocessableEntityException({
      code: 'INVALID_SCENARIO',
      message: error.message,
    });
  }
}

@Injectable()
export class ScenarioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly versions: VersionService,
    private readonly audit: AuditService,
  ) {}

  async create(userId: string, versionId: string, input: CreateScenario) {
    const { workspaceId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    const { graph } = await this.baseline(versionId);
    // Refuse a scenario that could never run.
    checked(() => simulate(graph, input.changes, input.failure));
    const scenario = await this.prisma.scenario.create({
      data: {
        versionId,
        name: input.name,
        changes: json(input.changes),
        failure: json(input.failure),
        createdById: userId,
      },
    });
    await this.audit.record({
      action: 'scenario.create',
      actorId: userId,
      workspaceId,
      targetId: scenario.id,
    });
    return scenario;
  }

  async list(userId: string, versionId: string, page: Page) {
    await this.access.version(userId, versionId, 'VIEWER');
    return this.prisma.scenario.findMany({
      where: { versionId },
      orderBy: { createdAt: 'desc' },
      take: page.limit,
      skip: page.offset,
    });
  }

  async run(userId: string, scenarioId: string) {
    const scenario = await this.find(userId, scenarioId, 'EDITOR');
    const { graph, contentHash, projectId } = await this.baseline(
      scenario.versionId,
    );
    const policies = await activePolicies(this.prisma, projectId);
    const result = checked(() =>
      simulate(
        graph,
        scenario.changes as unknown as Change[],
        scenario.failure as unknown as Failure,
        policies,
      ),
    );
    return this.prisma.simulationRun.create({
      data: {
        scenarioId,
        rulesetVersion: result.rulesetVersion,
        snapshotHash: contentHash,
        resultHash: createHash('sha256')
          .update(JSON.stringify(result))
          .digest('hex'),
        result: json(result),
        createdById: userId,
      },
    });
  }

  async simulation(userId: string, id: string) {
    const run = await this.prisma.simulationRun.findUnique({
      where: { id },
      include: { scenario: true },
    });
    if (!run) throw new NotFoundException();
    await this.access.version(userId, run.scenario.versionId, 'VIEWER');
    return run;
  }

  async report(userId: string, simulationId: string) {
    const run = await this.simulation(userId, simulationId);
    return {
      fileName: `scenario-${simulationId.slice(0, 8)}.md`,
      markdown: renderReport(run.result as unknown as Simulation, {
        scenarioName: run.scenario.name,
        snapshotHash: run.snapshotHash,
        createdAt: run.createdAt.toISOString(),
      }),
    };
  }

  /** Accepting a scenario: its changes become a draft, to be reviewed. */
  async accept(userId: string, scenarioId: string) {
    const scenario = await this.find(userId, scenarioId, 'EDITOR');
    const { graph, projectId } = await this.baseline(scenario.versionId);
    const changes = scenario.changes as unknown as Change[];
    if (!changes.length) {
      throw new UnprocessableEntityException({
        code: 'INVALID_SCENARIO',
        message: 'This scenario changes nothing',
      });
    }
    const changed = checked(() => applyChanges(graph, changes));
    const draft = await this.prisma.$transaction((tx) =>
      this.versions.insertDraft(tx, projectId, changed, {
        parentVersionId: scenario.versionId,
        changeSummary: `From scenario: ${scenario.name}`,
      }),
    );
    const { workspaceId } = await this.access.project(
      userId,
      projectId,
      'EDITOR',
    );
    await this.audit.record({
      action: 'scenario.accept',
      actorId: userId,
      workspaceId,
      targetId: scenarioId,
    });
    return draft;
  }

  private async find(userId: string, id: string, minimum: 'VIEWER' | 'EDITOR') {
    const scenario = await this.prisma.scenario.findUnique({ where: { id } });
    if (!scenario) throw new NotFoundException();
    await this.access.version(userId, scenario.versionId, minimum);
    return scenario;
  }

  private async baseline(versionId: string) {
    const version = await this.prisma.architectureVersion.findUniqueOrThrow({
      where: { id: versionId },
    });
    if (version.status !== 'PUBLISHED') {
      throw new ConflictException({
        code: 'VERSION_NOT_PUBLISHED',
        message: 'A scenario needs a published baseline',
      });
    }
    return {
      projectId: version.projectId,
      contentHash: version.contentHash!,
      graph: version.snapshot as unknown as ArchitectureGraph,
    };
  }
}
