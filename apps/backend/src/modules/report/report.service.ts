import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { AccessService } from '../workspace/access.service.js';

/** What a project holds now, and the reports that can be exported from it. */
@Injectable()
export class ReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async overview(userId: string, projectId: string) {
    await this.access.project(userId, projectId, 'VIEWER');
    const project = await this.prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { name: true, description: true, archivedAt: true },
    });
    const version = await this.prisma.architectureVersion.findFirst({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        number: true,
        status: true,
        _count: { select: { nodes: true, edges: true } },
      },
    });
    const unconfirmed = version
      ? await this.prisma.architectureEdge.count({
          where: {
            versionId: version.id,
            verificationStatus: { in: ['INFERRED', 'UNVERIFIED'] },
          },
        })
      : 0;
    const investigation = await this.prisma.investigation.findFirst({
      where: { version: { projectId } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        createdAt: true,
        version: { select: { number: true } },
        findings: { select: { severity: true } },
      },
    });
    const bySeverity: Record<string, number> = {};
    for (const { severity } of investigation?.findings ?? []) {
      bySeverity[severity] = (bySeverity[severity] ?? 0) + 1;
    }
    return {
      recentActivity: await this.recentActivity(projectId),
      ...project,
      latestVersion: version && {
        id: version.id,
        number: version.number,
        status: version.status,
        components: version._count.nodes,
        relationships: version._count.edges,
        unconfirmed,
      },
      lastInvestigation: investigation && {
        id: investigation.id,
        createdAt: investigation.createdAt,
        versionNumber: investigation.version.number,
        findingsBySeverity: bySeverity,
      },
    };
  }

  /** What was last added to the project, read from the records themselves. */
  private async recentActivity(projectId: string) {
    const newest = {
      orderBy: { createdAt: 'desc' as const },
      take: 8,
    };
    const [published, investigations, decisions, evidence, assumptions] =
      await Promise.all([
        this.prisma.architectureVersion.findMany({
          where: { projectId, publishedAt: { not: null } },
          orderBy: { publishedAt: 'desc' },
          take: 8,
          select: { number: true, publishedAt: true },
        }),
        this.prisma.investigation.findMany({
          ...newest,
          where: { version: { projectId } },
          select: {
            createdAt: true,
            version: { select: { number: true } },
          },
        }),
        this.prisma.decision.findMany({
          ...newest,
          where: { projectId },
          select: { createdAt: true, title: true },
        }),
        this.prisma.evidence.findMany({
          ...newest,
          where: { projectId },
          select: { createdAt: true, summary: true },
        }),
        this.prisma.assumption.findMany({
          ...newest,
          where: { projectId },
          select: { createdAt: true, statement: true },
        }),
      ]);
    return [
      ...published.map((v) => ({
        what: `Published version ${v.number}`,
        at: v.publishedAt!,
      })),
      ...investigations.map((i) => ({
        what: `Investigated version ${i.version.number}`,
        at: i.createdAt,
      })),
      ...decisions.map((d) => ({
        what: `Decision: ${d.title}`,
        at: d.createdAt,
      })),
      ...evidence.map((e) => ({
        what: `Evidence: ${e.summary}`,
        at: e.createdAt,
      })),
      ...assumptions.map((a) => ({
        what: `Assumption: ${a.statement}`,
        at: a.createdAt,
      })),
    ]
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, 8);
  }

  /** The newest 50 of each kind. */
  async reports(userId: string, projectId: string) {
    await this.access.project(userId, projectId, 'VIEWER');
    const newest = { orderBy: { createdAt: 'desc' as const }, take: 50 };
    const [investigations, simulations, decisions] = await Promise.all([
      this.prisma.investigation.findMany({
        ...newest,
        where: { version: { projectId } },
        include: { version: { select: { number: true } } },
      }),
      this.prisma.simulationRun.findMany({
        ...newest,
        where: { scenario: { version: { projectId } } },
        include: { scenario: { select: { name: true } } },
      }),
      this.prisma.decision.findMany({ ...newest, where: { projectId } }),
    ]);
    return [
      ...investigations.map((i) => ({
        kind: 'INVESTIGATION',
        title: `Investigation of version ${i.version.number}`,
        createdAt: i.createdAt,
        path: `/investigations/${i.id}/report`,
      })),
      ...simulations.map((s) => ({
        kind: 'SCENARIO',
        title: s.scenario.name,
        createdAt: s.createdAt,
        path: `/simulations/${s.id}/report`,
      })),
      ...decisions.map((d) => ({
        kind: 'DECISION',
        title: d.title,
        createdAt: d.createdAt,
        path: `/decisions/${d.id}/report`,
      })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  /** The last few runs across the user's projects. */
  async recentInvestigations(userId: string) {
    const runs = await this.prisma.investigation.findMany({
      where: {
        version: {
          project: {
            archivedAt: null,
            workspace: { members: { some: { userId } } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: {
        id: true,
        versionId: true,
        createdAt: true,
        version: {
          select: { number: true, project: { select: { name: true } } },
        },
        _count: { select: { findings: true } },
      },
    });
    return runs.map((r) => ({
      id: r.id,
      versionId: r.versionId,
      versionNumber: r.version.number,
      projectName: r.version.project.name,
      createdAt: r.createdAt,
      findings: r._count.findings,
    }));
  }

  /** Open assumptions past their review date, across the user's projects. */
  async alerts(userId: string) {
    const today = new Date(new Date().toISOString().slice(0, 10));
    const overdue = await this.prisma.assumption.findMany({
      where: {
        status: 'OPEN',
        reviewDate: { lt: today },
        project: {
          archivedAt: null,
          workspace: { members: { some: { userId } } },
        },
      },
      include: { project: { select: { name: true } } },
      orderBy: { reviewDate: 'asc' },
      take: 20,
    });
    return overdue.map((a) => ({
      projectId: a.projectId,
      projectName: a.project.name,
      statement: a.statement,
      reviewDate: a.reviewDate.toISOString().slice(0, 10),
    }));
  }
}
