import type {
  ArchitectureEdge,
  ArchitectureGraph,
  ArchitectureNode,
  EdgeType,
  NodeType,
} from '@autopsy/domain';
import { analyze } from './analyze.js';
import { failureImpact, indexDependencies } from './graph.js';

const provenance = {
  sourceType: 'MANUAL' as const,
  extractedAt: '2026-01-01T00:00:00.000Z',
};
const node = (
  id: string,
  type: NodeType = 'BACKEND',
  extra: Partial<ArchitectureNode> = {},
): ArchitectureNode => ({
  id,
  name: id,
  type,
  criticality: 'MEDIUM',
  properties: {},
  tags: [],
  provenance,
  ...extra,
});
const edge = (
  source: string,
  target: string,
  type: EdgeType = 'SYNC_DEPENDENCY',
  extra: Partial<ArchitectureEdge> = {},
): ArchitectureEdge => ({
  id: `${source}>${target}`,
  sourceNodeId: source,
  targetNodeId: target,
  type,
  direction: 'DIRECTED',
  properties: {},
  verificationStatus: 'DECLARED',
  provenance,
  ...extra,
});
const graph = (
  nodes: (string | ArchitectureNode)[],
  edges: ArchitectureEdge[],
): ArchitectureGraph => ({
  nodes: nodes.map((n) => (typeof n === 'string' ? node(n) : n)),
  edges,
});

/** Two services sharing one database, behind a gateway. */
const fintech = () =>
  graph(
    [
      'gateway',
      node('payments', 'MICROSERVICE', { criticality: 'CRITICAL' }),
      'accounts',
      node('db', 'DATABASE'),
    ],
    [
      edge('gateway', 'payments'),
      edge('gateway', 'accounts'),
      edge('payments', 'db', 'DATA_ACCESS'),
      edge('accounts', 'db', 'DATA_ACCESS'),
    ],
  );

const impact = (g: ArchitectureGraph, origin: string) =>
  failureImpact(indexDependencies(g), origin);
const keys = (g: ArchitectureGraph) => analyze(g).map((f) => f.key);

describe('failureImpact', () => {
  it('follows dependencies upstream with an explaining path', () => {
    const found = impact(fintech(), 'db');
    expect(found.map((i) => i.nodeId)).toEqual([
      'accounts',
      'gateway',
      'payments',
    ]);
    expect(found[1].pathNodeIds).toEqual(['db', 'accounts', 'gateway']);
  });

  it('terminates on cycles and never reports the origin', () => {
    const g = graph(['a', 'b'], [edge('a', 'b'), edge('b', 'a')]);
    expect(impact(g, 'a').map((i) => i.nodeId)).toEqual(['b']);
  });

  it('degrades across an asynchronous link', () => {
    const g = graph(
      ['a', 'b', 'c'],
      [edge('a', 'b'), edge('b', 'c', 'ASYNC_DEPENDENCY')],
    );
    expect(impact(g, 'c').map((i) => i.effect)).toEqual([
      'DEGRADED',
      'DEGRADED',
    ]);
  });

  it('prefers a better supported path over a shorter one', () => {
    const g = graph(
      ['app', 'mid', 'db'],
      [
        edge('app', 'db', 'DATA_ACCESS', { verificationStatus: 'UNVERIFIED' }),
        edge('app', 'mid'),
        edge('mid', 'db'),
      ],
    );
    const app = impact(g, 'db').find((i) => i.nodeId === 'app');
    expect(app).toMatchObject({
      weakestStatus: 'DECLARED',
      pathNodeIds: ['db', 'mid', 'app'],
    });
  });

  it('keeps a workload up when one of two hosts fails', () => {
    const g = graph(
      ['app', node('h1', 'SERVER'), node('h2', 'SERVER')],
      [edge('app', 'h1', 'HOSTED_ON'), edge('app', 'h2', 'HOSTED_ON')],
    );
    expect(impact(g, 'h1')).toEqual([]);
  });
});

describe('analyze', () => {
  it('finds the known answers for the fintech fixture', () => {
    // Losing payments also takes the gateway down, so it is a candidate too.
    expect(keys(fintech())).toEqual([
      'AA-SPOF-001:db',
      'AA-SPOF-001:payments',
      'AA-SHARED-001:db',
    ]);
    const [spof] = analyze(fintech());
    expect(spof).toMatchObject({ severity: 'CRITICAL', ruleVersion: 1 });
    expect(spof.evidence).toHaveLength(spof.edgeIds.length);
    expect(spof.confidence.value).toBe(0.7);
    // Readers see component names, not internal relationship IDs.
    expect(spof.confidence.reason).toContain('accounts → db');
  });

  it('rates a critical component critical even if its dependants are not', () => {
    const g = graph(
      ['api', node('db', 'DATABASE', { criticality: 'CRITICAL' })],
      [edge('api', 'db', 'DATA_ACCESS')],
    );
    expect(analyze(g)).toMatchObject([{ severity: 'CRITICAL' }]);
  });

  it('lowers confidence, without hiding the finding, for replicas', () => {
    const g = fintech();
    g.nodes[3].properties = { replicas: 3 };
    expect(analyze(g)[0].confidence.value).toBe(0.35);
  });

  it('flags cycles and unconfirmed critical links', () => {
    const g = fintech();
    g.edges.push(edge('db', 'payments'));
    g.edges[2].verificationStatus = 'INFERRED';
    expect(keys(g)).toEqual(
      expect.arrayContaining([
        'AA-CYCLE-001:db,payments',
        'AA-EVIDENCE-001:payments>db',
      ]),
    );
  });

  it('says nothing about a graph with no dependencies', () => {
    expect(analyze(graph(['a', 'b'], []))).toEqual([]);
  });

  it('gives the same result whatever the input order', () => {
    const g = fintech();
    const reversed = {
      nodes: [...g.nodes].reverse(),
      edges: [...g.edges].reverse(),
    };
    expect(analyze(reversed)).toEqual(analyze(g));
  });

  it('handles a few hundred nodes quickly', () => {
    const ids = Array.from({ length: 500 }, (_, i) => `n${i}`);
    const g = graph(
      ids,
      ids.slice(1).map((id, i) => edge(id, ids[Math.floor(i / 3)])),
    );
    const start = performance.now();
    expect(analyze(g).length).toBeGreaterThan(0);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
