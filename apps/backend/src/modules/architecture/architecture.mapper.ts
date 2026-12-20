import type {
  ArchitectureEdge,
  ArchitectureNode,
  Properties,
  Provenance,
} from '@autopsy/domain';
import type {
  ArchitectureEdge as EdgeRow,
  ArchitectureNode as NodeRow,
  Prisma,
} from '../../generated/prisma/client.js';

const json = (value: object) => value as unknown as Prisma.InputJsonValue;

export function toNode(row: NodeRow): ArchitectureNode {
  return {
    id: row.id,
    externalId: row.externalId ?? undefined,
    name: row.name,
    type: row.type as ArchitectureNode['type'],
    description: row.description ?? undefined,
    criticality: row.criticality as ArchitectureNode['criticality'],
    environment: row.environment ?? undefined,
    properties: row.properties as Properties,
    tags: row.tags,
    provenance: row.provenance as unknown as Provenance,
  };
}

export function toEdge(row: EdgeRow): ArchitectureEdge {
  return {
    id: row.id,
    sourceNodeId: row.sourceNodeId,
    targetNodeId: row.targetNodeId,
    type: row.type as ArchitectureEdge['type'],
    direction: row.direction as ArchitectureEdge['direction'],
    properties: row.properties as Properties,
    verificationStatus:
      row.verificationStatus as ArchitectureEdge['verificationStatus'],
    confidence:
      row.confidence === null
        ? undefined
        : { value: row.confidence, reason: row.confidenceReason ?? '' },
    provenance: row.provenance as unknown as Provenance,
  };
}

export function nodeData(node: ArchitectureNode) {
  return {
    ...node,
    properties: json(node.properties),
    provenance: json(node.provenance),
  };
}

export function edgeData({ confidence, ...edge }: ArchitectureEdge) {
  return {
    ...edge,
    confidence: confidence?.value ?? null,
    confidenceReason: confidence?.reason ?? null,
    properties: json(edge.properties),
    provenance: json(edge.provenance),
  };
}
