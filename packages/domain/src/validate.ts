import type { ArchitectureGraph, EdgeType } from './model.js';

export type Severity = 'ERROR' | 'WARNING';

export interface Diagnostic {
  code: string;
  severity: Severity;
  message: string;
  nodeIds: string[];
  edgeIds: string[];
}

/** Errors block publication. Warnings are shown and never "fixed" silently. */
export function validateGraph(graph: ArchitectureGraph): Diagnostic[] {
  const found: Diagnostic[] = [];
  const report = (
    severity: Severity,
    code: string,
    message: string,
    nodeIds: string[] = [],
    edgeIds: string[] = [],
  ) => found.push({ severity, code, message, nodeIds, edgeIds });

  const nodes = new Map<string, ArchitectureGraph['nodes'][number]>();
  const names = new Map<string, string>();
  for (const node of graph.nodes) {
    if (nodes.has(node.id)) {
      report('ERROR', 'DUPLICATE_NODE_ID', 'Node ID is used twice', [node.id]);
    }
    nodes.set(node.id, node);
    const name = node.name.trim().toLowerCase();
    if (!name) {
      report('ERROR', 'EMPTY_NAME', 'Node has no name', [node.id]);
      continue;
    }
    const other = names.get(name);
    if (other) {
      report(
        'WARNING',
        'DUPLICATE_NAME',
        `Two nodes are named "${node.name}"`,
        [other, node.id],
      );
    }
    names.set(name, node.id);
  }

  const edgeIds = new Set<string>();
  const relations = new Set<string>();
  const connected = new Set<string>();
  for (const edge of graph.edges) {
    const { id, sourceNodeId: source, targetNodeId: target, type } = edge;
    if (edgeIds.has(id)) {
      report('ERROR', 'DUPLICATE_EDGE_ID', 'Edge ID is used twice', [], [id]);
    }
    edgeIds.add(id);

    const { confidence } = edge;
    if (confidence) {
      if (!(confidence.value >= 0 && confidence.value <= 1)) {
        report(
          'ERROR',
          'CONFIDENCE_RANGE',
          'Confidence must be 0 to 1',
          [],
          [id],
        );
      }
      if (!confidence.reason.trim()) {
        report(
          'ERROR',
          'CONFIDENCE_WITHOUT_REASON',
          'Confidence needs a reason',
          [],
          [id],
        );
      }
    }

    if (!nodes.has(source) || !nodes.has(target)) {
      report(
        'ERROR',
        'DANGLING_EDGE',
        'Edge points at a missing node',
        [],
        [id],
      );
      continue;
    }
    if (source === target) {
      report(
        'ERROR',
        'SELF_LOOP',
        'A node cannot link to itself',
        [source],
        [id],
      );
      continue;
    }
    connected.add(source).add(target);

    const key = `${source}|${target}|${type}`;
    if (relations.has(key)) {
      report(
        'WARNING',
        'DUPLICATE_RELATION',
        'The same relationship is declared twice',
        [source, target],
        [id],
      );
    }
    relations.add(key);

    if (type === 'HOSTED_ON' && !HOSTS.has(nodes.get(target)!.type)) {
      report(
        'WARNING',
        'UNUSUAL_HOST',
        'HOSTED_ON usually targets a container, cluster or server',
        [target],
        [id],
      );
    }
  }

  for (const node of nodes.values()) {
    if (nodes.size > 1 && !connected.has(node.id)) {
      report('WARNING', 'ISOLATED_NODE', 'Node has no relationships', [
        node.id,
      ]);
    }
  }

  for (const cycle of findDependencyCycles(graph)) {
    report(
      'WARNING',
      'DEPENDENCY_CYCLE',
      'Components depend on each other',
      cycle,
    );
  }
  return found;
}

const HOSTS = new Set(['CONTAINER', 'CLUSTER', 'SERVER', 'OTHER']);

/** Relationships where the source needs the target in order to work. */
export const DEPENDENCY_EDGE_TYPES: ReadonlySet<EdgeType> = new Set<EdgeType>([
  'SYNC_DEPENDENCY',
  'ASYNC_DEPENDENCY',
  'DATA_ACCESS',
  'HOSTED_ON',
  'AUTHENTICATES_WITH',
  'AUTHORIZED_BY',
]);

/**
 * Strongly connected components with two or more nodes (Tarjan, iterative so a
 * long chain cannot overflow the call stack).
 */
export function findDependencyCycles(graph: ArchitectureGraph): string[][] {
  const next = new Map<string, string[]>(graph.nodes.map((n) => [n.id, []]));
  for (const e of graph.edges) {
    if (DEPENDENCY_EDGE_TYPES.has(e.type) && next.has(e.targetNodeId)) {
      next.get(e.sourceNodeId)?.push(e.targetNodeId);
    }
  }

  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const cycles: string[][] = [];
  const work: { id: string; i: number }[] = [];

  const visit = (id: string) => {
    index.set(id, index.size);
    low.set(id, index.get(id)!);
    stack.push(id);
    onStack.add(id);
    work.push({ id, i: 0 });
  };

  for (const root of [...next.keys()].sort()) {
    if (index.has(root)) continue;
    visit(root);
    while (work.length) {
      const frame = work[work.length - 1];
      const child = next.get(frame.id)![frame.i++];
      if (child !== undefined) {
        if (!index.has(child)) visit(child);
        else if (onStack.has(child)) {
          low.set(frame.id, Math.min(low.get(frame.id)!, index.get(child)!));
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) {
        low.set(parent.id, Math.min(low.get(parent.id)!, low.get(frame.id)!));
      }
      if (low.get(frame.id) === index.get(frame.id)) {
        const component = stack.splice(stack.indexOf(frame.id));
        for (const id of component) onStack.delete(id);
        if (component.length > 1) cycles.push(component.sort());
      }
    }
  }
  return cycles;
}
