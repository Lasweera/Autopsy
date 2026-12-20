import { timingSafeEqual } from 'node:crypto';
import {
  Controller,
  Get,
  Header,
  Headers,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { renderMetrics } from '../common/observability.js';
import { Public } from '../common/http.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';

/**
 * For a metrics collector, not for users: it has its own token and does not
 * exist when none is configured.
 */
@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Public()
  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4')
  async metrics(@Headers('authorization') authorization?: string) {
    const token = this.config.get('METRICS_TOKEN', { infer: true });
    const given = Buffer.from(authorization ?? '');
    const wanted = Buffer.from(`Bearer ${token}`);
    if (
      !token ||
      given.length !== wanted.length ||
      !timingSafeEqual(given, wanted)
    ) {
      throw new NotFoundException();
    }
    const jobs = await this.prisma.job.groupBy({
      by: ['status'],
      _count: true,
    });
    const oldest = await this.prisma.job.findFirst({
      where: { status: 'QUEUED' },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    });
    return renderMetrics({
      ...Object.fromEntries(
        jobs.map((j) => [`jobs{status="${j.status}"}`, j._count]),
      ),
      job_queue_oldest_seconds: oldest
        ? Math.round((Date.now() - oldest.createdAt.getTime()) / 1000)
        : 0,
      process_resident_memory_bytes: process.memoryUsage().rss,
    });
  }
}
