import type {
  ArchitectureEdge,
  ArchitectureGraph,
  EdgeType,
  NodeType,
} from '@autopsy/domain';
import { analyze } from './analyze.js';
import { renderInvestigationReport, renderReport } from './report.js';
import { applyChanges, ScenarioError, simulate } from './scenario.js';

const provenance = {
  sourceType: 'MANUAL' as const,
  extractedAt: '2026-01-01T00:00:00.000Z',
};
const node = (id: string, type: NodeType = 'BACKEND') => ({
  id,
  name: id,
  type,
  criticality: 'HIGH' as const,
  properties: {},
  tags: [],
  provenance,
});
const edge = (
  source: string,
  target: string,
  type: EdgeType = 'SYNC_DEPENDENCY',
  properties: ArchitectureEdge['properties'] = {},
): ArchitectureEdge => ({
  id: `${source}>${target}`,
  sourceNodeId: source,
  targetNodeId: target,
  type,
  direction: 'DIRECTED',
  properties,
  verificationStatus: 'DECLARED',
  provenance,
});
const system = (): ArchitectureGraph => ({
  nodes: [
    node('web'),
    node('api'),
    node('db', 'DATABASE'),
    node('queue', 'MESSAGE_QUEUE'),
  ],
  edges: [
    edge('web', 'api', 'SYNC_DEPENDENCY', { timeoutMs: 1000 }),
    edge('api', 'db', 'DATA_ACCESS', { timeoutMs: 200 }),
    edge('api', 'queue', 'ASYNC_DEPENDENCY'),
  ],
});
const outage = { type: 'OUTAGE' as const, nodeIds: ['db'] };

describe('simulate', () => {
  it('shows what a standby would spare, leaving the baseline alone', () => {
    const graph = system();
    const copy = structuredClone(graph);
    const result = simulate(
      graph,
      [{ op: 'ADD_STANDBY', nodeId: 'db' }],
      outage,
    );
    expect(graph).toEqual(copy);
    expect(result.label).toBe('SIMULATED');
    expect(result.comparison.noLongerAffected).toEqual(['api', 'web']);
    expect(result.scenario.affected).toEqual([]);
    expect(result.comparison.findingsResolved.map((f) => f.key)).toContain(
      'AA-SPOF-001:db',
    );
    expect(result.assumptions.join()).toContain('None of this is verified');
  });

  it('gives the same result every time', () => {
    expect(simulate(system(), [], outage)).toEqual(
      simulate(system(), [], outage),
    );
  });

  it('shows the effect of removing a dependency', () => {
    const result = simulate(
      system(),
      [{ op: 'REMOVE_EDGE', edgeId: 'api>db' }],
      outage,
    );
    expect(result.comparison.noLongerAffected).toEqual(['api', 'web']);
  });

  it('judges latency against link timeouts, on synchronous paths', () => {
    const result = simulate(system(), [{ op: 'ADD_STANDBY', nodeId: 'db' }], {
      type: 'LATENCY',
      nodeId: 'db',
      addedMs: 500,
    });
    expect(result.baseline.affected.map((a) => [a.nodeId, a.outcome])).toEqual([
      ['api', 'MAY_TIME_OUT'],
      ['web', 'MAY_TIME_OUT'],
    ]);
    // A standby does nothing for slowness.
    expect(result.scenario.affected).toEqual(result.baseline.affected);
  });

  it('estimates a queue backlog', () => {
    const result = simulate(system(), [], {
      type: 'QUEUE_BACKLOG',
      nodeId: 'queue',
      arrivalPerSecond: 150,
      processingPerSecond: 100,
      durationSeconds: 60,
      capacity: 1000,
    });
    expect(result.baseline.backlog).toEqual({
      messages: 3000,
      fullAfterSeconds: 20,
    });
    expect(result.baseline.affected.map((a) => a.nodeId)).toEqual(['api']);
  });

  it('fails a workload that loses every host', () => {
    const graph: ArchitectureGraph = {
      nodes: ['web', 'api', 'h1', 'h2'].map((id) => node(id, 'SERVER')),
      edges: [
        edge('web', 'api'),
        edge('api', 'h1', 'HOSTED_ON'),
        edge('api', 'h2', 'HOSTED_ON'),
      ],
    };
    const result = simulate(graph, [], {
      type: 'OUTAGE',
      nodeIds: ['h1', 'h2'],
    });
    expect(result.baseline.failedNodeIds).toEqual(['api', 'h1', 'h2']);
    expect(result.baseline.affected.map((a) => a.nodeId)).toEqual(['web']);
  });

  it('refuses meaningless or invalid scenarios', () => {
    const bad = [
      () => simulate(system(), [], { type: 'NONE' }),
      () => simulate(system(), [], { type: 'OUTAGE', nodeIds: ['nope'] }),
      () => applyChanges(system(), [{ op: 'REMOVE_EDGE', edgeId: 'nope' }]),
      () =>
        simulate(system(), [], {
          type: 'QUEUE_BACKLOG',
          nodeId: 'db',
          arrivalPerSecond: 1,
          processingPerSecond: 1,
          durationSeconds: 1,
        }),
    ];
    for (const attempt of bad) expect(attempt).toThrow(ScenarioError);
  });

  it('writes a labelled report that keeps names from becoming markup', () => {
    const graph = system();
    graph.nodes[0].name = '<img src=x> [click](http://example.test)\n# fake';
    const report = renderReport(simulate(graph, [], outage), {
      scenarioName: 'DB down',
      snapshotHash: 'abc',
      createdAt: '2026-01-01',
    });
    expect(report).toContain('**SIMULATED**');
    expect(report).toContain('abc');
    expect(report).not.toContain('<img src=x>');
    expect(report).not.toContain('\n# fake');
  });
});

