import type {
  ArchitectureEdge,
  ArchitectureNode,
  EdgeType,
  NodeType,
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
export const KUBERNETES_PARSER_VERSION = 'kubernetes-1.0.0';

const MAX_WORKLOADS = 500;

/** The only kinds and versions that are read. */
const SUPPORTED: Record<string, string> = {
  Deployment: 'apps/v1',
  StatefulSet: 'apps/v1',
  Service: 'v1',
  Ingress: 'networking.k8s.io/v1',
  ConfigMap: 'v1',
  Secret: 'v1',
  Namespace: 'v1',
};

const HANDLED_SPEC = new Set([
  'replicas',
  'selector',
  'template',
  'volumeClaimTemplates',
]);
const HANDLED_POD = new Set(['containers', 'volumes']);
const HANDLED_CONTAINER = new Set(['name', 'image', 'ports', 'env', 'envFrom']);

interface Resource {
  kind: string;
  name: string;
  space: string;
  body: Yaml;
  at: string;
}

const map = (value: unknown): Yaml => (isMap(value) ? value : new Map());
const path = (value: unknown, ...keys: string[]): unknown =>
  keys.reduce((at, key) => map(at).get(key), value);

/**
 * Reads Kubernetes manifests as data. Nothing is applied or fetched. The
 * values of Secrets, ConfigMaps, environment variables and annotations are
 * never read into the result.
 */
export function parseKubernetes(
  source: string,
  options: ImportOptions,
): ImportResult {
  const { diagnostics, note } = diagnosticsList();
  const resources = collect(loadYaml(source), note);
  const workloads = resources.filter(
    (r) => r.kind === 'Deployment' || r.kind === 'StatefulSet',
  );
  if (!workloads.length) {
    throw new ImportError(
      'NO_WORKLOADS',
      'The file declares no apps/v1 Deployment or StatefulSet',
    );
  }
  if (workloads.length > MAX_WORKLOADS) {
    throw new ImportError(
      'TOO_MANY_WORKLOADS',
      `At most ${MAX_WORKLOADS} workloads can be imported`,
    );
  }

  const nodes = new Map<string, ArchitectureNode>();
  const edges = new Map<string, ArchitectureEdge>();
  const id = (...parts: string[]) =>
    stableId([options.namespace, ...parts].join('\n'));
  const provenance = (sourceLocator: string): Provenance => ({
    sourceType: 'IMPORT',
    sourceReference: options.fileName,
    sourceLocator: clip(sourceLocator),
    parserVersion: KUBERNETES_PARSER_VERSION,
    extractedAt: options.extractedAt,
    notes: 'Criticality is a default, not from the file',
  });
  const spaces = new Set(workloads.map((r) => r.space));
  const label = (space: string, name: string) =>
    clip(spaces.size > 1 ? `${space}/${name}` : name, 200);
  const node = (
    key: string,
    name: string,
    type: NodeType,
    properties: Properties,
    at: string,
    tags: string[] = [],
  ) => {
    const created: ArchitectureNode = {
      id: id(key),
      externalId: clip(key, 200),
      name,
      type,
      criticality: 'MEDIUM',
      properties,
      tags: ['kubernetes', ...tags],
      provenance: provenance(at),
    };
    nodes.set(created.id, created);
    return created;
  };
  const link = (from: string, to: string, type: EdgeType, at: string) => {
    const edgeId = id('edge', from, to, type);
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
      properties: {},
      verificationStatus: 'DECLARED',
      provenance: provenance(at),
    });
  };

  const pods: { space: string; labels: Yaml; node: ArchitectureNode }[] = [];
  for (const { kind, name, space, body, at } of workloads) {
    const spec = map(body.get('spec'));
    const pod = map(path(spec, 'template', 'spec'));
    const containers = list(pod.get('containers')).map(map);
    const images = containers.flatMap((c) => text(c.get('image')) ?? []);
    const guess = images.map(guessType).find(Boolean);
    const properties: Properties = {
      namespace: clip(space),
      workload: kind,
    };
    if (images.length) properties.image = clip(redact(images.join(', ')));

    // Where it is told to run: the region it selects, or labels itself with.
    const region =
      text(path(pod, 'nodeSelector', 'topology.kubernetes.io/region')) ??
      text(
        path(
          spec,
          'template',
          'metadata',
          'labels',
          'topology.kubernetes.io/region',
        ),
      );
    if (region) properties.region = clip(region);

    const replicas = spec.get('replicas');
    if (typeof replicas === 'number' && Number.isInteger(replicas)) {
      properties.replicas = replicas;
    }

    const ports = containers
      .flatMap((c) => list(c.get('ports')))
      .map((p) => path(p, 'containerPort'))
      .filter((p) => typeof p === 'number');
    if (ports.length) properties.containerPorts = clip(ports.join(', '));

    const variables = new Set<string>();
    const secrets = new Set<string>();
    const configMaps = new Set<string>();
    const claims = new Set<string>();
    const add = (set: Set<string>, value: unknown) => {
      const found = text(value);
      if (found) set.add(found);
    };
    for (const container of containers) {
      for (const env of list(container.get('env'))) {
        add(variables, path(env, 'name'));
        add(secrets, path(env, 'valueFrom', 'secretKeyRef', 'name'));
        add(configMaps, path(env, 'valueFrom', 'configMapKeyRef', 'name'));
      }
      for (const from of list(container.get('envFrom'))) {
        add(secrets, path(from, 'secretRef', 'name'));
        add(configMaps, path(from, 'configMapRef', 'name'));
      }
    }
    for (const volume of list(pod.get('volumes'))) {
      add(secrets, path(volume, 'secret', 'secretName'));
      add(configMaps, path(volume, 'configMap', 'name'));
      add(claims, path(volume, 'persistentVolumeClaim', 'claimName'));
    }
    const names = (set: Set<string>) => clip([...set].sort().join(', '));
    if (variables.size) properties.environmentKeys = names(variables);
    if (secrets.size) properties.secrets = names(secrets);
    if (configMaps.size) properties.configMaps = names(configMaps);

    note(
      'AMBIGUOUS',
      guess ? 'TYPE_GUESSED' : 'TYPE_UNKNOWN',
      at,
      guess
        ? `Type ${guess} was guessed from the image name`
        : 'No type could be told from the file, so CONTAINER was used',
    );
    const skipped = new Set([
      ...[...spec.keys()].map(String).filter((k) => !HANDLED_SPEC.has(k)),
      ...[...pod.keys()].map(String).filter((k) => !HANDLED_POD.has(k)),
      ...containers
        .flatMap((c) => [...c.keys()].map(String))
        .filter((k) => !HANDLED_CONTAINER.has(k)),
    ]);
    if (skipped.size) {
      note(
        'SKIPPED',
        'UNSUPPORTED_FIELDS',
        at,
        clip(`Not imported: ${[...skipped].join(', ')}`),
      );
    }

    const created = node(
      `${kind.toLowerCase()}:${space}/${name}`,
      label(space, name),
      guess ?? 'CONTAINER',
      properties,
      at,
    );
    pods.push({
      space,
      labels: map(path(spec, 'template', 'metadata', 'labels')),
      node: created,
    });

    const templates = list(spec.get('volumeClaimTemplates')).flatMap(
      (t) => text(path(t, 'metadata', 'name')) ?? [],
    );
    // With several replicas each has its own volume, so none is shared.
    if (templates.length && typeof replicas === 'number' && replicas > 1) {
      note(
        'SKIPPED',
        'PER_REPLICA_VOLUMES',
        `${at}.spec.volumeClaimTemplates`,
        'Each replica has its own volume, so they are not modelled',
      );
    } else {
      for (const template of templates) claims.add(`${template}-${name}-0`);
    }
    for (const claim of [...claims].sort()) {
      const key = `claim:${space}/${claim}`;
      const volume =
        nodes.get(id(key)) ??
        node(key, label(space, `volume ${claim}`), 'OTHER', {}, at, ['volume']);
      link(created.id, volume.id, 'DATA_ACCESS', `${at}.volumes`);
    }
  }

  // A Service is a name for some pods, so it is read as a property of them.
  const behind = new Map<string, ArchitectureNode[]>();
  for (const { name, space, body, at } of resources) {
    if (body.get('kind') !== 'Service') continue;
    const selector = [...map(path(body, 'spec', 'selector'))];
    const targets = pods
      .filter(
        (p) =>
          selector.length &&
          p.space === space &&
          selector.every(([k, v]) => p.labels.get(k) === v),
      )
      .map((p) => p.node);
    if (!targets.length) {
      note(
        'SKIPPED',
        'SERVICE_WITHOUT_WORKLOAD',
        at,
        'No Deployment or StatefulSet in the file matches its selector',
      );
      continue;
    }
    behind.set(`${space}/${name}`, targets);
    const exposure = text(path(body, 'spec', 'type'));
    for (const target of targets) {
      const append = (key: string, value: string) => {
        const before = text(target.properties[key]);
        target.properties[key] = clip(before ? `${before}, ${value}` : value);
      };
      append('services', name);
      if (exposure === 'LoadBalancer' || exposure === 'NodePort') {
        append('exposedBy', `${name} (${exposure})`);
      }
    }
  }

  for (const { name, space, body, at } of resources) {
    if (body.get('kind') !== 'Ingress') continue;
    const rules = list(path(body, 'spec', 'rules'));
    const backends = [
      path(body, 'spec', 'defaultBackend'),
      ...rules.flatMap((rule) =>
        list(path(rule, 'http', 'paths')).map((p) => path(p, 'backend')),
      ),
    ].flatMap((backend) => text(path(backend, 'service', 'name')) ?? []);
    const hosts = rules.flatMap((rule) => text(path(rule, 'host')) ?? []);
    const ingress = node(
      `ingress:${space}/${name}`,
      label(space, `ingress ${name}`),
      'GATEWAY',
      {
        namespace: clip(space),
        ...(hosts.length ? { hosts: clip(hosts.join(', ')) } : {}),
      },
      at,
    );
    for (const backend of new Set(backends)) {
      const targets = behind.get(`${space}/${backend}`);
      if (!targets) {
        note(
          'INVALID',
          'UNKNOWN_BACKEND',
          at,
          'Routes to a Service that matches no workload in the file',
        );
        continue;
      }
      for (const target of targets) {
        link(ingress.id, target.id, 'ROUTES_TO', at);
      }
    }
  }

  if (workloads.length > 1) {
    note(
      'AMBIGUOUS',
      'NO_DEPENDENCIES',
      'manifests',
      'Manifests do not say which workload calls which. Add those links before investigating',
    );
  }

  return {
    graph: { nodes: [...nodes.values()], edges: [...edges.values()] },
    diagnostics,
  };
}

