import type { ArchitectureGraph } from '@autopsy/domain';
import { availability, declaredAvailability } from './availability.js';

const provenance = {
  sourceType: 'MANUAL',
  extractedAt: '2026-01-01T00:00:00.000Z',
};
const node = (id: string, properties: object = {}) => ({
  id,
  name: id,
  type: 'BACKEND',
  criticality: 'MEDIUM',
  properties,
  tags: [],
  provenance,
});
const edge = (s: string, t: string, type = 'SYNC_DEPENDENCY') => ({
  id: `${s}>${t}`,
  sourceNodeId: s,
  targetNodeId: t,
  type,
  direction: 'DIRECTED',
  verificationStatus: 'DECLARED',
  properties: {},
  provenance,
});
const graph = (nodes: object[], edges: object[]) =>
  ({ nodes, edges }) as unknown as ArchitectureGraph;
const of = (g: ArchitectureGraph, id: string) =>
  availability(g).find((r) => r.nodeId === id)!;

describe('declaredAvailability', () => {
  it('reads shares and percentages, and nothing else', () => {
    expect(declaredAvailability(0.999)).toBe(0.999);
    expect(declaredAvailability(99.9)).toBeCloseTo(0.999);
    expect(declaredAvailability('99.9%')).toBeCloseTo(0.999);
    for (const bad of [0, -1, 101, 'high', null, undefined, {}]) {
      expect(declaredAvailability(bad)).toBeUndefined();
    }
  });
});

describe('availability', () => {
  it('multiplies a component with what it needs', () => {
    const g = graph(
      [
        node('api', { availability: 0.999 }),
        node('db', { availability: 0.99 }),
      ],
      [edge('api', 'db')],
    );
    expect(of(g, 'api').availability).toBeCloseTo(0.98901, 5);
    expect(of(g, 'api').bound).toBe('ESTIMATE');
    expect(of(g, 'db').availability).toBe(0.99);
  });

  it('counts a shared dependency once', () => {
    const g = graph(
      [
        node('web', { availability: 1 }),
        node('a', { availability: 0.9 }),
        node('b', { availability: 0.9 }),
        node('db', { availability: 0.9 }),
      ],
      [edge('web', 'a'), edge('web', 'b'), edge('a', 'db'), edge('b', 'db')],
    );
    expect(of(g, 'web').availability).toBeCloseTo(0.9 ** 3, 6);
  });

  it('ignores asynchronous dependencies and survives cycles', () => {
    const g = graph(
      [node('a', { availability: 0.9 }), node('b', { availability: 0.5 })],
      [edge('a', 'b', 'ASYNC_DEPENDENCY'), edge('b', 'a'), edge('a', 'b')],
    );
    expect(of(g, 'a').availability).toBeCloseTo(0.45);
    const async = graph(
      [node('a', { availability: 0.9 }), node('b', { availability: 0.5 })],
      [edge('a', 'b', 'ASYNC_DEPENDENCY')],
    );
    expect(of(async, 'a').availability).toBe(0.9);
  });

  it('treats replicas as independent', () => {
    const g = graph([node('x', { availability: 0.9, replicas: 2 })], []);
    expect(of(g, 'x').availability).toBeCloseTo(0.99);
  });

  it('says an undeclared dependency makes the figure an upper bound', () => {
    const g = graph(
      [node('api', { availability: 0.999 }), node('db')],
      [edge('api', 'db')],
    );
    expect(of(g, 'api')).toMatchObject({
      availability: 0.999,
      bound: 'UPPER_BOUND',
      undeclared: ['db'],
    });
    expect(availability(graph([node('db')], []))).toEqual([]);
  });

  it('turns it into minutes of downtime a month', () => {
    const g = graph([node('x', { availability: 0.999 })], []);
    expect(of(g, 'x').downtimeMinutesPerMonth).toBe(43.2);
  });
});
