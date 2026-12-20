import { createHash } from 'node:crypto';
import {
  BadGatewayException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Finding } from '@autopsy/analysis-engine';
import type { ArchitectureGraph } from '@autopsy/domain';
import { z } from 'zod';
import type { Env } from '../../config/env.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';
import { Answer, PROMPT_VERSION, readAnswer, SYSTEM } from './prompt.js';

/**
 * Loading a model and answering can take a minute on a modest machine. The web
 * app waits a little longer than this.
 */
const TIMEOUT_MS = 90_000;
/** Loading is the slow part, so Ollama is asked to hold on to the model. */
const KEEP_LOADED = '30m';

/**
 * Words about a finding from a model on this machine. It reads what the caller
 * may already read, has no tools, and changes no finding, evidence or model.
 */
@Injectable()
export class AiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  status() {
    const model = this.config.get('AI_MODEL', { infer: true });
    return { enabled: !!model, model: model ?? null };
  }

  async explain(userId: string, investigationId: string, key: string) {
    const investigation = await this.prisma.investigation.findUnique({
      where: { id: investigationId },
      include: { version: true },
    });
    if (!investigation) throw new NotFoundException();
    const { workspaceId } = await this.access.version(
      userId,
      investigation.versionId,
      'VIEWER',
    );
    const url = this.config.get('AI_URL', { infer: true });
    const model = this.config.get('AI_MODEL', { infer: true });
    if (!url || !model) {
      throw new ConflictException({
        code: 'AI_DISABLED',
        message: 'No local AI model is configured',
      });
    }
    const row = await this.prisma.finding.findUnique({
      where: { investigationId_key: { investigationId, key } },
    });
    if (!row) throw new NotFoundException('No such finding');
    const finding = row.detail as unknown as Finding;
    const graph = investigation.version
      .snapshot as unknown as ArchitectureGraph;
    // Chosen fields only: no descriptions, properties or sources.
    const components = graph.nodes
      .filter((n) => finding.nodeIds.includes(n.id))
      .map(({ id, name, type, criticality }) => ({
        id,
        name,
        type,
        criticality,
      }));
    const known = new Set([finding.ruleId, ...components.map((c) => c.id)]);
    const prompt = JSON.stringify({
      rule: finding.ruleId,
      severity: finding.severity,
      title: finding.title,
      summary: finding.summary,
      why: finding.severityRationale,
      components,
      assumptions: finding.assumptions,
      limitations: finding.limitations,
      recommendations: finding.recommendations,
    });
    const reply = readAnswer(await this.generate(url, model, prompt), known);
    if (!reply) {
      // Not shown and not kept: it cannot be tied to the records.
      throw new BadGatewayException({
        code: 'AI_ANSWER_REJECTED',
        message: 'The model answer did not cite the finding, so it was dropped',
      });
    }
    const answer = [
      reply.explanation,
      ...reply.checks.map((c) => `• ${c}`),
    ].join('\n');
    const explanation = await this.prisma.aiExplanation.create({
      data: {
        investigationId,
        findingKey: key,
        model,
        promptVersion: PROMPT_VERSION,
        promptHash: createHash('sha256').update(prompt).digest('hex'),
        answer,
        createdById: userId,
      },
    });
    await this.audit.record({
      action: 'ai.explain',
      actorId: userId,
      workspaceId,
      targetId: explanation.id,
    });
    return explanation;
  }

  private async generate(url: string, model: string, prompt: string) {
    try {
      const response = await fetch(`${url}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          system: SYSTEM,
          prompt,
          stream: false,
          keep_alive: KEEP_LOADED,
          format: z.toJSONSchema(Answer),
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error('refused');
      const body = (await response.json()) as { response?: unknown };
      if (typeof body.response !== 'string' || !body.response.trim()) {
        throw new Error('empty');
      }
      return body.response.replaceAll('\0', '');
    } catch {
      throw new BadGatewayException({
        code: 'AI_UNAVAILABLE',
        message: 'The local AI model did not answer',
      });
    }
  }
}
