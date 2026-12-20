import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AnalysisConfig } from '@autopsy/analysis-engine';
import { count, log } from '../../common/observability.js';
import type { Env } from '../../config/env.js';
import { isUniqueViolation } from '../../database/errors.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Job, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';
import { InvestigationService } from './investigation.service.js';

const POLL_MS = 500;
/** A worker that stops renewing loses the job after this long. */
const LEASE_MS = 60_000;

/** What a client may see of a job. */
const view = (job: Job) => ({
  id: job.id,
  type: job.type,
  status: job.status,
  stage: job.stage,
  progress: job.progress,
  attempts: job.attempts,
  resultId: job.resultId,
  errorCode: job.errorCode,
  createdAt: job.createdAt,
});

/**
 * A queue in PostgreSQL and the loop that works through it. The loop runs in
 * this process, or alone with `npm run worker` and `JOB_WORKER=off` here.
 */
@Injectable()
export class JobService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Jobs');
  private readonly worker = randomUUID();
  private timer?: NodeJS.Timeout;
  private working?: Promise<unknown>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly investigations: InvestigationService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap() {
    if (!this.config.get('JOB_WORKER', { infer: true })) return;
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

  async queueInvestigation(
    userId: string,
    versionId: string,
    payload: Partial<AnalysisConfig>,
    idempotencyKey?: string,
    requestId?: string,
  ) {
    const { workspaceId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    const version = await this.prisma.architectureVersion.findUniqueOrThrow({
      where: { id: versionId },
      select: { status: true },
    });
    if (version.status !== 'PUBLISHED') {
      throw new ConflictException({
        code: 'VERSION_NOT_PUBLISHED',
        message: 'Publish the version before investigating it',
      });
    }
    const key = { createdById: userId, versionId, idempotencyKey };
    let job: Job;
    try {
      job = await this.prisma.job.create({
        data: { ...key, type: 'INVESTIGATION', payload, requestId },
      });
    } catch (error) {
      // The same request sent twice gets the same job.
      if (!idempotencyKey || !isUniqueViolation(error)) throw error;
      return view(
        await this.prisma.job.findFirstOrThrow({
          where: { ...key, idempotencyKey },
        }),
      );
    }
    await this.audit.record({
      action: 'job.queue',
      actorId: userId,
      workspaceId,
      targetId: job.id,
    });
    return view(job);
  }

  async get(userId: string, id: string) {
    return view(await this.find(userId, id, 'VIEWER'));
  }

  /** Cooperative: work already under way finishes, and its result is kept. */
  async cancel(userId: string, id: string) {
    const job = await this.find(userId, id, 'EDITOR');
    const { count } = await this.prisma.job.updateMany({
      where: { id, status: { in: ['QUEUED', 'RUNNING'] } },
      data: { status: 'CANCELLED', stage: 'CANCELLED' },
    });
    if (!count) {
      throw new ConflictException({
        code: 'JOB_FINISHED',
        message: 'The job has already finished',
      });
    }
    const { workspaceId } = await this.access.version(
      userId,
      job.versionId,
      'EDITOR',
    );
    await this.audit.record({
      action: 'job.cancel',
      actorId: userId,
      workspaceId,
      targetId: id,
    });
    return this.get(userId, id);
  }

  /** Claims one job, atomically, and runs it. */
  async runNext() {
    const lease = new Date(Date.now() + LEASE_MS);
    const [claimed] = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE "Job" SET
        status = 'RUNNING', stage = 'ANALYSING', progress = 10,
        attempts = attempts + 1, "lockedBy" = ${this.worker},
        "leaseExpiresAt" = ${lease}, "updatedAt" = now()
      WHERE id = (
        SELECT id FROM "Job"
        WHERE (status = 'QUEUED' AND "availableAt" <= now())
           OR (status = 'RUNNING' AND "leaseExpiresAt" < now())
        ORDER BY "createdAt"
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      RETURNING id`;
    if (!claimed) return false;
    const job = await this.prisma.job.findUniqueOrThrow({
      where: { id: claimed.id },
    });
    const started = Date.now();
    const ended = (outcome: string) => {
      count('jobs_finished_total', { type: job.type, outcome });
      log('job', {
        jobId: job.id,
        requestId: job.requestId ?? undefined,
        outcome,
        attempts: job.attempts,
        ms: Date.now() - started,
      });
    };
    // Only while still held: a cancelled or re-claimed job is left alone.
    const finish = (data: Prisma.JobUpdateManyMutationInput) =>
      this.prisma.job.updateMany({
        where: { id: job.id, status: 'RUNNING', lockedBy: this.worker },
        data: { ...data, leaseExpiresAt: null, lockedBy: null },
      });
    if (job.attempts > job.maxAttempts) {
      await finish({
        status: 'FAILED',
        stage: 'FAILED',
        errorCode: 'ABANDONED',
      });
      return true;
    }
    try {
      // Access is checked again: membership may have changed since queueing.
      const result = await this.investigations.run(
        job.createdById,
        job.versionId,
        job.payload as Partial<AnalysisConfig>,
        job.id,
      );
      await finish({
        status: 'SUCCEEDED',
        stage: 'DONE',
        progress: 100,
        resultId: result.id,
      });
      ended('succeeded');
    } catch (error) {
      const refused = error instanceof HttpException;
      ended(refused ? 'refused' : 'error');
      if (!refused) {
        this.logger.error(
          `Job ${job.id} of request ${job.requestId ?? 'unknown'} failed`,
          error instanceof Error ? error.stack : String(error),
        );
      }
      if (refused || job.attempts >= job.maxAttempts) {
        await finish({
          status: 'FAILED',
          stage: 'FAILED',
          errorCode: refused ? 'REFUSED' : 'ERROR',
        });
      } else {
        const delay = 1000 * 2 ** job.attempts * (1 + Math.random());
        await finish({
          status: 'QUEUED',
          stage: 'QUEUED',
          progress: 0,
          availableAt: new Date(Date.now() + delay),
        });
      }
    }
    return true;
  }

  private async find(userId: string, id: string, role: 'VIEWER' | 'EDITOR') {
    const job = await this.prisma.job.findUnique({ where: { id } });
    if (!job) throw new NotFoundException();
    await this.access.version(userId, job.versionId, role);
    return job;
  }
}
