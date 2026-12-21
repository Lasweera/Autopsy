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
    expect(analyze(g).find((f) => f.ruleId === 'AA-SPOF-001')).toMatchObject({
      severity: 'CRITICAL',
    });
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

  it('says only that nothing is linked when there are no links', () => {
    expect(keys(graph(['a', 'b'], []))).toEqual(['AA-ISOLATED-001']);
    expect(analyze(graph(['a'], []))).toEqual([]);
  });

  it('flags a synchronous call across regions, but not one with no region', () => {
    const inRegion = (region: string) => ({ properties: { region } });
    const g = graph(
      [
        node('web', 'BACKEND', inRegion('eu-west')),
        node('db', 'DATABASE', inRegion('us-east')),
        node('cache', 'CACHE'),
      ],
      [edge('web', 'db'), edge('web', 'cache')],
    );
    expect(keys(g).filter((k) => k.startsWith('AA-REGION'))).toEqual([
      'AA-REGION-001:web>db',
    ]);
  });

  it('flags every important component sharing one region', () => {
    const at = (criticality: 'HIGH' | 'CRITICAL', region = 'eu-west') =>
      node('x', 'BACKEND', { criticality, properties: { region } });
    const crowded = graph(
      [
        { ...at('CRITICAL'), id: 'a', name: 'a' },
        { ...at('HIGH'), id: 'b', name: 'b' },
      ],
      [edge('a', 'b')],
    );
    const found = analyze(crowded).filter((f) => f.ruleId === 'AA-REGION-002');
    expect(found).toHaveLength(1);
    expect(found[0]!.severity).toBe('HIGH');
    const spread = graph(
      [
        { ...at('CRITICAL'), id: 'a', name: 'a' },
        { ...at('HIGH', 'us-east'), id: 'b', name: 'b' },
      ],
      [edge('a', 'b')],
    );
    expect(keys(spread).filter((k) => k === 'AA-REGION-002')).toEqual([]);
  });

  it('flags a dependency that leaves a trust zone', () => {
    const g = fintech();
    g.nodes[3].properties = { trustZone: 'private' };
    g.nodes[1].properties = { trustZone: 'private' };
    expect(keys(g).filter((k) => k.startsWith('AA-TRUST'))).toEqual([
      'AA-TRUST-001:gateway>payments',
      'AA-TRUST-001:accounts>db',
    ]);
  });

  it('flags an exposed data store, but not an exposed service', () => {
    const g = fintech();
    g.nodes[0].properties = { publishedPorts: '443:443' };
    g.nodes[3].properties = { exposedBy: 'db (NodePort)' };
    expect(keys(g).filter((k) => k.startsWith('AA-EXPOSED'))).toEqual([
      'AA-EXPOSED-001:db',
    ]);
  });

  it('wants a fallback for a third party that an important part calls', () => {
    const g = graph(
      [
        node('pay', 'BACKEND', { criticality: 'HIGH' }),
        node('bank', 'PAYMENT_PROVIDER'),
        'queue',
      ],
      [edge('pay', 'bank')],
    );
    expect(keys(g)).toContain('AA-EXTERNAL-001:bank');
    g.edges.push(edge('pay', 'queue', 'RECOVERS_THROUGH'));
    expect(keys(g)).not.toContain('AA-EXTERNAL-001:bank');
  });

  it('wants a recovery path for an important store', () => {
    const db = node('db', 'DATABASE', { criticality: 'CRITICAL' });
    const g = graph(['api', db], [edge('api', 'db', 'DATA_ACCESS')]);
    expect(keys(g)).toContain('AA-RECOVERY-001:db');
    db.properties = { replicas: 2 };
    expect(keys(g)).not.toContain('AA-RECOVERY-001:db');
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

describe('attack paths', () => {
  it('traces the shortest way from an exposed component to a store', () => {
    const g = fintech();
    expect(keys(g).filter((k) => k.startsWith('AA-PATH'))).toEqual([]);
    g.nodes[0].properties = { publishedPorts: '443' };
    const found = analyze(g).filter((f) => f.ruleId === 'AA-PATH-001');
    expect(found.length).toBeGreaterThan(0);
    for (const f of found) {
      expect(f.nodeIds[0]).toBe(g.nodes[0].id);
      expect(f.edgeIds).toHaveLength(f.nodeIds.length - 1);
    }
  });
});
