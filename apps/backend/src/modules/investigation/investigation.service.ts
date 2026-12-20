import type { Page } from '../../common/page.js';
import { createHash } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  analyze,
  DEFAULT_CONFIG,
  evaluatePolicies,
  failureImpact,
  indexDependencies,
  renderInvestigationReport,
  RULESET_VERSION,
  type AnalysisConfig,
  type Finding,
  type Policy,
  type ReportSettings,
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
    jobId?: string,
  ) {
    const { workspaceId, projectId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    if (jobId) {
      const done = await this.prisma.investigation.findUnique({
        where: { jobId },
        include: { _count: { select: { findings: true } } },
      });
      if (done) return { ...done, findingCount: done._count.findings };
    }
    const { graph, contentHash } = await this.published(versionId);
    const rows = await this.prisma.policyRule.findMany({
      where: { projectId, retiredAt: null },
      orderBy: { id: 'asc' },
    });
    const policies = rows.map(({ id, name, severity, rule }) => ({
      id,
      name,
      severity,
      rule,
    })) as unknown as Policy[];
    const settings = { ...DEFAULT_CONFIG, ...config };
    const findings = [
      ...analyze(graph, settings),
      ...evaluatePolicies(graph, policies),
    ];
    // The policies as they were, so the run can be repeated after they change.
    const configuration = {
      ...settings,
      ...(policies.length ? { policies } : {}),
    } as unknown as Prisma.InputJsonValue;
    const investigation = await this.prisma.investigation.create({
      data: {
        jobId,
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

  async list(userId: string, versionId: string, page: Page) {
    await this.access.version(userId, versionId, 'VIEWER');
    return this.prisma.investigation.findMany({
      where: { versionId },
      orderBy: { createdAt: 'desc' },
      take: page.limit,
      skip: page.offset,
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

  /** Findings as recorded by the run; evidence as it stands now. */
  async report(userId: string, id: string, settings: ReportSettings = {}) {
    const investigation = await this.find(userId, id);
    const { workspaceId } = await this.access.version(
      userId,
      investigation.versionId,
      'VIEWER',
    );
    await this.audit.record({
      action: 'report.export',
      actorId: userId,
      workspaceId,
      targetId: id,
    });
    const version = await this.prisma.architectureVersion.findUniqueOrThrow({
      where: { id: investigation.versionId },
      include: { project: true },
    });
    const rows = await this.prisma.finding.findMany({
      where: { investigationId: id },
      orderBy: { position: 'asc' },
    });
    const evidence = await this.prisma.evidence.findMany({
      where: { projectId: version.projectId, retiredAt: null },
      orderBy: { createdAt: 'asc' },
    });
    const assumptions = await this.prisma.assumption.findMany({
      where: { projectId: version.projectId },
      orderBy: { createdAt: 'asc' },
    });
    const graph = version.snapshot as unknown as ArchitectureGraph;
    return {
      fileName: `investigation-v${version.number}-${id.slice(0, 8)}.md`,
      markdown: renderInvestigationReport({
        settings,
        projectName: version.project.name,
        versionNumber: version.number!,
        snapshotHash: investigation.snapshotHash,
        rulesetVersion: investigation.rulesetVersion,
        resultHash: investigation.resultHash,
        ranAt: investigation.createdAt.toISOString(),
        generatedAt: new Date().toISOString(),
        graph,
        findings: rows.map((row) => row.detail as unknown as Finding),
        evidence: evidence.map((e) => ({
          ...e,
          recordedAt: e.createdAt.toISOString(),
        })),
        assumptions: assumptions.map((a) => ({
          ...a,
          reviewDate: a.reviewDate.toISOString().slice(0, 10),
        })),
      }),
    };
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
