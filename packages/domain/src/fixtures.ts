import type {
  ArchitectureEdge,
  ArchitectureGraph,
  ArchitectureNode,
  EdgeType,
  NodeType,
} from './model.js';

const provenance = {
  sourceType: 'MANUAL' as const,
  extractedAt: '2026-01-01T00:00:00.000Z',
};

export const node = (id: string, type: NodeType): ArchitectureNode => ({
  id,
  name: id,
  type,
  criticality: 'MEDIUM',
  properties: {},
  tags: [],
  provenance,
});

export const edge = (
  source: string,
  target: string,
  type: EdgeType = 'SYNC_DEPENDENCY',
): ArchitectureEdge => ({
  id: `${source}-${target}-${type}`,
  sourceNodeId: source,
  targetNodeId: target,
  type,
  direction: 'DIRECTED',
  properties: {},
  verificationStatus: 'DECLARED',
  provenance,
});

/** Gateway, service and database (blueprint 18.1). */
export const threeTier = (): ArchitectureGraph => ({
  nodes: [
    node('gateway', 'GATEWAY'),
    node('payments', 'MICROSERVICE'),
    node('ledger-db', 'DATABASE'),
  ],
  edges: [
    edge('gateway', 'payments'),
    edge('payments', 'ledger-db', 'DATA_ACCESS'),
  ],
});
