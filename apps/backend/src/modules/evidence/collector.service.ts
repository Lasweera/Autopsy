import { createHash, randomBytes } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';
import { TraceService } from './trace.service.js';

const MAX_BYTES = 256 * 1024;
const hash = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/**
 * Lets a trace exporter send OTLP/JSON to one project with a token instead of a
 * person's session. The token can do nothing else.
 */
@Injectable()
export class CollectorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly traces: TraceService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async create(userId: string, projectId: string, label: string) {
    const { workspaceId } = await this.access.project(
      userId,
      projectId,
      'ADMIN',
    );
    if (this.config.get('REQUIRE_CONFIRMED_EMAIL', { infer: true })) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { emailVerifiedAt: true },
      });
      if (!user?.emailVerifiedAt) {
        throw new ForbiddenException({
          code: 'EMAIL_NOT_CONFIRMED',
          message: 'Confirm your email address first (Account, Confirm email)',
        });
      }
    }
    const token = `aac_${randomBytes(24).toString('base64url')}`;
    const row = await this.prisma.collectorToken.create({
      data: { projectId, label, tokenHash: hash(token), createdById: userId },
    });
    await this.audit.record({
      action: 'collector.token.create',
      actorId: userId,
      workspaceId,
      targetId: row.id,
    });
    // The only time the token is shown.
    return { id: row.id, label, token, createdAt: row.createdAt };
  }

  async list(userId: string, projectId: string) {
    await this.access.project(userId, projectId, 'ADMIN');
    return this.prisma.collectorToken.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        label: true,
        createdAt: true,
        lastUsedAt: true,
        revokedAt: true,
      },
    });
  }

  async revoke(userId: string, projectId: string, id: string) {
    const { workspaceId } = await this.access.project(
      userId,
      projectId,
      'ADMIN',
    );
    const { count } = await this.prisma.collectorToken.updateMany({
      where: { id, projectId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!count) throw new NotFoundException();
    await this.audit.record({
      action: 'collector.token.revoke',
      actorId: userId,
      workspaceId,
      targetId: id,
    });
  }

  /** The newest published version of the project the token belongs to. */
  async receive(token: string | undefined, body: unknown) {
    const row = token
      ? await this.prisma.collectorToken.findUnique({
          where: { tokenHash: hash(token) },
          include: { project: { select: { workspaceId: true } } },
        })
      : null;
    if (!row || row.revokedAt) throw new UnauthorizedException();
    const content = JSON.stringify(body);
    if (content.length > MAX_BYTES) throw new PayloadTooLargeException();
    const version = await this.prisma.architectureVersion.findFirst({
      where: { projectId: row.projectId, status: 'PUBLISHED' },
      orderBy: { number: 'desc' },
      select: { id: true },
    });
    if (!version) {
      throw new ConflictException({
        code: 'NO_PUBLISHED_VERSION',
        message: 'Publish a version before sending traces',
      });
    }
    await this.prisma.collectorToken.update({
      where: { id: row.id },
      data: { lastUsedAt: new Date() },
    });
    const result = await this.traces.ingest(
      {
        userId: row.createdById,
        projectId: row.projectId,
        workspaceId: row.project.workspaceId,
      },
      version.id,
      content,
    );
    // OTLP/HTTP's own answer: an empty partial-success object.
    return { partialSuccess: {}, ...result };
  }
}
