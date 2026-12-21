import type { ArchitectureGraph } from '@autopsy/domain';

/** The regions components declare, with the IDs in each, sorted by name. */
export function regionsOf(graph: ArchitectureGraph): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const node of graph.nodes) {
    const region = node.properties.region;
    if (typeof region === 'string' && region.trim()) {
      (out[region.trim()] ??= []).push(node.id);
    }
  }
  return Object.fromEntries(
    Object.entries(out)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, ids]) => [name, ids.sort()]),
  );
}
