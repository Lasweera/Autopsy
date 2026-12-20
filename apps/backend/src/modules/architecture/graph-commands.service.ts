import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Provenance } from '@autopsy/domain';
import { isUniqueViolation } from '../../database/errors.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';
import { edgeData, nodeData, toEdge, toNode } from './architecture.mapper.js';
import { ArchitectureRepository, type Tx } from './architecture.repository.js';
import type {
  CreateEdge,
  CreateNode,
  UpdateEdge,
  UpdateNode,
} from './schemas.js';

export const MAX_NODES = 2000;
export const MAX_EDGES = 5000;

const manual = (): Provenance => ({
  sourceType: 'MANUAL',
  extractedAt: new Date().toISOString(),
});

const idTaken = (error: unknown): never => {
  if (!isUniqueViolation(error)) throw error;
  throw new ConflictException({
    code: 'ID_TAKEN',
    message: 'This version already uses that ID',
  });
};

const tooLarge = (what: string) =>
  new ConflictException({
    code: 'GRAPH_TOO_LARGE',
    message: `A version holds at most ${what}`,
  });

/** The editor's commands. Each one applies to a draft or not at all. */
@Injectable()
export class GraphCommandsService {
  constructor(
    private readonly repository: ArchitectureRepository,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  addNode(userId: string, versionId: string, input: CreateNode) {
    return this.edit(userId, versionId, async (tx) => {
      const count = await tx.architectureNode.count({ where: { versionId } });
      if (count >= MAX_NODES) throw tooLarge(`${MAX_NODES} nodes`);
      const id = input.id ?? randomUUID();
      const node = { ...input, id, provenance: manual() };
      const row = await tx.architectureNode
        .create({ data: { versionId, ...nodeData(node) } })
        .catch(idTaken);
      return toNode(row);
    });
  }

  updateNode(
    userId: string,
    versionId: string,
    id: string,
    changes: UpdateNode,
  ) {
    return this.edit(userId, versionId, async (tx) => {
      const where = { versionId_id: { versionId, id } };
      if (!(await tx.architectureNode.findUnique({ where }))) {
        throw new NotFoundException();
      }
      return toNode(await tx.architectureNode.update({ where, data: changes }));
    });
  }

  /** Refuses while edges remain, so nothing disappears unasked. */
  removeNode(userId: string, versionId: string, id: string) {
    return this.edit(userId, versionId, async (tx) => {
      const edges = await tx.architectureEdge.findMany({
        where: { versionId, OR: [{ sourceNodeId: id }, { targetNodeId: id }] },
        select: { id: true },
      });
      if (edges.length) {
        throw new ConflictException({
          code: 'NODE_HAS_EDGES',
          message: 'Remove the relationships of this node first',
          edgeIds: edges.map((e) => e.id),
        });
      }
      const { count } = await tx.architectureNode.deleteMany({
        where: { versionId, id },
      });
      if (!count) throw new NotFoundException();
    });
  }

  addEdge(userId: string, versionId: string, input: CreateEdge) {
    return this.edit(userId, versionId, async (tx) => {
      const { sourceNodeId, targetNodeId } = input;
      if (sourceNodeId === targetNodeId) {
        throw new BadRequestException({
          code: 'SELF_LOOP',
          message: 'A node cannot link to itself',
        });
      }
      const ends = await tx.architectureNode.count({
        where: { versionId, id: { in: [sourceNodeId, targetNodeId] } },
      });
      if (ends !== 2) {
        throw new BadRequestException({
          code: 'EDGE_ENDPOINT_MISSING',
          message: 'Both ends must be nodes in this version',
        });
      }
      const count = await tx.architectureEdge.count({ where: { versionId } });
      if (count >= MAX_EDGES) throw tooLarge(`${MAX_EDGES} edges`);
      const id = input.id ?? randomUUID();
      if (input.verificationStatus === 'VERIFIED') {
        await this.requireEvidence(versionId, id, tx);
      }
      const edge = { ...input, id, provenance: manual() };
      const row = await tx.architectureEdge
        .create({ data: { versionId, ...edgeData(edge) } })
        .catch(idTaken);
      return toEdge(row);
    });
  }

  updateEdge(
    userId: string,
    versionId: string,
    id: string,
    changes: UpdateEdge,
  ) {
    return this.edit(userId, versionId, async (tx) => {
      const where = { versionId_id: { versionId, id } };
      const current = await tx.architectureEdge.findUnique({ where });
      if (!current) throw new NotFoundException();
      const { confidence, ...data } = changes;
      if (data.verificationStatus === 'VERIFIED') {
        await this.requireEvidence(versionId, id, tx);
      } else if (
        // The evidence was for the relationship as it was.
        !data.verificationStatus &&
        data.type &&
        data.type !== current.type &&
        current.verificationStatus === 'VERIFIED'
      ) {
        data.verificationStatus = 'DECLARED';
      }
      const row = await tx.architectureEdge.update({
        where,
        data: {
          ...data,
          ...(confidence === undefined
            ? {}
            : {
                confidence: confidence?.value ?? null,
                confidenceReason: confidence?.reason ?? null,
              }),
        },
      });
      return toEdge(row);
    });
  }

  removeEdge(userId: string, versionId: string, id: string) {
    return this.edit(userId, versionId, async (tx) => {
      const { count } = await tx.architectureEdge.deleteMany({
        where: { versionId, id },
      });
      if (!count) throw new NotFoundException();
    });
  }

  private async requireEvidence(versionId: string, edgeId: string, tx: Tx) {
    const supported = await this.repository.supported(versionId, [edgeId], tx);
    if (!supported.has(edgeId)) {
      throw new UnprocessableEntityException({
        code: 'EVIDENCE_REQUIRED',
        message: 'Record supporting evidence before marking this verified',
      });
    }
  }

  private async edit<T>(
    userId: string,
    versionId: string,
    change: (tx: Tx) => Promise<T>,
  ) {
    const { workspaceId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    const result = await this.repository.inDraft(versionId, change);
    await this.audit.record({
      action: 'graph.edit',
      actorId: userId,
      workspaceId,
      targetId: versionId,
    });
    return result;
  }
}
