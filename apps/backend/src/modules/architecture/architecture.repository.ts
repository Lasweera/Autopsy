import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ArchitectureGraph } from '@autopsy/domain';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { toEdge, toNode } from './architecture.mapper.js';

export type Tx = Prisma.TransactionClient;

@Injectable()
export class ArchitectureRepository {
  constructor(readonly prisma: PrismaService) {}

  /**
   * Runs a change against a draft while holding its row lock, so it cannot
   * land while the version is being published.
   */
  inDraft<T>(versionId: string, change: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "ArchitectureVersion" WHERE "id" = ${versionId}::uuid FOR UPDATE`;
      const version = await tx.architectureVersion.findUnique({
        where: { id: versionId },
        select: { status: true },
      });
      if (!version) throw new NotFoundException();
      if (version.status !== 'DRAFT') {
        throw new ConflictException({
          code: 'VERSION_IMMUTABLE',
          message: 'A published version cannot change. Create a new draft.',
        });
      }
      return change(tx);
    });
  }

  /** Serialises draft creation and version numbering within one project. */
  async lockProject(tx: Tx, projectId: string) {
    await tx.$queryRaw`SELECT 1 FROM "Project" WHERE "id" = ${projectId}::uuid FOR UPDATE`;
  }

  /** Those of the given elements that have live supporting evidence. */
  async supported(versionId: string, elementIds: string[], db: Tx) {
    const rows = await db.evidence.findMany({
      where: {
        elementId: { in: elementIds },
        stance: 'SUPPORTS',
        retiredAt: null,
        project: { versions: { some: { id: versionId } } },
      },
      select: { elementId: true },
    });
    return new Set(rows.map((r) => r.elementId));
  }

  async loadGraph(
    versionId: string,
    db: Tx = this.prisma,
  ): Promise<ArchitectureGraph> {
    const nodes = await db.architectureNode.findMany({
      where: { versionId },
      orderBy: { id: 'asc' },
    });
    const edges = await db.architectureEdge.findMany({
      where: { versionId },
      orderBy: { id: 'asc' },
    });
    return { nodes: nodes.map(toNode), edges: edges.map(toEdge) };
  }
}
