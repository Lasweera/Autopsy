import { createHash } from 'node:crypto';
import { SCHEMA_VERSION, type ArchitectureGraph } from './model.js';

/** Sorted keys and sorted elements, so equal graphs give equal bytes. */
export function canonicalJson(graph: ArchitectureGraph): string {
  const byId = <T extends { id: string }>(items: T[]) =>
    [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return JSON.stringify(
    {
      schemaVersion: SCHEMA_VERSION,
      nodes: byId(graph.nodes).map((n) => ({ ...n, tags: [...n.tags].sort() })),
      edges: byId(graph.edges),
    },
    (_key, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
          )
        : value,
  );
}

export function contentHash(graph: ArchitectureGraph): string {
  return createHash('sha256').update(canonicalJson(graph)).digest('hex');
}
