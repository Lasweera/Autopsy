import { count } from '../../common/observability.js';
import type { Page } from '../../common/page.js';
import { createHash } from 'node:crypto';
import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ImportError,
  IMPORTERS,
  parseIsolated,
  type ImportFormat,
} from '@autopsy/import-engine';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { VersionService } from '../architecture/version.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';

@Injectable()
export class ImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly versions: VersionService,
    private readonly audit: AuditService,
  ) {}

  /** Produces a draft. A person reviews and publishes it. */
  async importFile(
    userId: string,
    projectId: string,
    file: { format: ImportFormat; fileName: string; content: string },
  ) {
    const { format, fileName, content } = file;
    const { workspaceId } = await this.access.project(
      userId,
      projectId,
      'EDITOR',
    );
    const parsed = await parseIsolated(format, content, {
      namespace: projectId,
      fileName,
      extractedAt: new Date().toISOString(),
    }).catch((error: unknown) => {
      if (!(error instanceof ImportError)) throw error;
      count('import_refused_total', { format, code: error.code });
      throw new UnprocessableEntityException({
        code: error.code,
        message: error.message,
      });
    });

    const source = await this.prisma.$transaction(async (tx) => {
      const draft = await this.versions.insertDraft(
        tx,
        projectId,
        parsed.graph,
        { changeSummary: `Imported from ${fileName}` },
      );
      return tx.importSource.create({
        data: {
          projectId,
          versionId: draft.id,
          format,
          fileName,
          sha256: createHash('sha256').update(content).digest('hex'),
          sizeBytes: Buffer.byteLength(content),
          parserVersion: IMPORTERS[format].version,
          diagnostics: parsed.diagnostics as unknown as Prisma.InputJsonValue,
          createdById: userId,
        },
      });
    });
    await this.audit.record({
      action: `import.${format.toLowerCase()}`,
      actorId: userId,
      workspaceId,
      targetId: source.id,
    });
    return {
      ...source,
      nodeCount: parsed.graph.nodes.length,
      edgeCount: parsed.graph.edges.length,
    };
  }

  async list(userId: string, projectId: string, page: Page) {
    await this.access.project(userId, projectId, 'VIEWER');
    return this.prisma.importSource.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: page.limit,
      skip: page.offset,
    });
  }

  async get(userId: string, id: string) {
    const source = await this.prisma.importSource.findUnique({
      where: { id },
    });
    if (!source) throw new NotFoundException();
    await this.access.project(userId, source.projectId, 'VIEWER');
    return source;
  }
}
