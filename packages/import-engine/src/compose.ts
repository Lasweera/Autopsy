import type {
  ArchitectureEdge,
  ArchitectureNode,
  EdgeType,
  Properties,
  Provenance,
} from '@autopsy/domain';
import {
  clip,
  diagnosticsList,
  guessType,
  ImportError,
  isMap,
  list,
  loadYaml,
  MAX_EDGES,
  redact,
  stableId,
  text,
  type ImportOptions,
  type ImportResult,
  type Yaml,
} from './common.js';

/** Raise this whenever the same file can map to a different graph. */
export const PARSER_VERSION = 'compose-1.0.0';

const MAX_SERVICES = 500;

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

  const { diagnostics, note } = diagnosticsList();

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

    const guess = guessType(image);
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

    // `labels: { autopsy.region: eu-west }`, or the same as "key=value" items.
    const labelled = service.get('labels');
    const regionLabel = isMap(labelled)
      ? text(labelled.get('autopsy.region'))
      : list(labelled)
          .map(text)
          .find((l) => l?.startsWith('autopsy.region='))
          ?.slice('autopsy.region='.length);
    if (regionLabel) properties.region = clip(regionLabel);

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

/** A Compose file is one YAML document holding a map. */
function load(source: string): Yaml {
  const [value, ...others] = loadYaml(source);
  if (!isMap(value) || others.length) {
    throw new ImportError('NOT_COMPOSE', 'This is not a Compose file');
  }
  return value;
}

const keysOrItems = (value: unknown): string[] =>
  isMap(value)
    ? [...value.keys()].map(String)
    : list(value).filter((v): v is string => typeof v === 'string');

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
