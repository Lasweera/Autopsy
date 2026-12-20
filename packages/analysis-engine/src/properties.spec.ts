import {
  EDGE_TYPES,
  NODE_TYPES,
  validateGraph,
  CRITICALITIES,
  VERIFICATION_STATUSES,
  type ArchitectureGraph,
  type Properties,
} from '@autopsy/domain';
import { analyze } from './analyze.js';
import { failureImpact, indexDependencies } from './graph.js';

/** Seeded, so a failure can be repeated from its number. */
function random(seed: number) {
  let state = seed + 1;
  return (below: number) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

function graph(seed: number): ArchitectureGraph {
  const next = random(seed);
  const pick = <T>(from: readonly T[]) => from[next(from.length)];
  const provenance = {
    sourceType: 'MANUAL' as const,
    extractedAt: '2026-01-01T00:00:00.000Z',
  };
  const nodes = Array.from({ length: 2 + next(12) }, (_, i) => ({
    id: `n${i}`,
    name: `n${i}`,
    type: pick(NODE_TYPES),
    criticality: pick(CRITICALITIES),
    properties: (next(4)
      ? {}
      : { replicas: 1 + next(3), trustZone: 'z' }) as Properties,
    tags: [],
    provenance,
  }));
  const edges = Array.from({ length: next(30) }, (_, i) => {
    const source = next(nodes.length);
    return {
      id: `e${i}`,
      sourceNodeId: nodes[source].id,
      targetNodeId:
        nodes[(source + 1 + next(nodes.length - 1)) % nodes.length].id,
      type: pick(EDGE_TYPES),
      direction: next(8) ? ('DIRECTED' as const) : ('BIDIRECTIONAL' as const),
      properties: {},
      verificationStatus: pick(VERIFICATION_STATUSES),
      provenance,
    };
  });
  return { nodes, edges };
}

/** Invariants that must hold for any valid graph. */
describe('properties of generated graphs', () => {
  const seeds = Array.from({ length: 300 }, (_, i) => i);

  it('gives the same findings whatever the order, about real elements', () => {
    for (const seed of seeds) {
      const g = graph(seed);
      expect(validateGraph(g).filter((d) => d.severity === 'ERROR')).toEqual(
        [],
      );
      const findings = analyze(g);
      const shuffled = {
        nodes: [...g.nodes].reverse(),
        edges: [...g.edges].reverse(),
      };
      expect(analyze(shuffled), `seed ${seed}`).toEqual(findings);
      const nodes = new Set(g.nodes.map((n) => n.id));
      const edges = new Set(g.edges.map((e) => e.id));
      for (const f of findings) {
        expect(f.nodeIds.every((id) => nodes.has(id))).toBe(true);
        expect(f.edgeIds.every((id) => edges.has(id))).toBe(true);
        expect(f.confidence.value).toBeGreaterThanOrEqual(0);
        expect(f.confidence.value).toBeLessThanOrEqual(1);
      }
      expect(new Set(findings.map((f) => f.key)).size).toBe(findings.length);
    }
  });

  it('traces each failure once per component, along joined paths', () => {
    for (const seed of seeds) {
      const g = graph(seed);
      const index = indexDependencies(g);
      for (const { id } of g.nodes) {
        const impacted = failureImpact(index, id);
        const reached = impacted.map((i) => i.nodeId);
        expect(reached).not.toContain(id);
        expect(new Set(reached).size).toBe(reached.length);
        for (const { pathNodeIds, pathEdgeIds, nodeId } of impacted) {
          expect(pathNodeIds[0]).toBe(id);
          expect(pathNodeIds.at(-1)).toBe(nodeId);
          expect(pathEdgeIds).toHaveLength(pathNodeIds.length - 1);
        }
      }
    }
  });
});
