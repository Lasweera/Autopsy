import {
  DEPENDENCY_EDGE_TYPES,
  type ArchitectureEdge,
  type ArchitectureGraph,
  type ArchitectureNode,
  type VerificationStatus,
} from '@autopsy/domain';

/** 0 is best supported. A path is only as well supported as its worst link. */
export const WEAKNESS: Record<VerificationStatus, number> = {
  VERIFIED: 0,
  OBSERVED: 0,
  DECLARED: 1,
  INFERRED: 2,
  UNVERIFIED: 3,
};

/** UNAVAILABLE: a needed link is lost. DEGRADED: the path is asynchronous. */
export type Effect = 'UNAVAILABLE' | 'DEGRADED';

export interface Impact {
  nodeId: string;
  effect: Effect;
  /** From the failed node to the impacted node, inclusive. */
  pathNodeIds: string[];
  pathEdgeIds: string[];
  weakestStatus: VerificationStatus;
}

interface Dependent {
  nodeId: string;
  edge: ArchitectureEdge;
}

export interface DependencyIndex {
  nodes: Map<string, ArchitectureNode>;
  edges: Map<string, ArchitectureEdge>;
  /** target ID to the nodes that need it, in a stable order. */
  dependents: Map<string, Dependent[]>;
  /** Workloads declared on two or more hosts. */
  multiHosted: Set<string>;
}

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * "source needs target" for dependency edges, both ways when BIDIRECTIONAL.
 * Losing one of several declared hosts is assumed not to stop a workload.
 */
export function indexDependencies(graph: ArchitectureGraph): DependencyIndex {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const edges = new Map(graph.edges.map((e) => [e.id, e]));

  const hosts = new Map<string, Set<string>>();
  for (const e of graph.edges) {
    if (e.type !== 'HOSTED_ON') continue;
    const set = hosts.get(e.sourceNodeId) ?? new Set();
    hosts.set(e.sourceNodeId, set.add(e.targetNodeId));
  }
  const multiHosted = new Set(
    [...hosts].filter(([, set]) => set.size > 1).map(([id]) => id),
  );

  const dependents = new Map<string, Dependent[]>();
  const add = (needed: string, nodeId: string, edge: ArchitectureEdge) => {
    if (!nodes.has(needed) || !nodes.has(nodeId)) return;
    const list = dependents.get(needed) ?? [];
    dependents.set(needed, list);
    list.push({ nodeId, edge });
  };
  for (const e of [...graph.edges].sort((a, b) => byString(a.id, b.id))) {
    if (!DEPENDENCY_EDGE_TYPES.has(e.type)) continue;
    if (e.type === 'HOSTED_ON' && multiHosted.has(e.sourceNodeId)) continue;
    add(e.targetNodeId, e.sourceNodeId, e);
    if (e.direction === 'BIDIRECTIONAL') {
      add(e.sourceNodeId, e.targetNodeId, e);
    }
  }
  return { nodes, edges, dependents, multiHosted };
}

/**
 * Failure genealogy: every node that may be affected if `originId` fails, each
 * with one explaining path. A path causing unavailability beats a degrading
 * one, then better supported beats weaker, then shorter beats longer.
 */
export function failureImpact(
  index: DependencyIndex,
  originId: string,
  { ignoreStandby = false } = {},
): Impact[] {
  // A declared standby is assumed to take over, so the failure stops here.
  if (
    !ignoreStandby &&
    index.nodes.get(originId)?.properties.standby === true
  ) {
    return [];
  }
  const found = new Map<string, Impact>();
  const statusAt: VerificationStatus[] = [
    'VERIFIED',
    'DECLARED',
    'INFERRED',
    'UNVERIFIED',
  ];

  for (const effect of ['UNAVAILABLE', 'DEGRADED'] as const) {
    for (let limit = 0; limit < statusAt.length; limit++) {
      // Breadth-first over the links allowed in this pass, so the first path
      // to reach a node is a shortest one.
      const queue: Omit<Impact, 'effect' | 'weakestStatus'>[] = [
        { nodeId: originId, pathNodeIds: [originId], pathEdgeIds: [] },
      ];
      const seen = new Set([originId]);
      for (let head = 0; head < queue.length; head++) {
        const at = queue[head];
        for (const { nodeId, edge } of index.dependents.get(at.nodeId) ?? []) {
          if (seen.has(nodeId)) continue;
          if (WEAKNESS[edge.verificationStatus] > limit) continue;
          if (effect === 'UNAVAILABLE' && edge.type === 'ASYNC_DEPENDENCY') {
            continue;
          }
          seen.add(nodeId);
          const next = {
            nodeId,
            pathNodeIds: [...at.pathNodeIds, nodeId],
            pathEdgeIds: [...at.pathEdgeIds, edge.id],
          };
          queue.push(next);
          if (!found.has(nodeId)) {
            found.set(nodeId, {
              ...next,
              effect,
              weakestStatus: weakest(index, next.pathEdgeIds),
            });
          }
        }
      }
    }
  }
  return [...found.values()].sort((a, b) => byString(a.nodeId, b.nodeId));
}

function weakest(index: DependencyIndex, edgeIds: string[]) {
  return edgeIds
    .map((id) => index.edges.get(id)!.verificationStatus)
    .reduce((a, b) => (WEAKNESS[b] > WEAKNESS[a] ? b : a));
}
