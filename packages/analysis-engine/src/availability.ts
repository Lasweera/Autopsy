import type { ArchitectureGraph } from '@autopsy/domain';
import { indexDependencies } from './graph.js';

export const MINUTES_PER_MONTH = 30 * 24 * 60;

export interface AvailabilityResult {
  nodeId: string;
  name: string;
  /** 0 to 1. */
  availability: number;
  downtimeMinutesPerMonth: number;
  /** Names of what it needs that declare no availability, so count as perfect. */
  undeclared: string[];
  /** An upper bound when something it needs declares nothing. */
  bound: 'ESTIMATE' | 'UPPER_BOUND';
  /** How many components, itself included, were multiplied together. */
  counted: number;
}

/**
 * Reads `availability` as a share from 0 to 1, or a percentage such as 99.9 or
 * "99.9%". Anything else is undeclared.
 */
export function declaredAvailability(value: unknown): number | undefined {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\s*\d+(\.\d+)?\s*%?\s*$/.test(value)
        ? Number.parseFloat(value)
        : Number.NaN;
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const share = n > 1 ? n / 100 : n;
  return share > 1 ? undefined : share;
}

/**
 * A simple model: a component is available when it, and everything it needs
 * through a synchronous path, is. Each declared availability is multiplied in
 * once, and replicas are assumed to fail independently. Nothing is measured.
 */
export function availability(graph: ArchitectureGraph): AvailabilityResult[] {
  const index = indexDependencies(graph);
  // What each component needs: the dependents index, turned around.
  const needs = new Map<string, Set<string>>();
  for (const [needed, dependents] of index.dependents) {
    for (const { nodeId, edge } of dependents) {
      if (edge.type === 'ASYNC_DEPENDENCY') continue;
      const set = needs.get(nodeId) ?? new Set();
      needs.set(nodeId, set.add(needed));
    }
  }
  const own = (id: string) => {
    const node = index.nodes.get(id)!;
    const a = declaredAvailability(node.properties.availability);
    if (a === undefined) return undefined;
    const replicas = Number(node.properties.replicas);
    return replicas > 1 ? 1 - Math.pow(1 - a, Math.floor(replicas)) : a;
  };

  const results: AvailabilityResult[] = [];
  for (const id of [...index.nodes.keys()].sort()) {
    const closure = new Set([id]);
    const stack = [id];
    while (stack.length) {
      for (const next of needs.get(stack.pop()!) ?? []) {
        if (!closure.has(next)) {
          closure.add(next);
          stack.push(next);
        }
      }
    }
    let value = 1;
    const undeclared: string[] = [];
    let declared = 0;
    for (const member of closure) {
      const a = own(member);
      if (a === undefined) undeclared.push(index.nodes.get(member)!.name);
      else {
        value *= a;
        declared += 1;
      }
    }
    if (!declared) continue;
    results.push({
      nodeId: id,
      name: index.nodes.get(id)!.name,
      availability: Math.round(value * 1e8) / 1e8,
      downtimeMinutesPerMonth:
        Math.round((1 - value) * MINUTES_PER_MONTH * 10) / 10,
      undeclared: undeclared.sort(),
      bound: undeclared.length ? 'UPPER_BOUND' : 'ESTIMATE',
      counted: closure.size,
    });
  }
  return results.sort(
    (a, b) => a.availability - b.availability || (a.name < b.name ? -1 : 1),
  );
}
