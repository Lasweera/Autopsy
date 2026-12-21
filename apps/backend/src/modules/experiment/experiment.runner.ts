import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Outcome } from '@autopsy/analysis-engine';
import { log } from '../../common/observability.js';
import type { Env } from '../../config/env.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { docker } from './docker.js';
import {
  commands,
  IMAGE,
  LABEL,
  LIMITS,
  NOTICE,
  observe,
  verdict,
  type Parameters,
  type Stats,
  type Template,
} from './templates.js';

const POLL_MS = 1000;
const ONE_CALL_MS = 150_000;
const QUICK_MS = 60_000;

/**
 * Runs approved experiments in disposable containers. It is the only code that
 * talks to Docker, and it runs only when `npm run runner` starts it.
 */
@Injectable()
export class ExperimentRunner
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger('Experiments');
  private readonly worker = randomUUID();
  private timer?: NodeJS.Timeout;
  private working?: Promise<unknown>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async onApplicationBootstrap() {
    if (!this.config.get('EXPERIMENT_RUNNER', { infer: true })) return;
    // A runner that died mid-run left containers and a stuck record.
    await this.sweep();
    await this.prisma.experiment.updateMany({
      where: { status: 'RUNNING' },
      data: {
        status: 'FAILED',
        errorCode: 'INTERRUPTED',
        finishedAt: new Date(),
      },
    });
    this.logger.log('Experiment runner started');
    this.timer = setInterval(() => {
      this.working ??= this.runNext()
        .catch((error: unknown) => this.logger.error(error))
        .finally(() => (this.working = undefined));
    }, POLL_MS);
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.working;
  }

  /** Removes anything an earlier run left behind. */
  async sweep() {
    let removed = 0;
    const filter = ['--filter', `label=${LABEL}`];
    const containers = await docker(['ps', '-aq', ...filter], QUICK_MS);
    const ids = containers.out
      .split(/\s+/)
      .filter((s) => /^[0-9a-f]+$/.test(s));
    if (ids.length) {
      await docker(['rm', '--force', ...ids], QUICK_MS);
      removed += ids.length;
    }
    const networks = await docker(['network', 'ls', '-q', ...filter], QUICK_MS);
    for (const id of networks.out
      .split(/\s+/)
      .filter((s) => /^[0-9a-f]+$/.test(s))) {
      await docker(['network', 'rm', id], QUICK_MS);
      removed += 1;
    }
    return removed;
  }

  async runNext() {
    const [claimed] = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE "Experiment" SET status = 'RUNNING', "startedAt" = now()
      WHERE id = (
        SELECT id FROM "Experiment" WHERE status = 'QUEUED'
        ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1
      )
      RETURNING id`;
    if (!claimed) return false;
    const experiment = await this.prisma.experiment.findUniqueOrThrow({
      where: { id: claimed.id },
    });
    const started = Date.now();
    const finish = async (data: Prisma.ExperimentUpdateInput) => {
      await this.prisma.experiment.update({
        where: { id: experiment.id },
        data: { ...data, finishedAt: new Date() },
      });
      log('experiment', {
        experimentId: experiment.id,
        status: data.status,
        ms: Date.now() - started,
      });
    };
    try {
      const outcome = await this.execute(
        experiment.id,
        experiment.template as Template,
        experiment.parameters as unknown as Parameters,
        (experiment.plan as { prediction: Outcome | null }).prediction,
        started,
      );
      await finish({
        status: 'SUCCEEDED',
        result: outcome.result as unknown as Prisma.InputJsonValue,
        imageId: outcome.imageId,
      });
    } catch (error) {
      const code = error instanceof RunFailure ? error.code : 'ERROR';
      if (!(error instanceof RunFailure)) this.logger.error(error);
      await finish({ status: 'FAILED', errorCode: code });
    } finally {
      // Whatever happened, nothing may be left running.
      const left = await this.sweep();
      await this.audit.record({
        action: 'experiment.cleanup',
        targetId: experiment.id,
      });
      if (left)
        this.logger.warn(`Removed ${left} leftovers of ${experiment.id}`);
    }
    return true;
  }

  private async execute(
    id: string,
    template: Template,
    p: Parameters,
    predicted: Outcome | null,
    started: number,
  ) {
    const inspected = await docker(
      ['image', 'inspect', '--format', '{{.Id}}', IMAGE],
      QUICK_MS,
    );
    const imageId = inspected.out.trim();
    if (inspected.code !== 0 || !imageId.startsWith('sha256:')) {
      throw new RunFailure('IMAGE_MISSING');
    }
    const c = commands(id);
    const must = async (args: string[], ms = QUICK_MS) => {
      const ran = await docker(args, ms);
      if (ran.code !== 0) throw new RunFailure('DOCKER_REFUSED');
      return ran;
    };
    const measure = async (first: boolean): Promise<Stats> => {
      const ran = await must(c.client(p, first), ONE_CALL_MS);
      const line = ran.out.trim().split('\n').at(-1) ?? '';
      try {
        return JSON.parse(line) as Stats;
      } catch {
        throw new RunFailure('NO_MEASUREMENT');
      }
    };
    const overall = setTimeout(() => {
      void this.sweep();
    }, LIMITS.seconds * 1000);
    try {
      await must(c.network);
      await must(c.dependency(0));
      const baseline = await measure(true);
      if (template === 'STOP_DEPENDENCY') {
        await must(c.stop);
      } else {
        await must(c.remove);
        await must(c.dependency(p.addedLatencyMs ?? 0));
      }
      // A restarted stand-in is waited for first, a stopped one is not.
      const fault = await measure(template === 'ADD_LATENCY');
      const observed = observe(template, baseline, fault, p.addedLatencyMs);
      return {
        imageId,
        result: {
          baseline,
          fault,
          observed,
          ...verdict(predicted, observed),
          notice: NOTICE,
          durationMs: Date.now() - started,
        },
      };
    } finally {
      clearTimeout(overall);
    }
  }
}

class RunFailure extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
