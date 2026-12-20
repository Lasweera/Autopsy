import type { ArchitectureGraph, NodeType, Properties } from '@autopsy/domain';
import { evaluatePolicies } from './policy.js';
import { replayDecision } from './replay.js';

const provenance = {
  sourceType: 'MANUAL' as const,
  extractedAt: '2026-01-01T00:00:00.000Z',
};
const node = (id: string, type: NodeType, replicas?: number) => ({
  id,
  name: id,
  type,
  criticality: 'HIGH' as const,
  properties: (replicas ? { replicas } : {}) as Properties,
  tags: [],
  provenance,
});
const graph: ArchitectureGraph = {
  nodes: [node('web', 'FRONTEND'), node('db', 'DATABASE', 1)],
  edges: [
    {
      id: 'e',
      sourceNodeId: 'web',
      targetNodeId: 'db',
      type: 'DATA_ACCESS',
      direction: 'DIRECTED',
      properties: {},
      verificationStatus: 'DECLARED',
      provenance,
    },
  ],
};

describe('project policies', () => {
  it('reports each breach at the severity the project chose', () => {
    const findings = evaluatePolicies(graph, [
      {
        id: 'p1',
        name: 'No direct database use',
        severity: 'CRITICAL',
        rule: {
          kind: 'FORBIDDEN_DEPENDENCY',
          fromType: 'FRONTEND',
          toType: 'DATABASE',
        },
      },
      {
        id: 'p2',
        name: 'Two databases',
        severity: 'HIGH',
        rule: { kind: 'MINIMUM_REPLICAS', nodeType: 'DATABASE', minimum: 2 },
      },
      {
        id: 'p3',
        name: 'Zoned',
        severity: 'LOW',
        rule: {
          kind: 'REQUIRED_PROPERTY',
          nodeType: 'DATABASE',
          property: 'trustZone',
        },
      },
    ]);
    expect(findings.map((f) => [f.key, f.severity])).toEqual([
      ['AA-POLICY-001:p1:e', 'CRITICAL'],
      ['AA-POLICY-001:p2:db', 'HIGH'],
      ['AA-POLICY-001:p3:db', 'LOW'],
    ]);
  });
});

describe('decision replay', () => {
  const today = '2026-12-20';

  it('says nothing has moved when nothing has', () => {
    const version = { number: 1, graph };
    expect(
      replayDecision({
        today,
        baseline: version,
        current: version,
        cited: [],
        contradicting: [],
        assumptions: [],
      }),
    ).toMatchObject({ concerns: [], changes: [] });
  });

  it('names what has changed since the decision', () => {
    const { concerns, changes } = replayDecision({
      today,
      baseline: { number: 1, graph },
      current: {
        number: 2,
        graph: {
          nodes: [graph.nodes[0], node('cache', 'CACHE')],
          edges: [],
        },
      },
      cited: [{ summary: 'Load test', retired: true }],
      contradicting: [{ summary: 'Outage' }],
      assumptions: [
        { statement: 'Low traffic', status: 'OPEN', reviewDate: '2026-01-01' },
        { statement: 'One region', status: 'REJECTED', reviewDate: today },
      ],
    });
    expect(concerns).toEqual(
      expect.arrayContaining([
        'Cited evidence retired: Load test',
        'New evidence against: Outage',
        'Assumption overdue for review: Low traffic',
        'Assumption rejected: One region',
        'Component removed: db',
      ]),
    );
    expect(changes).toContain('Component added: cache');
    expect(changes).toContain('Link removed: web to db (DATA_ACCESS)');
  });
});
