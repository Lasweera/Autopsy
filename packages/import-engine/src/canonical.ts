import {
  CRITICALITIES,
  EDGE_DIRECTIONS,
  EDGE_TYPES,
  MANUAL_STATUSES,
  NODE_TYPES,
  SCHEMA_VERSION,
  validateGraph,
  type ArchitectureNode,
  type Properties,
} from '@autopsy/domain';
import { graphBuilder } from './build.js';
import {
  diagnosticsList,
  ImportError,
  MAX_BYTES,
  type ImportOptions,
  type ImportResult,
} from './common.js';

export const CANONICAL_PARSER_VERSION = 'canonical-1.0.0';

type Json = Record<string, unknown>;

const NODE_KEYS = [
  'id',
  'externalId',
  'name',
  'type',
  'description',
  'criticality',
  'environment',
  'properties',
  'tags',
  'provenance',
];
const EDGE_KEYS = [
  'id',
  'sourceNodeId',
  'targetNodeId',
  'type',
  'direction',
  'properties',
  'verificationStatus',
  'confidence',
  'provenance',
];

const bad = (at: string, what: string): never => {
  // `at` and `what` are ours: the message never quotes the file.
  throw new ImportError('INVALID_MODEL', `${at}: ${what}`);
};

function object(value: unknown, at: string, keys: string[]): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return bad(at, 'must be an object');
  }
  if (Object.keys(value).some((k) => !keys.includes(k))) {
    bad(at, `has a field other than ${keys.join(', ')}`);
  }
  return value as Json;
}

const array = (value: unknown, at: string): unknown[] =>
  Array.isArray(value) ? value : bad(at, 'must be a list');

function string(value: unknown, at: string, max = 200): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    return bad(at, `must be text of 1 to ${max} characters`);
  }
  if (value.includes('\0')) bad(at, 'must not contain a NUL character');
  return value.trim();
}

const optional = (value: unknown, at: string, max?: number) =>
  value === undefined || value === null || value === ''
    ? undefined
    : string(value, at, max);

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  at: string,
): T {
  return allowed.includes(value as T)
    ? (value as T)
    : bad(at, `must be one of ${allowed.join(', ')}`);
}

function properties(value: unknown, at: string): Properties {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    return bad(at, 'must be an object');
  }
  const entries = Object.entries(value);
  if (entries.length > 50) bad(at, 'has more than 50 properties');
  for (const [key, item] of entries) {
    string(key, at, 100);
    const fine =
      item === null ||
      typeof item === 'boolean' ||
      (typeof item === 'number' && Number.isFinite(item)) ||
      (typeof item === 'string' && item.length <= 2000 && !item.includes('\0'));
    if (!fine) bad(at, 'holds a value that is not short text or a number');
  }
  return Object.fromEntries(entries) as Properties;
}

/**
 * The platform's own model as JSON. Claims the file cannot prove are lowered:
 * provenance is replaced, and verified or observed links become unverified.
 */
export function parseCanonical(
  source: string,
  options: ImportOptions,
): ImportResult {
  if (Buffer.byteLength(source) > MAX_BYTES) {
    throw new ImportError('FILE_TOO_LARGE', 'The file is over 256 KiB');
  }
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch {
    throw new ImportError('INVALID_JSON', 'Not valid JSON');
  }
  const root = object(json, 'The file', ['schemaVersion', 'nodes', 'edges']);
  if (root.schemaVersion !== SCHEMA_VERSION) {
    bad('schemaVersion', `must be ${SCHEMA_VERSION}`);
  }

  const { diagnostics, note } = diagnosticsList();
  const build = graphBuilder(options, CANONICAL_PARSER_VERSION);
  const ids = new Map<string, string>();

  array(root.nodes, 'nodes').forEach((value, i) => {
    const at = `nodes[${i}]`;
    const node = object(value, at, NODE_KEYS);
    const key = string(node.id, `${at}.id`);
    if (ids.has(key)) bad(`${at}.id`, 'is used twice');
    const fields: Omit<ArchitectureNode, 'id' | 'provenance'> = {
      externalId: optional(node.externalId, `${at}.externalId`) ?? key,
      name: string(node.name, `${at}.name`),
      type: oneOf(node.type, NODE_TYPES, `${at}.type`),
      description: optional(node.description, `${at}.description`, 2000),
      criticality: oneOf(
        node.criticality ?? 'MEDIUM',
        CRITICALITIES,
        `${at}.criticality`,
      ),
      environment: optional(node.environment, `${at}.environment`),
      properties: properties(node.properties, `${at}.properties`),
      tags: array(node.tags ?? [], `${at}.tags`)
        .slice(0, 30)
        .map((tag) => string(tag, `${at}.tags`, 50)),
    };
    ids.set(key, build.node(`node\n${key}`, fields, at).id);
  });

  array(root.edges, 'edges').forEach((value, i) => {
    const at = `edges[${i}]`;
    const edge = object(value, at, EDGE_KEYS);
    const end = (name: 'sourceNodeId' | 'targetNodeId') =>
      ids.get(string(edge[name], `${at}.${name}`)) ??
      bad(`${at}.${name}`, 'names no node in the file');
    const sourceNodeId = end('sourceNodeId');
    const targetNodeId = end('targetNodeId');
    const type = oneOf(edge.type, EDGE_TYPES, `${at}.type`);
    let status = edge.verificationStatus ?? 'DECLARED';
    if (status === 'VERIFIED' || status === 'OBSERVED') {
      note(
        'AMBIGUOUS',
        'STATUS_LOWERED',
        at,
        'Verified and observed need evidence recorded here, so this is unverified',
      );
      status = 'UNVERIFIED';
    }
    let confidence: { value: number; reason: string } | undefined;
    if (edge.confidence !== undefined && edge.confidence !== null) {
      const given = object(edge.confidence, `${at}.confidence`, [
        'value',
        'reason',
      ]);
      const number = given.value;
      if (typeof number !== 'number' || !(number >= 0 && number <= 1)) {
        bad(`${at}.confidence.value`, 'must be a number from 0 to 1');
      }
      confidence = {
        value: number as number,
        reason: string(given.reason, `${at}.confidence.reason`, 500),
      };
    }
    build.link(
      `${i}`,
      {
        sourceNodeId,
        targetNodeId,
        type,
        direction: oneOf(
          edge.direction ?? 'DIRECTED',
          EDGE_DIRECTIONS,
          `${at}.direction`,
        ),
        properties: properties(edge.properties, `${at}.properties`),
        verificationStatus: oneOf(
          status,
          MANUAL_STATUSES,
          `${at}.verificationStatus`,
        ),
        ...(confidence ? { confidence } : {}),
      },
      at,
    );
  });

  const graph = build.graph();
  if (!graph.nodes.length) bad('nodes', 'is empty');
  const error = validateGraph(graph).find((d) => d.severity === 'ERROR');
  if (error) throw new ImportError('INVALID_MODEL', error.message);
  return { graph, diagnostics };
}