describe('renderInvestigationReport', () => {
  it('states scope, findings and evidence, without letting text be markup', () => {
    const graph = system();
    const report = renderInvestigationReport({
      projectName: '# Pay',
      versionNumber: 2,
      snapshotHash: 'abc',
      rulesetVersion: '1.3.0',
      resultHash: 'def',
      ranAt: '2026-01-01',
      generatedAt: '2026-01-02',
      graph,
      findings: analyze(graph),
      evidence: [
        {
          elementId: 'api>db',
          kind: 'REVIEW',
          stance: 'SUPPORTS',
          summary: 'Seen <script>x</script>',
          recordedAt: '2026-01-01',
        },
      ],
      assumptions: [
        {
          elementIds: ['db'],
          elementLabels: ['db'],
          statement: 'Backups | work',
          rationale: 'Never restored',
          owner: 'Ops',
          confidence: 'LOW',
          status: 'OPEN',
          reviewDate: '2025-12-31',
        },
      ],
    });
    expect(report).toContain('**Recorded assumptions**');
    expect(report).toContain('Backups \\| work');
    expect(report).toContain('OVERDUE');
    expect(report).toContain('Version 2: 4 components, 3 relationships');
    expect(report).toContain('single point of failure');
    expect(report).toContain('api → db: SUPPORTS (REVIEW');
    expect(report).toContain('**Limitations**');
    expect(report).not.toContain('<script>');
    expect(report).toContain('report: \\# Pay');
  });
});

describe('policies in a scenario', () => {
  it('reports a breach that a change removes', () => {
    const graph: ArchitectureGraph = {
      nodes: [
        {
          id: 'db',
          name: 'db',
          type: 'DATABASE',
          criticality: 'HIGH',
          properties: {},
          tags: [],
          provenance: {
            sourceType: 'MANUAL',
            extractedAt: '2026-01-01T00:00:00.000Z',
          },
        },
      ],
      edges: [],
    };
    const result = simulate(
      graph,
      [{ op: 'SET_REPLICAS', nodeId: 'db', replicas: 3 }],
      { type: 'NONE' },
      [
        {
          id: 'p1',
          name: 'Two copies of every database',
          severity: 'HIGH',
          rule: { kind: 'MINIMUM_REPLICAS', nodeType: 'DATABASE', minimum: 2 },
        },
      ],
    );
    expect(result.comparison.findingsResolved.map((f) => f.ruleId)).toContain(
      'AA-POLICY-001',
    );
  });
});
