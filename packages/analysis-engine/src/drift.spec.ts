import type { ArchitectureGraph } from '@autopsy/domain';
import { detectDrift } from './drift.js';

const provenance = {
  sourceType: 'MANUAL',
  extractedAt: '2026-01-01T00:00:00.000Z',
};
const node = (id: string, name: string, type = 'BACKEND', extra = {}) => ({
  id,
  name,
  type,
  criticality: 'MEDIUM',
  properties: {},
  tags: [],
  provenance,
  ...extra,
});
const edge = (id: string, s: string, t: string, extra = {}) => ({
  id,
  sourceNodeId: s,
  targetNodeId: t,
  type: 'SYNC_DEPENDENCY',
  direction: 'DIRECTED',
  verificationStatus: 'VERIFIED',
  properties: {},
  provenance,
  ...extra,
});
const graph = (nodes: object[], edges: object[]) =>
  ({ nodes, edges }) as unknown as ArchitectureGraph;

describe('detectDrift', () => {
  const baseline = graph(
    [node('a', 'api'), node('d', 'db', 'DATABASE')],
    [edge('e', 'a', 'd')],
  );

  it('finds nothing when only IDs and curated fields differ', () => {
    const current = graph(
      [
        node('x', 'API', 'BACKEND', { criticality: 'LOW', description: 'new' }),
        node('y', 'db', 'DATABASE'),
      ],
      [edge('z', 'x', 'y', { verificationStatus: 'INFERRED' })],
    );
    expect(detectDrift(baseline, current).inSync).toBe(true);
  });

  it('finds added and removed components and relationships', () => {
    const current = graph(
      [node('x', 'api'), node('c', 'cache', 'CACHE')],
      [edge('z', 'x', 'c')],
    );
    const drift = detectDrift(baseline, current);
    expect(drift.added.map((i) => i.label)).toEqual([
      'cache',
      'api -> cache (sync dependency)',
    ]);
    expect(drift.removed.map((i) => i.label)).toEqual([
      'db',
      'api -> db (sync dependency)',
    ]);
    expect(drift.inSync).toBe(false);
  });

  it('finds a changed property or direction', () => {
    const current = graph(
      [
        node('x', 'api', 'BACKEND', { properties: { replicas: 3 } }),
        node('y', 'db', 'DATABASE'),
      ],
      [edge('z', 'x', 'y', { direction: 'BIDIRECTIONAL' })],
    );
    const drift = detectDrift(baseline, current);
    expect(drift.changed).toEqual([
      {
        label: 'api',
        kind: 'COMPONENT',
        changes: [{ field: 'properties', before: {}, after: { replicas: 3 } }],
      },
      {
        label: 'api -> db (sync dependency)',
        kind: 'RELATIONSHIP',
        changes: [
          { field: 'direction', before: 'DIRECTED', after: 'BIDIRECTIONAL' },
        ],
      },
    ]);
  });

  it('reports names it cannot match instead of guessing', () => {
    const twin = graph([node('a', 'api'), node('b', 'api')], []);
    expect(detectDrift(twin, twin).ambiguous).toEqual(['api']);
  });
});
