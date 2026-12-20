import { edge, node, threeTier } from './fixtures.js';
import { canonicalJson, contentHash } from './snapshot.js';
import { findDependencyCycles, validateGraph } from './validate.js';

const codes = (graph: Parameters<typeof validateGraph>[0]) =>
  validateGraph(graph).map((d) => d.code);

describe('validateGraph', () => {
  it('accepts a three-tier architecture', () => {
    expect(validateGraph(threeTier())).toEqual([]);
  });

  it.each([
    ['DANGLING_EDGE', edge('payments', 'missing')],
    ['SELF_LOOP', edge('payments', 'payments')],
    ['UNUSUAL_HOST', edge('payments', 'ledger-db', 'HOSTED_ON')],
    [
      'CONFIDENCE_RANGE',
      {
        ...edge('gateway', 'ledger-db'),
        confidence: { value: 2, reason: 'x' },
      },
    ],
  ])('reports %s', (code, extra) => {
    const graph = threeTier();
    graph.edges.push(extra);
    expect(codes(graph)).toContain(code);
  });

  it('reports duplicate names and isolated nodes as warnings', () => {
    const graph = threeTier();
    graph.nodes.push({ ...node('other', 'CACHE'), name: 'Payments' });
    const found = validateGraph(graph);
    expect(found.map((d) => d.code)).toEqual([
      'DUPLICATE_NAME',
      'ISOLATED_NODE',
    ]);
    expect(found.every((d) => d.severity === 'WARNING')).toBe(true);
  });
});

describe('findDependencyCycles', () => {
  it('finds a cycle once and terminates', () => {
    const graph = threeTier();
    graph.edges.push(edge('ledger-db', 'gateway'));
    expect(findDependencyCycles(graph)).toEqual([
      ['gateway', 'ledger-db', 'payments'],
    ]);
  });

  it('ignores relationships that are not dependencies', () => {
    const graph = threeTier();
    graph.edges.push(edge('ledger-db', 'gateway', 'NETWORK_REACHABILITY'));
    expect(findDependencyCycles(graph)).toEqual([]);
  });

  it('handles a very long chain without overflowing', () => {
    const ids = Array.from({ length: 20_000 }, (_, i) => `n${i}`);
    const graph = {
      nodes: ids.map((id) => node(id, 'BACKEND')),
      edges: ids.slice(1).map((id, i) => edge(ids[i], id)),
    };
    expect(findDependencyCycles(graph)).toEqual([]);
  });
});

describe('contentHash', () => {
  it('ignores element and key order', () => {
    const graph = threeTier();
    const shuffled = {
      nodes: [...graph.nodes]
        .reverse()
        .map((n) => Object.fromEntries(Object.entries(n).reverse())),
      edges: [...graph.edges].reverse(),
    } as unknown as typeof graph;
    expect(contentHash(shuffled)).toBe(contentHash(graph));
    expect(canonicalJson(shuffled)).toBe(canonicalJson(graph));
  });

  it('changes when the content changes', () => {
    const graph = threeTier();
    const before = contentHash(graph);
    graph.nodes[0].criticality = 'CRITICAL';
    expect(contentHash(graph)).not.toBe(before);
  });
});
