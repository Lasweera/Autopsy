import { createHash } from 'node:crypto';
import type {
  ArchitectureEdge,
  ArchitectureGraph,
  ArchitectureNode,
  EdgeType,
  NodeType,
  Properties,
  Provenance,
} from '@autopsy/domain';
import { LineCounter, parseDocument } from 'yaml';

/** Raise this whenever the same file can map to a different graph. */
export const PARSER_VERSION = 'compose-1.0.0';

export const MAX_BYTES = 256 * 1024;
const MAX_SERVICES = 500;
const MAX_EDGES = 2000;
const MAX_DIAGNOSTICS = 500;

export interface ImportDiagnostic {
  /** SKIPPED: not modelled. AMBIGUOUS: check it. INVALID: left out as wrong. */
  kind: 'SKIPPED' | 'AMBIGUOUS' | 'INVALID';
  code: string;
  message: string;
  /** Where in the file, for example `services.api.depends_on`. */
  locator: string;
}

export interface ImportResult {
  graph: ArchitectureGraph;
  diagnostics: ImportDiagnostic[];
}

export interface ImportOptions {
  /** Keeps IDs equal when the same project imports the same names again. */
  namespace: string;
  fileName: string;
  extractedAt: string;
}

/** The whole file was rejected. The message never quotes its content. */
export class ImportError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type Yaml = Map<unknown, unknown>;
const isMap = (value: unknown): value is Yaml => value instanceof Map;

const HANDLED = new Set([
  'image',
  'build',
  'ports',
  'networks',
  'volumes',
  'depends_on',
  'links',
  'environment',
  'deploy',
]);

/** Guesses from the image name. Each guess is reported for review. */
const IMAGE_TYPES: [RegExp, NodeType][] = [
  [/^(postgres|postgis|mysql|mariadb|mongo|mssql|cassandra)/, 'DATABASE'],
  [/^(redis|valkey|memcached)/, 'CACHE'],
  [/^(rabbitmq|activemq|nats)/, 'MESSAGE_QUEUE'],
  [/^(kafka|cp-kafka|redpanda|pulsar)/, 'EVENT_BUS'],
  [/^(nginx|traefik|haproxy|envoy|kong|caddy)/, 'GATEWAY'],
  [/^(keycloak|dex|authentik)/, 'IDENTITY_PROVIDER'],
  [/^vault/, 'SECRET_STORE'],
];

/**
 * Reads a Compose file as data. Nothing is executed, interpolated or fetched,
 * and environment values are never read into the result.
 */
