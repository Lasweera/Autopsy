import type { NodeType, Properties } from '@autopsy/domain';
import { graphBuilder } from './build.js';
import {
  clip,
  diagnosticsList,
  ImportError,
  isMap,
  list,
  loadYaml,
  text,
  type ImportOptions,
  type ImportResult,
  type Yaml,
} from './common.js';

export const AWS_PARSER_VERSION = 'aws-1.0.0';

const map = (value: unknown): Yaml => (isMap(value) ? value : new Map());

/** The region an availability zone such as eu-west-1a belongs to. */
const zoneRegion = (zone: unknown) => {
  const z = text(zone);
  return z && /^[a-z]{2}(-[a-z]+)+-\d[a-z]$/.test(z)
    ? z.slice(0, -1)
    : undefined;
};
/** arn:aws:service:REGION:account:resource */
const arnRegion = (arn: unknown) => {
  const region = text(arn)?.split(':')[3];
  return region && /^[a-z]{2}(-[a-z]+)+-\d$/.test(region) ? region : undefined;
};

/**
 * Reads what the AWS CLI printed for describe-instances, describe-db-instances,
 * describe-load-balancers, list-functions, describe-cache-clusters and
 * list-buckets, merged into one JSON object (or a list of them). Nothing is
 * fetched and no credential is involved: the file is all it sees. Only
 * identifiers, types, regions and a few settings are kept; tag values other
 * than Name, addresses and endpoints are not.
 */
export function parseAws(source: string, options: ImportOptions): ImportResult {
  const documents = loadYaml(source);
  const roots = documents.flatMap((d) => (Array.isArray(d) ? d : [d])).map(map);
  const known = [
    'Reservations',
    'DBInstances',
    'LoadBalancers',
    'Functions',
    'CacheClusters',
    'Buckets',
  ];
  if (!roots.some((r) => known.some((k) => r.has(k)))) {
    throw new ImportError(
      'NOT_AWS_INVENTORY',
      `Expected AWS CLI output with one of: ${known.join(', ')}`,
    );
  }

  const { diagnostics, note } = diagnosticsList();
  const build = graphBuilder(options, AWS_PARSER_VERSION);
  const add = (
    key: string,
    name: string,
    type: NodeType,
    properties: Properties,
    locator: string,
    tag: string,
    criticality: 'MEDIUM' | 'LOW' = 'MEDIUM',
  ) =>
    build.node(
      key,
      {
        externalId: clip(key, 200),
        name: clip(name, 200),
        type,
        criticality,
        properties,
        tags: ['aws', tag],
      },
      locator,
      'Type and criticality are defaults, not from the account',
    );
  const region = (value: string | undefined): Properties =>
    value ? { region: value } : {};

  for (const root of roots) {
    for (const reservation of list(root.get('Reservations'))) {
      for (const raw of list(map(reservation).get('Instances'))) {
        const i = map(raw);
        const id = text(i.get('InstanceId'));
        if (!id) continue;
        const state = text(map(i.get('State')).get('Name'));
        if (state === 'terminated' || state === 'shutting-down') continue;
        const named = list(i.get('Tags'))
          .map(map)
          .find((t) => t.get('Key') === 'Name');
        add(
          `ec2\n${id}`,
          text(named?.get('Value')) ?? id,
          'SERVER',
          {
            instanceId: id,
            ...(text(i.get('InstanceType'))
              ? { instanceType: text(i.get('InstanceType')) }
              : {}),
            ...(state ? { state } : {}),
            ...region(
              zoneRegion(map(i.get('Placement')).get('AvailabilityZone')),
            ),
          },
          `Reservations.Instances.${id}`,
          'ec2',
        );
      }
    }
    for (const raw of list(root.get('DBInstances'))) {
      const d = map(raw);
      const id = text(d.get('DBInstanceIdentifier'));
      if (!id) continue;
      const properties: Properties = {
        ...(text(d.get('Engine')) ? { engine: text(d.get('Engine')) } : {}),
        ...region(
          zoneRegion(d.get('AvailabilityZone')) ??
            arnRegion(d.get('DBInstanceArn')),
        ),
      };
      if (d.get('MultiAZ') === true) properties.replicas = 2;
      if (d.get('PubliclyAccessible') === true) {
        properties.exposedBy = 'publicly accessible database instance';
      }
      add(`rds\n${id}`, id, 'DATABASE', properties, `DBInstances.${id}`, 'rds');
    }
    for (const raw of list(root.get('LoadBalancers'))) {
      const l = map(raw);
      const name = text(l.get('LoadBalancerName'));
      if (!name) continue;
      const properties: Properties = {
        ...(text(l.get('Type')) ? { balancerType: text(l.get('Type')) } : {}),
        ...region(arnRegion(l.get('LoadBalancerArn'))),
      };
      if (l.get('Scheme') === 'internet-facing') {
        properties.exposedBy = 'internet-facing load balancer';
      }
      add(
        `elb\n${name}`,
        name,
        'LOAD_BALANCER',
        properties,
        `LoadBalancers.${name}`,
        'elb',
      );
    }
    for (const raw of list(root.get('Functions'))) {
      const f = map(raw);
      const name = text(f.get('FunctionName'));
      if (!name) continue;
      add(
        `lambda\n${name}`,
        name,
        'BACKEND',
        {
          ...(text(f.get('Runtime'))
            ? { runtime: text(f.get('Runtime')) }
            : {}),
          ...region(arnRegion(f.get('FunctionArn'))),
        },
        `Functions.${name}`,
        'lambda',
      );
    }
    for (const raw of list(root.get('CacheClusters'))) {
      const c = map(raw);
      const id = text(c.get('CacheClusterId'));
      if (!id) continue;
      const nodes = c.get('NumCacheNodes');
      add(
        `cache\n${id}`,
        id,
        'CACHE',
        {
          ...(text(c.get('Engine')) ? { engine: text(c.get('Engine')) } : {}),
          ...(typeof nodes === 'number' && nodes > 1
            ? { replicas: nodes }
            : {}),
          ...region(zoneRegion(c.get('PreferredAvailabilityZone'))),
        },
        `CacheClusters.${id}`,
        'elasticache',
      );
    }
    for (const raw of list(root.get('Buckets'))) {
      const name = text(map(raw).get('Name'));
      if (!name) continue;
      add(
        `s3\n${name}`,
        name,
        'OTHER',
        { kind: 'object store' },
        `Buckets.${name}`,
        's3',
        'LOW',
      );
    }
  }

  note(
    'AMBIGUOUS',
    'INVENTORY_ONLY',
    'file',
    'A listing shows what exists, not what calls what. Add the dependencies between components',
  );
  return { graph: build.graph(), diagnostics };
}
