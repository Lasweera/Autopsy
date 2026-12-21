import { createHash } from 'node:crypto';
import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { DEPENDENCY_EDGE_TYPES, type EdgeType } from '@autopsy/domain';
import { ImportError, parseTraces } from '@autopsy/import-engine';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';

export interface Actor {
  userId: string;
  projectId: string;
  workspaceId: string;
}

/**
 * Turns a trace export into evidence that modelled dependencies were used.
 * The model is not changed, and silence in a trace proves nothing.
 */
@Injectable()
export class TraceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  async record(userId: string, versionId: string, content: string) {
    const { projectId, workspaceId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    return this.ingest({ userId, projectId, workspaceId }, versionId, content);
  }

  /** For a caller already checked: a signed-in editor, or a collector token. */
  async ingest(
    { userId, projectId, workspaceId }: Actor,
    versionId: string,
    content: string,
  ) {
    const summary = this.parse(content);
    const nodes = await this.prisma.architectureNode.findMany({
      where: { versionId },
      select: { id: true, name: true },
    });
    const edges = await this.prisma.architectureEdge.findMany({
      where: { versionId },
      orderBy: { id: 'asc' },
    });
    // A name two components share identifies neither.
    const ids = new Map<string, string | null>();
    for (const { id, name } of nodes) {
      const key = name.toLowerCase();
      ids.set(key, ids.has(key) ? null : id);
    }

    // The same file uploaded again adds nothing.
    const source = `trace ${createHash('sha256').update(content).digest('hex').slice(0, 16)}`;
    const known = new Set(
      (
        await this.prisma.evidence.findMany({
          where: { projectId, source },
          select: { elementId: true },
        })
      ).map((e) => e.elementId),
    );
    const period = summary.first
      ? ` between ${summary.first} and ${summary.last}`
      : '';
    const unmodelled: typeof summary.calls = [];
    const fresh = [];
    let alreadyRecorded = 0;
    for (const call of summary.calls) {
      const from = ids.get(call.from.toLowerCase());
      const to = ids.get(call.to.toLowerCase());
      const matched = edges.filter(
        (e) =>
          DEPENDENCY_EDGE_TYPES.has(e.type as EdgeType) &&
          ((e.sourceNodeId === from && e.targetNodeId === to) ||
            (e.direction === 'BIDIRECTIONAL' &&
              e.sourceNodeId === to &&
              e.targetNodeId === from)),
      );
      if (!matched.length) unmodelled.push(call);
      for (const edge of matched) {
        if (known.has(edge.id)) {
          alreadyRecorded += 1;
          continue;
        }
        known.add(edge.id);
        fresh.push({
          projectId,
          elementId: edge.id,
          kind: 'OBSERVATION',
          stance: 'SUPPORTS',
          summary: `Seen in a trace. Calls: ${call.calls}, with errors: ${call.errors}${period}.`,
          source,
          recordedById: userId,
        });
      }
    }
    await this.prisma.evidence.createMany({ data: fresh });
    await this.audit.record({
      action: 'evidence.traces',
      actorId: userId,
      workspaceId,
      targetId: versionId,
    });
    return {
      spans: summary.spans,
      recorded: fresh.length,
      alreadyRecorded,
      unmodelled: unmodelled.slice(0, 50),
    };
  }

  private parse(content: string) {
    try {
      return parseTraces(content);
    } catch (error) {
      if (!(error instanceof ImportError)) throw error;
      throw new UnprocessableEntityException({
        code: error.code,
        message: error.message,
      });
    }
  }
}
