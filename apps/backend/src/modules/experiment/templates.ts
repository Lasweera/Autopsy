import { simulate, type Failure, type Outcome } from '@autopsy/analysis-engine';
import type { ArchitectureGraph } from '@autopsy/domain';
import { z } from 'zod';

export const IMAGE = 'autopsy-standin:1';
export const LABEL = 'autopsy-experiment';
/** Everything an experiment may use, and the most it may take. */
export const LIMITS = {
  containers: 2,
  cpus: 0.5,
  memoryMiB: 256,
  processes: 100,
  seconds: 300,
} as const;
export const TEMPLATES = ['STOP_DEPENDENCY', 'ADD_LATENCY'] as const;
export type Template = (typeof TEMPLATES)[number];
export const NOTICE =
  'Measured on stand-in services shaped like this one link, using the numbers above. It tests the dependency pattern, not your software.';

/** Numbers within limits, never text that reaches a command. */
export const Parameters = z
  .strictObject({
    requests: z.number().int().min(5).max(50).default(20),
    timeoutMs: z.number().int().min(100).max(5000).default(1000),
    retries: z.number().int().min(0).max(3).default(0),
    fallback: z.boolean().default(false),
    addedLatencyMs: z.number().int().min(10).max(2000).optional(),
  })
  .refine(
    (p) => p.requests * p.timeoutMs * (1 + p.retries) <= 60_000,
    'Requests x timeout x attempts may not pass 60 seconds',
  );
export type Parameters = z.infer<typeof Parameters>;

export interface Stats {
  requests: number;
  ok: number;
  fallback: number;
  failed: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

export type Observed = 'FAILED' | 'DEGRADED' | 'SLOWER' | 'UNAFFECTED';

export function predict(
  graph: ArchitectureGraph,
  template: Template,
  sourceId: string,
  targetId: string,
  parameters: Parameters,
): Outcome | null {
  const failure: Failure =
    template === 'STOP_DEPENDENCY'
      ? { type: 'OUTAGE', nodeIds: [targetId] }
      : {
          type: 'LATENCY',
          nodeId: targetId,
          addedMs: parameters.addedLatencyMs ?? 0,
        };
  const result = simulate(graph, [], failure).baseline;
  return result.affected.find((a) => a.nodeId === sourceId)?.outcome ?? null;
}

export function buildPlan(input: {
  template: Template;
  source: { id: string; name: string };
  target: { id: string; name: string };
  parameters: Parameters;
  prediction: Outcome | null;
}) {
  const { template, source, target, parameters: p } = input;
  const call = `${source.name} calls ${target.name} ${p.requests} times, waiting at most ${p.timeoutMs} ms, with ${p.retries} retries and ${p.fallback ? 'a' : 'no'} fallback`;
  return {
    template,
    source: input.source,
    target: input.target,
    parameters: p,
    image: IMAGE,
    limits: { ...LIMITS, network: 'internal, no outbound traffic' },
    steps: [
      'Create a private network with no outbound traffic.',
      `Start a stand-in for ${target.name}.`,
      `Baseline: ${call}.`,
      template === 'STOP_DEPENDENCY'
        ? `Stop the stand-in for ${target.name}.`
        : `Restart the stand-in for ${target.name} with ${p.addedLatencyMs} ms added to every answer.`,
      `Again: ${call}.`,
      'Remove the containers and the network.',
    ],
    prediction: input.prediction,
    notice: NOTICE,
  };
}

const hardening = [
  '--read-only',
  '--cap-drop',
  'ALL',
  '--security-opt',
  'no-new-privileges',
  '--pids-limit',
  String(LIMITS.processes),
  '--memory',
  `${LIMITS.memoryMiB}m`,
  '--memory-swap',
  `${LIMITS.memoryMiB}m`,
  '--cpus',
  String(LIMITS.cpus),
  '--user',
  '1000:1000',
  // The image is built ahead. Nothing is fetched during a run.
  '--pull',
  'never',
];

const names = (id: string) => ({
  network: `autopsy-exp-${id.slice(0, 8)}`,
  dependency: `autopsy-exp-${id.slice(0, 8)}-dependency`,
});

/** The only Docker commands the runner issues, as argument lists. */
export function commands(id: string) {
  const n = names(id);
  const label = ['--label', `${LABEL}=${id}`];
  return {
    names: n,
    network: ['network', 'create', '--internal', ...label, n.network],
    dependency: (delayMs: number) => [
      'run',
      '-d',
      '--name',
      n.dependency,
      '--network',
      n.network,
      '--network-alias',
      'dependency',
      ...hardening,
      ...label,
      '-e',
      'ROLE=serve',
      '-e',
      `DELAY_MS=${delayMs}`,
      IMAGE,
    ],
    client: (p: Parameters, first: boolean) => [
      'run',
      '--rm',
      '--network',
      n.network,
      ...hardening,
      ...label,
      '-e',
      'ROLE=call',
      '-e',
      `REQUESTS=${p.requests}`,
      '-e',
      `TIMEOUT_MS=${p.timeoutMs}`,
      '-e',
      `RETRIES=${p.retries}`,
      '-e',
      `FALLBACK=${p.fallback}`,
      '-e',
      `WAIT_READY=${first}`,
      IMAGE,
    ],
    stop: ['stop', '--time', '1', n.dependency],
    remove: ['rm', '--force', n.dependency],
    removeNetwork: ['network', 'rm', n.network],
  };
}

const slower = (base: Stats, fault: Stats, added: number) =>
  fault.p95Ms >= base.p95Ms + added * 0.5;

export function observe(
  template: Template,
  base: Stats,
  fault: Stats,
  added = 0,
): Observed {
  if (fault.failed > 0) return 'FAILED';
  if (template === 'STOP_DEPENDENCY') {
    return fault.fallback > 0 ? 'DEGRADED' : 'UNAFFECTED';
  }
  return slower(base, fault, added) ? 'SLOWER' : 'UNAFFECTED';
}

/** What the model said against what was measured. */
export function verdict(
  predicted: Outcome | null,
  observed: Observed,
): { verdict: 'AGREES' | 'DIFFERS' | 'NOT_COMPARABLE'; summary: string } {
  const said = predicted
    ? `the model said ${predicted}`
    : 'the model said no effect';
  const saw = `measured: ${observed}`;
  if (predicted === 'TIMEOUT_UNKNOWN') {
    return {
      verdict: 'NOT_COMPARABLE',
      summary: `Not comparable: ${said}; ${saw}.`,
    };
  }
  const expected: Observed[] =
    predicted === null
      ? ['UNAFFECTED']
      : predicted === 'UNAVAILABLE'
        ? ['FAILED']
        : predicted === 'DEGRADED'
          ? ['DEGRADED']
          : predicted === 'SLOWER'
            ? ['SLOWER']
            : ['FAILED', 'SLOWER'];
  const agrees = expected.includes(observed);
  return {
    verdict: agrees ? 'AGREES' : 'DIFFERS',
    summary: `${agrees ? 'Agrees' : 'Differs'}: ${said}; ${saw}.`,
  };
}
