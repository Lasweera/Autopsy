import {
  type ArchitectureEdge,
  type ArchitectureGraph,
  type ArchitectureNode,
} from '@autopsy/domain';

export interface DriftChange {
  field: string;
  before: unknown;
  after: unknown;
}

export interface DriftItem {
  /** A readable name: a component, or "from -> to (type)". */
  label: string;
  kind: 'COMPONENT' | 'RELATIONSHIP';
  changes?: DriftChange[];
}

export interface Drift {
  added: DriftItem[];
  removed: DriftItem[];
  changed: DriftItem[];
  /** Components that share a type and name with another, so cannot be matched. */
  ambiguous: string[];
  inSync: boolean;
}

/** The same text whatever the order of keys. */
const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  );

const nodeKey = (n: ArchitectureNode) => `${n.type}|${n.name.toLowerCase()}`;

/**
 * What a newer reading of a system (usually a fresh import) says that the
 * baseline does not. Components match by type and name, relationships by their
 * ends and type, because a re-import creates new IDs. Only what a tool can
 * observe is compared (existence, environment, properties, direction): what a
 * person curated, such as criticality, descriptions and verification, is not
 * drift.
 */
export function detectDrift(
  baseline: ArchitectureGraph,
  current: ArchitectureGraph,
): Drift {
  const ambiguous = new Set<string>();
  const index = (graph: ArchitectureGraph) => {
    const byKey = new Map<string, ArchitectureNode>();
    const byId = new Map<string, string>();
    for (const node of graph.nodes) {
      const key = nodeKey(node);
      if (byKey.has(key)) ambiguous.add(node.name);
      else byKey.set(key, node);
      byId.set(node.id, key);
    }
    return { byKey, byId };
  };
  const before = index(baseline);
  const after = index(current);
  const name = (key: string, side = after) =>
    side.byKey.get(key)?.name ?? before.byKey.get(key)?.name ?? key;

  const added: DriftItem[] = [];
  const removed: DriftItem[] = [];
  const changed: DriftItem[] = [];

  const differences = (
    a: Record<string, unknown>,
    b: Record<string, unknown>,
    fields: string[],
  ) => {
    const out: DriftChange[] = [];
    for (const field of fields) {
      if (stable(a[field] ?? null) !== stable(b[field] ?? null)) {
        out.push({ field, before: a[field] ?? null, after: b[field] ?? null });
      }
    }
    return out;
  };

  for (const [key, node] of after.byKey) {
    const old = before.byKey.get(key);
    if (!old) {
      added.push({ label: node.name, kind: 'COMPONENT' });
      continue;
    }
    const changes = differences({ ...old }, { ...node }, [
      'environment',
      'properties',
    ]);
    if (changes.length) {
      changed.push({ label: node.name, kind: 'COMPONENT', changes });
    }
  }
  for (const [key, node] of before.byKey) {
    if (!after.byKey.has(key)) {
      removed.push({ label: node.name, kind: 'COMPONENT' });
    }
  }

  const edges = (graph: ArchitectureGraph, side: typeof before) => {
    const out = new Map<string, ArchitectureEdge>();
    for (const edge of graph.edges) {
      const from = side.byId.get(edge.sourceNodeId);
      const to = side.byId.get(edge.targetNodeId);
      if (from && to) out.set(`${from}>${to}|${edge.type}`, edge);
    }
    return out;
  };
  const label = (key: string) => {
    const bar = key.lastIndexOf('|');
    const [from, to] = key.slice(0, bar).split('>');
    const kind = key
      .slice(bar + 1)
      .toLowerCase()
      .replaceAll('_', ' ');
    return `${name(from!)} -> ${name(to!)} (${kind})`;
  };
  const oldEdges = edges(baseline, before);
  const newEdges = edges(current, after);
  for (const [key, edge] of newEdges) {
    const old = oldEdges.get(key);
    if (!old) {
      added.push({ label: label(key), kind: 'RELATIONSHIP' });
      continue;
    }
    const changes = differences({ ...old }, { ...edge }, [
      'direction',
      'properties',
    ]);
    if (changes.length) {
      changed.push({ label: label(key), kind: 'RELATIONSHIP', changes });
    }
  }
  for (const key of oldEdges.keys()) {
    if (!newEdges.has(key)) {
      removed.push({ label: label(key), kind: 'RELATIONSHIP' });
    }
  }

  return {
    added,
    removed,
    changed,
    ambiguous: [...ambiguous].sort(),
    inSync: !added.length && !removed.length && !changed.length,
  };
}
