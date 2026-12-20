import type {
  ArchitectureEdge,
  ArchitectureNode,
  Provenance,
} from '@autopsy/domain';
import {
  clip,
  ImportError,
  MAX_EDGES,
  stableId,
  type ImportOptions,
} from './common.js';

const MAX_NODES = 500;

/** Collects nodes and links with stable identifiers, provenance and limits. */
export function graphBuilder(options: ImportOptions, parserVersion: string) {
  const nodes = new Map<string, ArchitectureNode>();
  const edges = new Map<string, ArchitectureEdge>();
  const id = (key: string) => stableId(`${options.namespace}\n${key}`);
  const provenance = (sourceLocator: string, notes?: string): Provenance => ({
    sourceType: 'IMPORT',
    sourceReference: options.fileName,
    sourceLocator: clip(sourceLocator),
    parserVersion,
    extractedAt: options.extractedAt,
    ...(notes ? { notes } : {}),
  });

  return {
    node(
      key: string,
      fields: Omit<ArchitectureNode, 'id' | 'provenance'>,
      locator: string,
      notes?: string,
    ) {
      const node = {
        ...fields,
        id: id(key),
        provenance: provenance(locator, notes),
      };
      if (!nodes.has(node.id) && nodes.size >= MAX_NODES) {
        throw new ImportError(
          'TOO_MANY_COMPONENTS',
          `At most ${MAX_NODES} components can be imported`,
        );
      }
      nodes.set(node.id, node);
      return node;
    },
    link(
      key: string,
      fields: Omit<ArchitectureEdge, 'id' | 'provenance'>,
      locator: string,
    ) {
      const edgeId = id(`edge\n${key}`);
      if (edges.has(edgeId)) return;
      if (edges.size >= MAX_EDGES) {
        throw new ImportError(
          'TOO_MANY_RELATIONSHIPS',
          `At most ${MAX_EDGES} relationships can be imported`,
        );
      }
      edges.set(edgeId, {
        ...fields,
        id: edgeId,
        provenance: provenance(locator),
      });
    },
    graph: () => ({ nodes: [...nodes.values()], edges: [...edges.values()] }),
  };
}