export function parseCompose(
  source: string,
  options: ImportOptions,
): ImportResult {
  const root = load(source);
  const services = root.get('services');
  if (!isMap(services) || !services.size) {
    throw new ImportError('NO_SERVICES', 'The file declares no services');
  }
  if (services.size > MAX_SERVICES) {
    throw new ImportError(
      'TOO_MANY_SERVICES',
      `At most ${MAX_SERVICES} services can be imported`,
    );
  }

  const diagnostics: ImportDiagnostic[] = [];
  const note = (
    kind: ImportDiagnostic['kind'],
    code: string,
    locator: string,
    message: string,
  ) => {
    if (diagnostics.length < MAX_DIAGNOSTICS) {
      diagnostics.push({ kind, code, locator: clip(locator), message });
    }
  };

  for (const key of root.keys()) {
    const name = String(key);
    if (name === 'services' || name === 'version' || name === 'name') continue;
    if (name === 'volumes' || name === 'networks' || name.startsWith('x-')) {
      continue;
    }
    note(
      'SKIPPED',
      'UNSUPPORTED_SECTION',
      name,
      'This top-level section is not imported',
    );
  }

  const nodes = new Map<string, ArchitectureNode>();
  const edges = new Map<string, ArchitectureEdge>();
  const id = (kind: string, name: string) =>
    stableId(`${options.namespace}\n${kind}\n${name}`);
  const provenance = (sourceLocator: string, notes?: string): Provenance => ({
    sourceType: 'IMPORT',
    sourceReference: options.fileName,
    sourceLocator: clip(sourceLocator),
    parserVersion: PARSER_VERSION,
    extractedAt: options.extractedAt,
    ...(notes ? { notes } : {}),
  });
  const link = (
    from: string,
    to: string,
    type: EdgeType,
    extra: Pick<ArchitectureEdge, 'verificationStatus' | 'properties'> &
      Partial<ArchitectureEdge>,
    locator: string,
  ) => {
    const edgeId = id('edge', `${from}\n${to}\n${type}`);
    if (edges.has(edgeId)) return;
    if (edges.size >= MAX_EDGES) {
      throw new ImportError(
        'TOO_MANY_RELATIONSHIPS',
        `At most ${MAX_EDGES} relationships can be imported`,
      );
    }
    edges.set(edgeId, {
      id: edgeId,
      sourceNodeId: from,
      targetNodeId: to,
      type,
      direction: 'DIRECTED',
      provenance: provenance(locator),
      ...extra,
    });
  };

  const names = new Set([...services.keys()].map(String));
  for (const [key, raw] of services) {
    const name = String(key);
    const at = `services.${name}`;
    if (!name.trim() || name.length > 200 || (raw !== null && !isMap(raw))) {
      note('INVALID', 'BAD_SERVICE', at, 'Not a usable service definition');
      names.delete(name);
      continue;
    }
    const service: Yaml = isMap(raw) ? raw : new Map();
    const properties: Properties = {};

    const image = text(service.get('image'));
    if (image) properties.image = clip(redact(image));
    if (service.has('build')) properties.builtFromSource = true;

    const repository = image?.split('@')[0].split('/').pop()?.toLowerCase();
    const guess = IMAGE_TYPES.find(([re]) => re.test(repository ?? ''))?.[1];
    note(
      'AMBIGUOUS',
      guess ? 'TYPE_GUESSED' : 'TYPE_UNKNOWN',
      at,
      guess
        ? `Type ${guess} was guessed from the image name`
        : 'No type could be told from the file, so CONTAINER was used',
    );

    const ports = list(service.get('ports')).map(port).filter(Boolean);
    if (ports.length) properties.publishedPorts = clip(ports.join(', '));

    const networks = keysOrItems(service.get('networks'));
    if (networks.length) properties.networks = clip(networks.join(', '));

    const variables = environmentKeys(service.get('environment'));
    if (variables.length) {
      properties.environmentKeys = clip(variables.join(', '));
    }

    const deploy = service.get('deploy');
    const replicas = isMap(deploy) ? deploy.get('replicas') : undefined;
    if (typeof replicas === 'number' && Number.isInteger(replicas)) {
      properties.replicas = replicas;
    }

    const skipped = [...service.keys()]
      .map(String)
      .filter((k) => !HANDLED.has(k) && !k.startsWith('x-'));
    if (skipped.length) {
      note(
        'SKIPPED',
        'UNSUPPORTED_FIELDS',
        at,
        clip(`Not imported: ${skipped.join(', ')}`),
      );
    }

    nodes.set(name, {
      id: id('service', name),
      externalId: clip(`service:${name}`, 200),
      name,
      type: guess ?? 'CONTAINER',
      criticality: 'MEDIUM',
      properties,
      tags: ['compose'],
      provenance: provenance(at, 'Criticality is a default, not from the file'),
    });
  }

  const volumes = root.get('volumes');
  const declared = new Set(
    isMap(volumes) ? [...volumes.keys()].map(String) : [],
  );

  for (const [name, node] of nodes) {
    const service = (services.get(name) ?? new Map()) as Yaml;
    const at = `services.${name}`;

    const dependencies = new Map<
      string,
      { field: string; condition?: string }
    >();
    const depends = service.get('depends_on');
    for (const target of keysOrItems(depends)) {
      const entry = isMap(depends) ? depends.get(target) : undefined;
      const condition = isMap(entry) ? text(entry.get('condition')) : undefined;
      dependencies.set(target, { field: 'depends_on', condition });
    }
    for (const item of keysOrItems(service.get('links'))) {
      const target = item.split(':')[0];
      if (!dependencies.has(target)) {
        dependencies.set(target, { field: 'links' });
      }
    }
    for (const [target, { field, condition }] of dependencies) {
      const locator = `${at}.${field}`;
      const other = nodes.get(target);
      if (!other || target === name) {
        note(
          'INVALID',
          other ? 'SELF_DEPENDENCY' : 'UNKNOWN_DEPENDENCY',
          locator,
          other
            ? 'A service cannot depend on itself'
            : 'Names a service that the file does not define',
        );
        continue;
      }
      // Startup order is not proof of runtime traffic (blueprint 9.4).
      link(
        node.id,
        other.id,
        'SYNC_DEPENDENCY',
        {
          verificationStatus: 'INFERRED',
          confidence: {
            value: 0.5,
            reason: `${field} declares startup order or a link, not runtime calls`,
          },
          properties: {
            composeField: field,
            ...(condition ? { condition: clip(redact(condition)) } : {}),
          },
        },
        locator,
      );
    }

    let hostMounts = 0;
    for (const mount of list(service.get('volumes'))) {
      const volume = isMap(mount)
        ? text(mount.get('source'))
        : text(mount)?.includes(':')
          ? text(mount)!.split(':')[0]
          : undefined;
      if (!volume) continue;
      if (!declared.has(volume)) {
        hostMounts++;
        continue;
      }
      const volumeId = id('volume', volume);
      if (!nodes.has(`volume:${volume}`)) {
        nodes.set(`volume:${volume}`, {
          id: volumeId,
          externalId: clip(`volume:${volume}`, 200),
          name: clip(`volume ${volume}`, 200),
          type: 'OTHER',
          criticality: 'MEDIUM',
          properties: {},
          tags: ['compose', 'volume'],
          provenance: provenance(`volumes.${volume}`),
        });
      }
      link(
        node.id,
        volumeId,
        'DATA_ACCESS',
        { verificationStatus: 'DECLARED', properties: {} },
        `${at}.volumes`,
      );
    }
    if (hostMounts) {
      note(
        'SKIPPED',
        'HOST_MOUNT',
        `${at}.volumes`,
        `${hostMounts} host or undeclared mount(s) are not modelled`,
      );
    }
  }

  if (nodes.size > 1) {
    note(
      'AMBIGUOUS',
      'NETWORKS_NOT_LINKED',
      'services',
      'Shared networks do not show who calls whom, so no links were made from them',
    );
  }

  return {
    graph: { nodes: [...nodes.values()], edges: [...edges.values()] },
    diagnostics,
  };
}

