import type { Page } from '../../common/page.js';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { availability, detectDrift } from '@autopsy/analysis-engine';
import {
  canonicalJson,
  contentHash,
  SCHEMA_VERSION,
  validateGraph,
  type ArchitectureGraph,
} from '@autopsy/domain';
import type {
  ArchitectureVersion,
  Prisma,
} from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';
import { edgeData, nodeData } from './architecture.mapper.js';
import { ArchitectureRepository, type Tx } from './architecture.repository.js';
import type { CreateDraft } from './schemas.js';

type Summary = Omit<ArchitectureVersion, 'snapshot'>;

const summary = (row: ArchitectureVersion): Summary => {
  const copy: Partial<ArchitectureVersion> = { ...row };
  delete copy.snapshot;
  return copy as Summary;
};

@Injectable()
export class VersionService {
  constructor(
    private readonly repository: ArchitectureRepository,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string, projectId: string, page: Page) {
    await this.access.project(userId, projectId, 'VIEWER');
    return this.repository.prisma.architectureVersion.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      omit: { snapshot: true },
      take: page.limit,
      skip: page.offset,
    });
  }

  /** A project has at most one draft. It can start from a published version. */
  async createDraft(userId: string, projectId: string, input: CreateDraft) {
    const { workspaceId } = await this.access.project(
      userId,
      projectId,
      'EDITOR',
    );
    const { fromVersionId, changeSummary } = input;
    const draft = await this.repository.prisma.$transaction(async (tx) => {
      let graph: ArchitectureGraph = { nodes: [], edges: [] };
      if (fromVersionId) {
        const parent = await tx.architectureVersion.findFirst({
          where: { id: fromVersionId, projectId, status: 'PUBLISHED' },
        });
        if (!parent) throw new NotFoundException('No such published version');
        graph = parent.snapshot as unknown as ArchitectureGraph;
      }
      return this.insertDraft(tx, projectId, graph, {
        parentVersionId: fromVersionId,
        changeSummary,
      });
    });
    await this.audit.record({
      action: 'version.create',
      actorId: userId,
      workspaceId,
      targetId: draft.id,
    });
    return draft;
  }

  /** The caller checks access first and supplies the transaction. */
  async insertDraft(
    tx: Tx,
    projectId: string,
    graph: ArchitectureGraph,
    data: { parentVersionId?: string; changeSummary?: string },
  ) {
    await this.repository.lockProject(tx, projectId);
    const draft = await tx.architectureVersion.findFirst({
      where: { projectId, status: 'DRAFT' },
      select: { id: true },
    });
    if (draft) {
      throw new ConflictException({
        code: 'DRAFT_EXISTS',
        message: 'This project already has a draft',
        versionId: draft.id,
      });
    }
    const version = await tx.architectureVersion.create({
      data: { ...data, projectId, schemaVersion: SCHEMA_VERSION },
    });
    const versionId = version.id;
    await tx.architectureNode.createMany({
      data: graph.nodes.map((n) => ({ versionId, ...nodeData(n) })),
    });
    await tx.architectureEdge.createMany({
      data: graph.edges.map((e) => ({ versionId, ...edgeData(e) })),
    });
    return summary(version);
  }

  /** A published version is served from its snapshot. */
  async graph(userId: string, versionId: string) {
    await this.access.version(userId, versionId, 'VIEWER');
    const version =
      await this.repository.prisma.architectureVersion.findUniqueOrThrow({
        where: { id: versionId },
      });
    const graph =
      version.status === 'PUBLISHED'
        ? (version.snapshot as unknown as ArchitectureGraph)
        : await this.repository.loadGraph(versionId);
    return { version: summary(version), ...graph };
  }

  /**
   * How a version reads against a published baseline: the project's newest
   * published version other than this one, unless another is named.
   */
  async drift(userId: string, versionId: string, baselineId?: string) {
    const { projectId } = await this.access.version(
      userId,
      versionId,
      'VIEWER',
    );
    const prisma = this.repository.prisma;
    const baseline = baselineId
      ? await prisma.architectureVersion.findFirst({
          where: { id: baselineId, projectId, status: 'PUBLISHED' },
        })
      : await prisma.architectureVersion.findFirst({
          where: { projectId, status: 'PUBLISHED', NOT: { id: versionId } },
          orderBy: { number: 'desc' },
        });
    if (!baseline) {
      throw new NotFoundException({
        code: 'NO_BASELINE',
        message: 'There is no other published version to compare with',
      });
    }
    const { nodes, edges } = await this.graph(userId, versionId);
    return {
      baselineVersionId: baseline.id,
      baselineNumber: baseline.number,
      ...detectDrift(baseline.snapshot as unknown as ArchitectureGraph, {
        nodes,
        edges,
      }),
    };
  }

  /** Estimated availability from declared figures. See the engine for limits. */
  async availability(userId: string, versionId: string) {
    const { nodes, edges } = await this.graph(userId, versionId);
    return availability({ nodes, edges });
  }

  async diagnostics(userId: string, versionId: string) {
    const { nodes, edges } = await this.graph(userId, versionId);
    return validateGraph({ nodes, edges });
  }

  async publish(userId: string, versionId: string) {
    const { workspaceId, projectId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    const published = await this.repository.inDraft(versionId, async (tx) => {
      await this.repository.lockProject(tx, projectId);
      const graph = await this.repository.loadGraph(versionId, tx);
      const diagnostics = validateGraph(graph);
      // Evidence may have been retired since the link was marked verified.
      const verified = graph.edges.filter(
        (e) => e.verificationStatus === 'VERIFIED',
      );
      const supported = await this.repository.supported(
        versionId,
        verified.map((e) => e.id),
        tx,
      );
      for (const edge of verified.filter((e) => !supported.has(e.id))) {
        diagnostics.push({
          code: 'VERIFIED_WITHOUT_EVIDENCE',
          severity: 'ERROR',
          message: 'A verified relationship has no supporting evidence',
          nodeIds: [],
          edgeIds: [edge.id],
        });
      }
      if (diagnostics.some((d) => d.severity === 'ERROR')) {
        throw new UnprocessableEntityException({
          code: 'INVALID_GRAPH',
          message: 'Fix the errors before publishing',
          diagnostics,
        });
      }
      const count = await tx.architectureVersion.count({
        where: { projectId, status: 'PUBLISHED' },
      });
      const version = await tx.architectureVersion.update({
        where: { id: versionId },
        data: {
          status: 'PUBLISHED',
          number: count + 1,
          publishedAt: new Date(),
          contentHash: contentHash(graph),
          snapshot: JSON.parse(canonicalJson(graph)) as Prisma.InputJsonValue,
        },
      });
      return { ...summary(version), diagnostics };
    });
    await this.audit.record({
      action: 'version.publish',
      actorId: userId,
      workspaceId,
      targetId: versionId,
    });
    return published;
  }

  async discard(userId: string, versionId: string) {
    const { workspaceId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    await this.repository.inDraft(versionId, async (tx) => {
      // Edges first: they hold references to nodes.
      await tx.architectureEdge.deleteMany({ where: { versionId } });
      await tx.architectureVersion.delete({ where: { id: versionId } });
    });
    await this.audit.record({
      action: 'version.discard',
      actorId: userId,
      workspaceId,
      targetId: versionId,
    });
  }
}