/** The supported objects, with everything else reported. */
function collect(
  documents: unknown[],
  note: ReturnType<typeof diagnosticsList>['note'],
): Resource[] {
  const found: Resource[] = [];
  const seen = new Set<string>();
  const read = (value: unknown, at: string, inList: boolean) => {
    if (value === null || value === undefined) return;
    const body = map(value);
    const kind = text(body.get('kind'));
    if (kind === 'List' && !inList) {
      list(body.get('items')).forEach((item, i) =>
        read(item, `${at}.items[${i}]`, true),
      );
      return;
    }
    const name = text(path(body, 'metadata', 'name'));
    if (!kind || !name || name.length > 150) {
      note('INVALID', 'BAD_OBJECT', at, 'Not a named Kubernetes object');
      return;
    }
    if (!Object.hasOwn(SUPPORTED, kind)) {
      note('SKIPPED', 'UNSUPPORTED_KIND', at, 'This kind is not imported');
      return;
    }
    if (text(body.get('apiVersion')) !== SUPPORTED[kind]) {
      note(
        'SKIPPED',
        'UNSUPPORTED_VERSION',
        at,
        `Only ${kind} ${SUPPORTED[kind]} is imported`,
      );
      return;
    }
    const space = clip(
      text(path(body, 'metadata', 'namespace')) ?? 'default',
      100,
    );
    const key = `${kind}:${space}/${name}`;
    if (seen.has(key)) {
      note('INVALID', 'DUPLICATE_OBJECT', at, 'Declared more than once');
      return;
    }
    seen.add(key);
    found.push({ kind, name, space, body, at: clip(`${at} ${key}`) });
  };
  documents.forEach((document, i) =>
    read(document, `document ${i + 1}`, false),
  );
  return found;
}
