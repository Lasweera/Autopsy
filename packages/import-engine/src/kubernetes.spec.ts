import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contentHash, validateGraph } from '@autopsy/domain';
import { ImportError } from './common.js';
import { parseKubernetes } from './kubernetes.js';

const fixture = readFileSync(
  resolve(import.meta.dirname, '../../../fixtures/fintech/kubernetes.yaml'),
  'utf8',
);
const options = {
  namespace: 'project-1',
  fileName: 'kubernetes.yaml',
  extractedAt: '2026-01-01T00:00:00.000Z',
};
const parse = (source: string) => parseKubernetes(source, options);
const code = (source: string) => {
  try {
    parse(source);
  } catch (error) {
    expect(error).toBeInstanceOf(ImportError);
    return (error as ImportError).code;
  }
  return 'accepted';
};
const deployment = (name: string, extra = '', space = 'default') => `
apiVersion: apps/v1
kind: Deployment
metadata: { name: ${name}, namespace: ${space} }
spec:
  template:
    metadata: { labels: { app: ${name} } }
    spec:
      containers: [{ name: c, image: nginx${extra} }]
---
`;

describe('parseKubernetes', () => {
  it('reads the region a workload selects', () => {
    const { graph } = parse(`apiVersion: apps/v1
kind: Deployment
metadata: { name: web, namespace: shop }
spec:
  template:
    spec:
      nodeSelector:
        topology.kubernetes.io/region: eu-west
      containers: [{ name: web, image: nginx }]
`);
    expect(graph.nodes[0]!.properties.region).toBe('eu-west');
  });

  const { graph, diagnostics } = parse(fixture);
  const node = (name: string) => graph.nodes.find((n) => n.name === name)!;

  it('maps workloads, ingress and volumes to typed nodes', () => {
    expect(
      Object.fromEntries(graph.nodes.map((n) => [n.name, n.type])),
    ).toEqual({
      payments: 'CONTAINER',
      'ledger-db': 'DATABASE',
      'volume data-ledger-db-0': 'OTHER',
      'ingress public': 'GATEWAY',
    });
    expect(node('payments').properties).toMatchObject({
      replicas: 3,
      namespace: 'fintech',
      containerPorts: '8080',
      services: 'payments',
      environmentKeys: 'DB_PASSWORD',
      secrets: 'ledger-credentials',
      configMaps: 'payments-settings',
    });
  });

  it('routes through a Service and claims the volume, as declared', () => {
    expect(
      graph.edges.map((e) => `${e.type} ${e.verificationStatus}`).sort(),
    ).toEqual(['DATA_ACCESS DECLARED', 'ROUTES_TO DECLARED']);
    // No dependency between workloads is invented.
    expect(diagnostics.map((d) => d.code)).toContain('NO_DEPENDENCIES');
  });

  it('gives a valid graph with the same identifiers every time', () => {
    expect(validateGraph(graph).filter((d) => d.severity === 'ERROR')).toEqual(
      [],
    );
    expect(contentHash(parse(fixture).graph)).toBe(contentHash(graph));
  });

  it('never keeps the values of secrets, settings or annotations', () => {
    const source = `${deployment('api', ', env: [{ name: TOKEN, value: s3cret-env }]')}
apiVersion: v1
kind: Secret
metadata:
  name: keys
  annotations: { note: s3cret-annotation }
data: { password: czNjcmV0LWRhdGE= }
stringData: { token: s3cret-string }
`;
    const output = JSON.stringify(parse(source));
    expect(output).not.toMatch(/s3cret|czNjcmV0/);
    expect(output).toContain('TOKEN');
  });

  it('reports what it does not read', () => {
    const source = `${deployment('api', ', resources: {}')}
apiVersion: batch/v1
kind: CronJob
metadata: { name: nightly }
---
apiVersion: apps/v1beta1
kind: Deployment
metadata: { name: old }
---
apiVersion: v1
kind: Service
metadata: { name: nowhere }
spec: { selector: { app: missing } }
`;
    expect(parse(source).diagnostics.map((d) => d.code)).toEqual(
      expect.arrayContaining([
        'UNSUPPORTED_KIND',
        'UNSUPPORTED_VERSION',
        'UNSUPPORTED_FIELDS',
        'SERVICE_WITHOUT_WORKLOAD',
      ]),
    );
  });

  it('keeps equal names apart by namespace, and reads a List', () => {
    const source = `${deployment('api', '', 'one')}${deployment('api', '', 'two')}`;
    expect(parse(source).graph.nodes.map((n) => n.name)).toEqual([
      'one/api',
      'two/api',
    ]);
    const listed = `
apiVersion: v1
kind: List
items:
  - apiVersion: apps/v1
    kind: Deployment
    metadata: { name: listed }
    spec: { template: { spec: { containers: [] } } }
`;
    expect(parse(listed).graph.nodes).toHaveLength(1);
  });

  it('rejects files with nothing to model, or that are hostile', () => {
    expect(code('services:\n  api: {}\n')).toBe('NO_WORKLOADS');
    expect(code('a: [')).toBe('INVALID_YAML');
    expect(code(`a: ${'['.repeat(100_000)}`)).toBe('INVALID_YAML');
    expect(code('a: 1\n---\n'.repeat(1001))).toBe('TOO_MANY_DOCUMENTS');
    expect(code(`#${'x'.repeat(300 * 1024)}`)).toBe('FILE_TOO_LARGE');
  });
});
