import { createHash } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  analyze,
  DEFAULT_CONFIG,
  failureImpact,
  indexDependencies,
  RULESET_VERSION,
  type AnalysisConfig,
  type Finding,
  type Severity,
} from '@autopsy/analysis-engine';
import type { ArchitectureGraph } from '@autopsy/domain';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';

@Injectable()
export class InvestigationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Runs inside the request: a few hundred nodes take well under a second.
   * Move to a background job when measurements call for it.
   */
  async run(
    userId: string,
    versionId: string,
    config: Partial<AnalysisConfig>,
  ) {
    const { workspaceId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    const { graph, contentHash } = await this.published(versionId);
    const configuration = { ...DEFAULT_CONFIG, ...config };
    const findings = analyze(graph, configuration);
    const investigation = await this.prisma.investigation.create({
      data: {
        versionId,
        rulesetVersion: RULESET_VERSION,
        configuration,
        snapshotHash: contentHash,
        // Over the findings in engine order, so equal runs have equal hashes.
        resultHash: createHash('sha256')
          .update(JSON.stringify(findings))
          .digest('hex'),
        createdById: userId,
        findings: {
          create: findings.map((finding, position) => ({
            position,
            key: finding.key,
            ruleId: finding.ruleId,
            ruleVersion: finding.ruleVersion,
            severity: finding.severity,
            detail: finding as unknown as Prisma.InputJsonValue,
          })),
        },
      },
    });
    await this.audit.record({
      action: 'investigation.run',
      actorId: userId,
      workspaceId,
      targetId: investigation.id,
    });
    return { ...investigation, findingCount: findings.length };
  }

  async list(userId: string, versionId: string) {
    await this.access.version(userId, versionId, 'VIEWER');
    return this.prisma.investigation.findMany({
      where: { versionId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async get(userId: string, id: string) {
    const investigation = await this.find(userId, id);
    const groups = await this.prisma.finding.groupBy({
      by: ['severity'],
      where: { investigationId: id },
      _count: true,
    });
    return {
      ...investigation,
      findingsBySeverity: Object.fromEntries(
        groups.map((g) => [g.severity, g._count]),
      ),
    };
  }

  async findings(
    userId: string,
    id: string,
    severity: Severity | undefined,
    take: number,
    skip: number,
  ) {
    await this.find(userId, id);
    const rows = await this.prisma.finding.findMany({
      where: { investigationId: id, severity },
      orderBy: { position: 'asc' },
      take,
      skip,
    });
    return rows.map((row) => row.detail as unknown as Finding);
  }

  /** Failure genealogy for one component, computed on demand. */
  async impact(userId: string, versionId: string, nodeId: string) {
    await this.access.version(userId, versionId, 'VIEWER');
    const { graph, contentHash } = await this.published(versionId);
    const index = indexDependencies(graph);
    if (!index.nodes.has(nodeId)) throw new NotFoundException('No such node');
    return {
      originNodeId: nodeId,
      snapshotHash: contentHash,
      rulesetVersion: RULESET_VERSION,
      impacted: failureImpact(index, nodeId),
    };
  }

  private async find(userId: string, id: string) {
    const investigation = await this.prisma.investigation.findUnique({
      where: { id },
    });
    if (!investigation) throw new NotFoundException();
    await this.access.version(userId, investigation.versionId, 'VIEWER');
    return investigation;
  }

  /** Only published versions are analysed, so a result can be reproduced. */
  private async published(versionId: string) {
    const version = await this.prisma.architectureVersion.findUniqueOrThrow({
      where: { id: versionId },
    });
    if (version.status !== 'PUBLISHED') {
      throw new ConflictException({
        code: 'VERSION_NOT_PUBLISHED',
        message: 'Publish the version before investigating it',
      });
    }
    return {
      graph: version.snapshot as unknown as ArchitectureGraph,
      contentHash: version.contentHash!,
    };
  }
}
