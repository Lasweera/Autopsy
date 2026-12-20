import type { ArchitectureGraph, VerificationStatus } from '@autopsy/domain';
import { analyze, RULESET_VERSION, type Finding } from './analyze.js';
import { evaluatePolicies, type Policy } from './policy.js';
import {
  failureImpact,
  indexDependencies,
  WEAKNESS,
  type DependencyIndex,
} from './graph.js';

/** An explicit edit to a copy of the baseline. */
export type Change =
  | { op: 'REMOVE_NODE'; nodeId: string }
  | { op: 'REMOVE_EDGE'; edgeId: string }
  | { op: 'SET_REPLICAS'; nodeId: string; replicas: number }
  | { op: 'ADD_STANDBY'; nodeId: string };

/** What goes wrong. It is applied to the baseline and to the scenario. */
export type Failure =
  | { type: 'NONE' }
  | { type: 'OUTAGE'; nodeIds: string[] }
  | { type: 'LATENCY'; nodeId: string; addedMs: number }
  | {
      type: 'QUEUE_BACKLOG';
      nodeId: string;
      arrivalPerSecond: number;
      processingPerSecond: number;
      durationSeconds: number;
      capacity?: number;
    };

export type Outcome =
  | 'UNAVAILABLE'
  | 'DEGRADED'
  | 'MAY_TIME_OUT'
  | 'SLOWER'
  | 'TIMEOUT_UNKNOWN'
  | 'BACKLOG';

export interface Affected {
  nodeId: string;
  outcome: Outcome;
  pathNodeIds: string[];
  pathEdgeIds: string[];
  weakestStatus: VerificationStatus;
}

export interface SideResult {
  /** Components that fail in themselves: chosen, or left with no host. */
  failedNodeIds: string[];
  affected: Affected[];
  backlog?: { messages: number; fullAfterSeconds?: number };
}

export interface Simulation {
  label: 'SIMULATED';
  rulesetVersion: string;
  /** Names of every baseline component, for readers. */
  names: Record<string, string>;
  changes: string[];
  failure: string;
  assumptions: string[];
  limitations: string[];
  baseline: SideResult;
  scenario: SideResult;
  comparison: {
    noLongerAffected: string[];
    newlyAffected: string[];
    changedOutcome: { nodeId: string; from: Outcome; to: Outcome }[];
    findingsResolved: Finding[];
    findingsAdded: Finding[];
    findingsChanged: { before: Finding; after: Finding }[];
  };
}

/** The change or failure does not make sense for this architecture. */
export class ScenarioError extends Error {}