function load(source: string): Yaml {
  if (Buffer.byteLength(source) > MAX_BYTES) {
    throw new ImportError('FILE_TOO_LARGE', 'The file is over 256 KiB');
  }
  const lineCounter = new LineCounter();
  let value: unknown;
  try {
    const document = parseDocument(source, { merge: true, lineCounter });
    const [error] = document.errors;
    if (error) {
      // The library's message quotes the source, which may hold secrets.
      const { line, col } = lineCounter.linePos(error.pos[0]);
      throw new ImportError(
        'INVALID_YAML',
        `Not valid YAML (${error.code}) at line ${line}, column ${col}`,
      );
    }
    value = document.toJS({ mapAsMap: true, maxAliasCount: 50 });
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError(
      'INVALID_YAML',
      'The YAML is too deeply nested or expands too many aliases',
    );
  }
  if (!isMap(value)) {
    throw new ImportError('NOT_COMPOSE', 'This is not a Compose file');
  }
  return value;
}

const clip = (value: string, max = 500) => value.slice(0, max);
const text = (value: unknown) =>
  typeof value === 'string' ? value : undefined;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const keysOrItems = (value: unknown): string[] =>
  isMap(value)
    ? [...value.keys()].map(String)
    : list(value).filter((v): v is string => typeof v === 'string');

/** `${NAME:-fallback}` keeps the name only: a fallback can be a secret. */
const redact = (value: string) =>
  value.replace(/\$\{([A-Za-z_]\w*)[^}]*\}?/g, '${$1}');

function port(entry: unknown): string {
  if (typeof entry === 'string' || typeof entry === 'number') {
    return redact(String(entry));
  }
  if (!isMap(entry)) return '';
  const part = (key: string) => {
    const value = entry.get(key);
    return typeof value === 'string' || typeof value === 'number'
      ? redact(String(value))
      : '';
  };
  const published = part('published');
  return published ? `${published}:${part('target')}` : part('target');
}

/** Names only. Whatever follows `=` or the key is discarded here. */
function environmentKeys(value: unknown): string[] {
  const keys = isMap(value)
    ? [...value.keys()].map(String)
    : list(value)
        .filter((v): v is string => typeof v === 'string')
        .map((v) => v.split('=')[0]);
  return keys.filter((k) => /^[A-Za-z_][\w.-]{0,100}$/.test(k)).sort();
}

/** A UUID derived from the input, so it does not change between imports. */
function stableId(input: string): string {
  const h = createHash('sha256').update(input).digest('hex');
  const variant = ((parseInt(h[16], 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
