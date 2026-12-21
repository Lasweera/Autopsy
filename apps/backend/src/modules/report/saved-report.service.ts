import { createHash } from 'node:crypto';
import { markdownToPdf } from './pdf.js';
import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.js';
import type { ReportSettings } from '@autopsy/analysis-engine';
import type { Page } from '../../common/page.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { DecisionService } from '../decision/decision.service.js';
import { InvestigationService } from '../investigation/investigation.service.js';
import { ScenarioService } from '../scenario/scenario.service.js';
import { AccessService } from '../workspace/access.service.js';

export type ReportKind = 'INVESTIGATION' | 'SCENARIO' | 'DECISION';

export interface SaveReport {
  kind: ReportKind;
  targetId: string;
  settings?: ReportSettings;
}

const digest = (text: string) =>
  createHash('sha256').update(text).digest('hex');

/** A report as it read when saved. It is never rewritten. */
@Injectable()
export class SavedReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly investigations: InvestigationService,
    private readonly scenarios: ScenarioService,
    private readonly decisions: DecisionService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async save(userId: string, projectId: string, input: SaveReport) {
    const { workspaceId } = await this.access.project(
      userId,
      projectId,
      'EDITOR',
    );
    const { kind, targetId } = input;
    await this.requireInProject(projectId, kind, targetId);
    const settings = kind === 'INVESTIGATION' ? (input.settings ?? {}) : {};
    const report =
      kind === 'INVESTIGATION'
        ? await this.investigations.report(userId, targetId, settings)
        : kind === 'SCENARIO'
          ? await this.scenarios.report(userId, targetId)
          : await this.decisions.report(userId, targetId);
    const saved = await this.prisma.savedReport.create({
      data: {
        projectId,
        kind,
        targetId,
        fileName: report.fileName,
        markdown: report.markdown,
        sha256: digest(report.markdown),
        settings: { ...settings },
        createdById: userId,
      },
    });
    await this.audit.record({
      action: 'report.save',
      actorId: userId,
      workspaceId,
      targetId: saved.id,
    });
    return saved;
  }

  async list(userId: string, projectId: string, page: Page) {
    await this.access.project(userId, projectId, 'VIEWER');
    return this.prisma.savedReport.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: page.limit,
      skip: page.offset,
      omit: { markdown: true },
    });
  }

  async get(userId: string, id: string) {
    const saved = await this.prisma.savedReport.findUnique({ where: { id } });
    if (!saved) throw new NotFoundException();
    await this.access.project(userId, saved.projectId, 'VIEWER');
    return { ...saved, intact: digest(saved.markdown) === saved.sha256 };
  }

  async pdf(userId: string, id: string) {
    const saved = await this.get(userId, id);
    const bytes = await markdownToPdf(
      saved.markdown,
      saved.fileName,
      this.config.get('PDF_FONT', { infer: true }),
    );
    return {
      fileName: saved.fileName.replace(/\.md$/i, '') + '.pdf',
      base64: bytes.toString('base64'),
    };
  }

  /** So a report cannot be filed under a project it does not belong to. */
  private async requireInProject(
    projectId: string,
    kind: ReportKind,
    id: string,
  ) {
    const found =
      kind === 'INVESTIGATION'
        ? await this.prisma.investigation.count({
            where: { id, version: { projectId } },
          })
        : kind === 'SCENARIO'
          ? await this.prisma.simulationRun.count({
              where: { id, scenario: { version: { projectId } } },
            })
          : await this.prisma.decision.count({ where: { id, projectId } });
    if (!found) throw new NotFoundException('No such record in this project');
  }
}
