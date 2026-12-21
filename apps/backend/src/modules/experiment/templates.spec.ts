import type { ArchitectureGraph } from '@autopsy/domain';
import {
  commands,
  IMAGE,
  observe,
  Parameters,
  predict,
  verdict,
  type Stats,
} from './templates.js';

const stats = (over: Partial<Stats> = {}): Stats => ({
  requests: 20,
  ok: 20,
  fallback: 0,
  failed: 0,
  p50Ms: 5,
  p95Ms: 10,
  maxMs: 12,
  ...over,
});

const node = (id: string, type = 'BACKEND') => ({
  id,
  name: id,
  type,
  criticality: 'MEDIUM',
  properties: {},
  tags: [],
  provenance: { sourceType: 'MANUAL', extractedAt: '2026-01-01T00:00:00.000Z' },
});

describe('experiment parameters', () => {
  it('fills defaults and refuses anything outside the limits', () => {
    expect(Parameters.parse({})).toMatchObject({ requests: 20, retries: 0 });
    for (const bad of [
      { requests: 1000 },
      { timeoutMs: 5 },
      { retries: 10 },
      { fallback: 'yes' },
      { command: 'rm -rf /' },
      { requests: 50, timeoutMs: 5000, retries: 3 },
    ]) {
      expect(Parameters.safeParse(bad).success, JSON.stringify(bad)).toBe(
        false,
      );
    }
  });
});

describe('docker commands', () => {
  const id = '12345678-aaaa-bbbb-cccc-1234567890ab';
  const c = commands(id);
  const all = [
    c.network,
    c.dependency(0),
    c.client(Parameters.parse({}), true),
  ];

  it('never uses a shell, a mount, the host network or privileges', () => {
    for (const argv of all.flat()) {
      expect(argv).not.toMatch(
        /^(--privileged|--network=host|-v|--volume|--mount)$/,
      );
      expect(argv).not.toContain('docker.sock');
    }
    expect(c.network).toContain('--internal');
  });

  it('hardens every container and uses only the built image', () => {
    for (const run of [
      c.dependency(0),
      c.client(Parameters.parse({}), false),
    ]) {
      for (const flag of ['--read-only', '--cap-drop', 'no-new-privileges']) {
        expect(run).toContain(flag);
      }
      expect(run).toContain('--pull');
      expect(run.at(-1)).toBe(IMAGE);
      expect(run).toContain(`autopsy-experiment=${id}`);
    }
  });

  it('puts numbers, and only numbers, into the environment', () => {
    const run = c.client(
      Parameters.parse({ requests: 7, fallback: true }),
      true,
    );
    expect(run).toContain('REQUESTS=7');
    expect(run).toContain('FALLBACK=true');
  });
});

describe('what was measured', () => {
  it('reads a stopped dependency', () => {
    expect(
      observe('STOP_DEPENDENCY', stats(), stats({ failed: 20, ok: 0 })),
    ).toBe('FAILED');
    expect(
      observe('STOP_DEPENDENCY', stats(), stats({ fallback: 20, ok: 0 })),
    ).toBe('DEGRADED');
    expect(observe('STOP_DEPENDENCY', stats(), stats())).toBe('UNAFFECTED');
  });

  it('reads added latency against the baseline', () => {
    expect(observe('ADD_LATENCY', stats(), stats({ p95Ms: 520 }), 500)).toBe(
      'SLOWER',
    );
    expect(observe('ADD_LATENCY', stats(), stats({ p95Ms: 40 }), 500)).toBe(
      'UNAFFECTED',
    );
    expect(observe('ADD_LATENCY', stats(), stats({ failed: 3 }), 500)).toBe(
      'FAILED',
    );
  });

  it('compares with what the model said', () => {
    expect(verdict('UNAVAILABLE', 'FAILED').verdict).toBe('AGREES');
    expect(verdict('UNAVAILABLE', 'DEGRADED').verdict).toBe('DIFFERS');
    expect(verdict(null, 'UNAFFECTED').verdict).toBe('AGREES');
    expect(verdict(null, 'FAILED').verdict).toBe('DIFFERS');
    expect(verdict('MAY_TIME_OUT', 'SLOWER').verdict).toBe('AGREES');
    expect(verdict('TIMEOUT_UNKNOWN', 'FAILED').verdict).toBe('NOT_COMPARABLE');
  });
});

describe('prediction', () => {
  it('asks the scenario model what a failure does to the caller', () => {
    const graph = {
      nodes: [node('api'), node('db', 'DATABASE')],
      edges: [
        {
          id: 'e1',
          sourceNodeId: 'api',
          targetNodeId: 'db',
          type: 'DATA_ACCESS',
          direction: 'DIRECTED',
          verificationStatus: 'VERIFIED',
          properties: {},
          provenance: {
            sourceType: 'MANUAL',
            extractedAt: '2026-01-01T00:00:00.000Z',
          },
        },
      ],
    } as unknown as ArchitectureGraph;
    expect(
      predict(graph, 'STOP_DEPENDENCY', 'api', 'db', Parameters.parse({})),
    ).toBe('UNAVAILABLE');
    expect(
      predict(graph, 'STOP_DEPENDENCY', 'db', 'api', Parameters.parse({})),
    ).toBeNull();
  });
});
