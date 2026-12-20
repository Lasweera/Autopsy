import type { ArchitectureGraph } from '@autopsy/domain';
import { analyze } from './analyze.js';

export interface ReplayInput {
  /** YYYY-MM-DD */
  today: string;
  /** The latest published version when the decision was recorded. */
  baseline?: { number: number; graph: ArchitectureGraph };
  current?: { number: number; graph: ArchitectureGraph };
  /** Evidence the decision cites. */
  cited: { summary: string; retired: boolean }[];
  /** Evidence against the same elements, recorded since. */
  contradicting: { summary: string }[];
  assumptions: { statement: string; status: string; reviewDate: string }[];
}

export interface ReplayObservations {
  baselineVersion: number | null;
  currentVersion: number | null;
  /** Reasons to look again. None is not proof that the decision holds. */
  concerns: string[];
  /** How the architecture differs, for the reviewer to weigh. */
  changes: string[];
}

const sorted = (values: Iterable<string>) => [...values].sort();
const stable = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort())
      : v,
  );

function architectureChanges(
  before: ArchitectureGraph,
  after: ArchitectureGraph,
) {
  const changes: string[] = [];
  const concerns: string[] = [];
  const named = (graph: ArchitectureGraph) =>
    new Map(graph.nodes.map((n) => [n.id, n]));
  const [old, now] = [named(before), named(after)];
  for (const id of sorted(old.keys())) {
    const node = old.get(id)!;
    const next = now.get(id);
    if (!next) concerns.push(`Component removed: ${node.name}`);
    else if (
      stable([node.name, node.type, node.criticality, node.properties]) !==
      stable([next.name, next.type, next.criticality, next.properties])
    ) {
      changes.push(`Component changed: ${next.name}`);
    }
  }
  for (const id of sorted(now.keys())) {
    if (!old.has(id)) changes.push(`Component added: ${now.get(id)!.name}`);
  }
  const links = (graph: ArchitectureGraph) => {
    const nodes = named(graph);
    return new Set(
      graph.edges.map(
        (e) =>
          `${nodes.get(e.sourceNodeId)!.name} to ${nodes.get(e.targetNodeId)!.name} (${e.type})`,
      ),
    );
  };
  const [oldLinks, newLinks] = [links(before), links(after)];
  for (const link of sorted(oldLinks)) {
    if (!newLinks.has(link)) changes.push(`Link removed: ${link}`);
  }
  for (const link of sorted(newLinks)) {
    if (!oldLinks.has(link)) changes.push(`Link added: ${link}`);
  }
  const [oldFindings, newFindings] = [analyze(before), analyze(after)];
  const keys = new Set(oldFindings.map((f) => f.key));
  for (const f of newFindings) {
    if (!keys.has(f.key)) concerns.push(`New finding: ${f.title}`);
  }
  const kept = new Set(newFindings.map((f) => f.key));
  for (const f of oldFindings) {
    if (!kept.has(f.key)) changes.push(`No longer found: ${f.title}`);
  }
  return { changes, concerns };
}

/** Deterministic: what has moved since a decision was made. */
export function replayDecision(input: ReplayInput): ReplayObservations {
  const { baseline, current } = input;
  const concerns: string[] = [];
  for (const e of input.cited) {
    if (e.retired) concerns.push(`Cited evidence retired: ${e.summary}`);
  }
  for (const e of input.contradicting) {
    concerns.push(`New evidence against: ${e.summary}`);
  }
  for (const a of input.assumptions) {
    if (a.status === 'REJECTED') {
      concerns.push(`Assumption rejected: ${a.statement}`);
    } else if (a.status === 'OPEN' && a.reviewDate < input.today) {
      concerns.push(`Assumption overdue for review: ${a.statement}`);
    }
  }
  const architecture =
    baseline && current
      ? architectureChanges(baseline.graph, current.graph)
      : { changes: [], concerns: [] };
  return {
    baselineVersion: baseline?.number ?? null,
    currentVersion: current?.number ?? null,
    concerns: [...concerns, ...architecture.concerns],
    changes: architecture.changes,
  };
}