/** Returns a changed copy. The baseline is never touched. */
export function applyChanges(
  graph: ArchitectureGraph,
  changes: Change[],
): ArchitectureGraph {
  const nodes = new Map(
    graph.nodes.map((n) => [n.id, { ...n, properties: { ...n.properties } }]),
  );
  const edges = new Map(graph.edges.map((e) => [e.id, e]));
  const node = (id: string) => {
    const found = nodes.get(id);
    if (!found) throw new ScenarioError('A change names a missing component');
    return found;
  };

  for (const change of changes) {
    if (change.op === 'REMOVE_EDGE') {
      if (!edges.delete(change.edgeId)) {
        throw new ScenarioError('A change names a missing relationship');
      }
      continue;
    }
    const target = node(change.nodeId);
    if (change.op === 'REMOVE_NODE') {
      nodes.delete(target.id);
      for (const e of edges.values()) {
        if (e.sourceNodeId === target.id || e.targetNodeId === target.id) {
          edges.delete(e.id);
        }
      }
    } else if (change.op === 'SET_REPLICAS') {
      target.properties.replicas = change.replicas;
    } else {
      target.properties.standby = true;
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

export function simulate(
  graph: ArchitectureGraph,
  changes: Change[],
  failure: Failure,
  policies: Policy[] = [],
): Simulation {
  if (!changes.length && failure.type === 'NONE') {
    throw new ScenarioError('Add a change or a failure to simulate');
  }
  const names = Object.fromEntries(graph.nodes.map((n) => [n.id, n.name]));
  const chosen =
    failure.type === 'NONE'
      ? []
      : failure.type === 'OUTAGE'
        ? failure.nodeIds
        : [failure.nodeId];
  if (failure.type === 'OUTAGE' && !chosen.length) {
    throw new ScenarioError('Choose what fails');
  }
  if (chosen.some((id) => !(id in names))) {
    throw new ScenarioError('The failure names a missing component');
  }
  if (failure.type === 'QUEUE_BACKLOG') {
    const type = graph.nodes.find((n) => n.id === failure.nodeId)!.type;
    if (type !== 'MESSAGE_QUEUE' && type !== 'EVENT_BUS') {
      throw new ScenarioError('A backlog needs a message queue or event bus');
    }
  }

  const changed = applyChanges(graph, changes);
  const baseline = run(graph, failure);
  const scenario = run(changed, failure);

  const before = new Map(baseline.affected.map((a) => [a.nodeId, a.outcome]));
  const after = new Map(scenario.affected.map((a) => [a.nodeId, a.outcome]));
  const findings = (g: ArchitectureGraph) =>
    new Map(
      [...analyze(g), ...evaluatePolicies(g, policies)].map((f) => [f.key, f]),
    );
  const oldFindings = findings(graph);
  const newFindings = findings(changed);
  const differs = (a: Finding, b: Finding) =>
    a.severity !== b.severity ||
    a.confidence.value !== b.confidence.value ||
    a.summary !== b.summary;

  return {
    label: 'SIMULATED',
    rulesetVersion: RULESET_VERSION,
    names,
    changes: changes.map((c) => describeChange(graph, c)),
    failure: describeFailure(names, failure),
    assumptions: assumptions(changes, failure),
    limitations: [
      'A model of declared relationships, not a measurement. No load, capacity, failure rate or runtime behaviour is considered.',
    ],
    baseline,
    scenario,
    comparison: {
      noLongerAffected: [...before.keys()].filter((id) => !after.has(id)),
      newlyAffected: [...after.keys()].filter((id) => !before.has(id)),
      changedOutcome: [...after]
        .filter(([id, to]) => before.has(id) && before.get(id) !== to)
        .map(([nodeId, to]) => ({ nodeId, from: before.get(nodeId)!, to })),
      findingsResolved: [...oldFindings.values()].filter(
        (f) => !newFindings.has(f.key),
      ),
      findingsAdded: [...newFindings.values()].filter(
        (f) => !oldFindings.has(f.key),
      ),
      findingsChanged: [...newFindings.values()]
        .filter((f) => oldFindings.has(f.key))
        .map((f) => ({ before: oldFindings.get(f.key)!, after: f }))
        .filter(({ before: a, after: b }) => differs(a, b)),
    },
  };
}

function run(graph: ArchitectureGraph, failure: Failure): SideResult {
  const index = indexDependencies(graph);
  const present = (id: string) => index.nodes.has(id);
  switch (failure.type) {
    case 'NONE':
      return { failedNodeIds: [], affected: [] };
    case 'OUTAGE':
      return outage(graph, index, failure.nodeIds.filter(present));
    case 'LATENCY':
      return present(failure.nodeId)
        ? latency(index, failure.nodeId, failure.addedMs)
        : { failedNodeIds: [], affected: [] };
    case 'QUEUE_BACKLOG':
      return present(failure.nodeId)
        ? backlog(graph, failure)
        : { failedNodeIds: [], affected: [] };
  }
}

function outage(
  graph: ArchitectureGraph,
  index: DependencyIndex,
  chosen: string[],
): SideResult {
  const failed = new Set(
    chosen.filter((id) => index.nodes.get(id)!.properties.standby !== true),
  );
  const affected = new Map<string, Affected>();
  const better = (a: Affected, b: Affected) =>
    a.outcome !== b.outcome
      ? a.outcome === 'UNAVAILABLE'
      : WEAKNESS[a.weakestStatus] < WEAKNESS[b.weakestStatus];

  // Repeat while a workload loses its last host and so fails itself.
  let pending = [...failed].sort();
  while (pending.length) {
    for (const origin of pending) {
      for (const impact of failureImpact(index, origin)) {
        const next: Affected = {
          nodeId: impact.nodeId,
          outcome: impact.effect,
          pathNodeIds: impact.pathNodeIds,
          pathEdgeIds: impact.pathEdgeIds,
          weakestStatus: impact.weakestStatus,
        };
        const known = affected.get(impact.nodeId);
        if (!known || better(next, known)) affected.set(impact.nodeId, next);
      }
    }
    const down = new Set([
      ...failed,
      ...[...affected.values()]
        .filter((a) => a.outcome === 'UNAVAILABLE')
        .map((a) => a.nodeId),
    ]);
    pending = [...index.multiHosted]
      .filter((id) => !failed.has(id))
      .filter((id) =>
        graph.edges
          .filter((e) => e.type === 'HOSTED_ON' && e.sourceNodeId === id)
          .every((e) => down.has(e.targetNodeId)),
      )
      .sort();
    for (const id of pending) failed.add(id);
  }
  return {
    failedNodeIds: [...failed].sort(),
    affected: [...affected.values()]
      .filter((a) => !failed.has(a.nodeId))
      .sort((a, b) => (a.nodeId < b.nodeId ? -1 : 1)),
  };
}

/** Latency travels back along synchronous paths only. */
function latency(
  index: DependencyIndex,
  nodeId: string,
  addedMs: number,
): SideResult {
  const affected = failureImpact(index, nodeId, { ignoreStandby: true })
    .filter((impact) => impact.effect === 'UNAVAILABLE')
    .map((impact): Affected => {
      const timeouts = impact.pathEdgeIds.map((id) =>
        Number(index.edges.get(id)!.properties.timeoutMs),
      );
      return {
        nodeId: impact.nodeId,
        outcome: timeouts.some((t) => t > 0 && addedMs > t)
          ? 'MAY_TIME_OUT'
          : timeouts.every((t) => t > 0)
            ? 'SLOWER'
            : 'TIMEOUT_UNKNOWN',
        pathNodeIds: impact.pathNodeIds,
        pathEdgeIds: impact.pathEdgeIds,
        weakestStatus: impact.weakestStatus,
      };
    });
  return { failedNodeIds: [nodeId], affected };
}

function backlog(
  graph: ArchitectureGraph,
  failure: Extract<Failure, { type: 'QUEUE_BACKLOG' }>,
): SideResult {
  const { nodeId, capacity } = failure;
  const growth = failure.arrivalPerSecond - failure.processingPerSecond;
  const messages = Math.max(0, growth) * failure.durationSeconds;
  const affected = new Map<string, Affected>();
  if (growth > 0) {
    for (const e of graph.edges) {
      const other =
        e.sourceNodeId === nodeId
          ? e.targetNodeId
          : e.targetNodeId === nodeId
            ? e.sourceNodeId
            : null;
      if (!other || e.type === 'HOSTED_ON') continue;
      affected.set(other, {
        nodeId: other,
        outcome: 'BACKLOG',
        pathNodeIds: [nodeId, other],
        pathEdgeIds: [e.id],
        weakestStatus: e.verificationStatus,
      });
    }
  }
  return {
    failedNodeIds: [nodeId],
    affected: [...affected.values()].sort((a, b) =>
      a.nodeId < b.nodeId ? -1 : 1,
    ),
    backlog: {
      messages: Math.round(messages),
      fullAfterSeconds:
        capacity && growth > 0 ? Math.round(capacity / growth) : undefined,
    },
  };
}

function describeChange(graph: ArchitectureGraph, change: Change): string {
  const name = (id: string) => graph.nodes.find((n) => n.id === id)!.name;
  switch (change.op) {
    case 'REMOVE_NODE':
      return `Remove ${name(change.nodeId)}`;
    case 'REMOVE_EDGE': {
      const e = graph.edges.find((edge) => edge.id === change.edgeId)!;
      return `Remove the link from ${name(e.sourceNodeId)} to ${name(e.targetNodeId)}`;
    }
    case 'SET_REPLICAS':
      return `Set ${name(change.nodeId)} to ${change.replicas} replica(s)`;
    case 'ADD_STANDBY':
      return `Add a standby for ${name(change.nodeId)}`;
  }
}

function describeFailure(names: Record<string, string>, failure: Failure) {
  switch (failure.type) {
    case 'NONE':
      return 'No failure: structure only';
    case 'OUTAGE':
      return `Outage of ${failure.nodeIds.map((id) => names[id]).join(', ')}`;
    case 'LATENCY':
      return `${failure.addedMs} ms extra latency at ${names[failure.nodeId]}`;
    case 'QUEUE_BACKLOG':
      return `${names[failure.nodeId]} receives ${failure.arrivalPerSecond}/s and processes ${failure.processingPerSecond}/s for ${failure.durationSeconds}s`;
  }
}

function assumptions(changes: Change[], failure: Failure): string[] {
  const list = ['Each dependency is required unless a standby is declared.'];
  if (changes.some((c) => c.op === 'ADD_STANDBY')) {
    list.push(
      'A standby takes over completely and immediately, shares no failure cause, and does not itself fail. None of this is verified.',
    );
  }
  if (changes.some((c) => c.op === 'SET_REPLICAS')) {
    list.push(
      'An outage means every replica is down. Replica count changes confidence in findings, not the outage itself.',
    );
  }
  if (failure.type === 'LATENCY') {
    list.push(
      'Timeouts come from the timeoutMs property of a link. Retries and parallel calls are not modelled.',
    );
  }
  if (failure.type === 'QUEUE_BACKLOG') {
    list.push('Arrival and processing rates are constant, as entered.');
  }
  return list;
}
