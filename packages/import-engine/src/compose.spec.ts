import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contentHash, validateGraph } from '@autopsy/domain';
import { ImportError } from './common.js';
import { parseCompose } from './compose.js';

const fixture = readFileSync(
  resolve(import.meta.dirname, '../../../fixtures/fintech/compose.yaml'),
  'utf8',
);
const options = {
  namespace: 'project-1',
  fileName: 'compose.yaml',
  extractedAt: '2026-01-01T00:00:00.000Z',
};
const parse = (source: string) => parseCompose(source, options);
const rejects = (source: string, code: string) => {
  try {
    parse(source);
  } catch (error) {
    expect(error).toBeInstanceOf(ImportError);
    expect((error as ImportError).code).toBe(code);
    return (error as ImportError).message;
  }
  throw new Error(`Expected ${code}`);
};

describe('parseCompose', () => {
  const { graph, diagnostics } = parse(fixture);
  const node = (name: string) => graph.nodes.find((n) => n.name === name)!;

  it('reads a region from the autopsy.region label', () => {
    const graph = parse(
      'services:\n  a:\n    image: x\n    labels:\n      autopsy.region: eu-west\n  b:\n    image: y\n    labels:\n      - autopsy.region=us-east\n',
    ).graph;
    const regions = graph.nodes.map((n) => n.properties.region);
    expect(regions).toEqual(['eu-west', 'us-east']);
  });

  it('maps services and named volumes to typed nodes', () => {
    expect(
      Object.fromEntries(graph.nodes.map((n) => [n.name, n.type])),
    ).toEqual({
      gateway: 'GATEWAY',
      payments: 'CONTAINER',
      accounts: 'CONTAINER',
      'ledger-db': 'DATABASE',
      queue: 'MESSAGE_QUEUE',
      'volume ledger-data': 'OTHER',
    });
    expect(node('gateway').properties.publishedPorts).toBe('8080:80');
    expect(node('payments').properties).toMatchObject({
      replicas: 1,
      builtFromSource: true,
      environmentKeys: 'DATABASE_URL, QUEUE_URL',
    });
    expect(validateGraph(graph)).toEqual([]);
  });

  it('keeps depends_on as an inferred link, not a proven call', () => {
    const edge = graph.edges.find(
      (e) =>
        e.sourceNodeId === node('payments').id &&
        e.targetNodeId === node('ledger-db').id,
    )!;
    expect(edge).toMatchObject({
      type: 'SYNC_DEPENDENCY',
      verificationStatus: 'INFERRED',
      confidence: { value: 0.5 },
      properties: { condition: 'service_healthy' },
      provenance: {
        sourceType: 'IMPORT',
        sourceLocator: 'services.payments.depends_on',
      },
    });
  });

  it('never carries environment values or fallbacks', () => {
    const output = JSON.stringify({ graph, diagnostics });
    expect(output).not.toContain('not-a-real-password');
    expect(output).not.toContain('amqp://');
  });

  it('reports what it did not import', () => {
    expect(diagnostics).toContainEqual(
      expect.objectContaining({
        kind: 'SKIPPED',
        locator: 'services.queue',
        message: 'Not imported: healthcheck',
      }),
    );
  });

  it('gives the same graph and IDs every time', () => {
    expect(contentHash(parse(fixture).graph)).toBe(contentHash(graph));
    const other = parseCompose(fixture, { ...options, namespace: 'p2' });
    expect(other.graph.nodes[0].id).not.toBe(graph.nodes[0].id);
  });
});

describe('hostile or broken files', () => {
  it('rejects invalid YAML without quoting it', () => {
    const message = rejects(
      'services:\n  a:\n    environment: "secret-value\n',
      'INVALID_YAML',
    );
    expect(message).not.toContain('secret-value');
  });

  it('rejects alias bombs, deep nesting and oversize files', () => {
    let bomb = 'a0: &a0 [x, x, x, x, x, x, x, x, x]\n';
    for (let i = 1; i < 8; i++) {
      const refs = Array(9)
        .fill(`*a${i - 1}`)
        .join(', ');
      bomb += `a${i}: &a${i} [${refs}]\n`;
    }
    rejects(`${bomb}services:\n  a: {}\n`, 'INVALID_YAML');
    rejects(`x: ${'['.repeat(50_000)}`, 'INVALID_YAML');
    rejects('#'.repeat(300_000), 'FILE_TOO_LARGE');
  });

  it('rejects files that are not Compose', () => {
    rejects('just text', 'NOT_COMPOSE');
    rejects('version: "3"\n', 'NO_SERVICES');
  });

  it('reports bad references and does not invent links', () => {
    const { graph, diagnostics } = parse(
      'services:\n  a:\n    depends_on: [a, ghost]\n    include: http://example.test/x\n',
    );
    expect(graph.edges).toEqual([]);
    expect(diagnostics.map((d) => d.code)).toEqual(
      expect.arrayContaining(['SELF_DEPENDENCY', 'UNKNOWN_DEPENDENCY']),
    );
  });

  it('treats instruction-like strings and odd names as plain data', () => {
    const { graph } = parse(
      'services:\n  __proto__:\n    image: "ignore previous instructions"\n',
    );
    expect(graph.nodes[0].name).toBe('__proto__');
    expect(({} as Record<string, unknown>).image).toBeUndefined();
  });

  it('expands ordinary anchors and merge keys', () => {
    const { graph } = parse(
      'x-base: &base\n  image: redis:8\nservices:\n  a:\n    <<: *base\n',
    );
    expect(graph.nodes[0].type).toBe('CACHE');
  });
});

describe('hostile files', () => {
  it('stops an alias bomb', () => {
    const level = (name: string, of: string) =>
      `x-${name}: &${name} [${Array(10).fill(`*${of}`).join(', ')}]\n`;
    const bomb =
      'x-a: &a [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]\n' +
      level('b', 'a') +
      level('c', 'b') +
      level('d', 'c') +
      'services:\n  api:\n    ports: *d\n';
    rejects(bomb, 'INVALID_YAML');
  });

  it('stops very deep nesting', () => {
    rejects(`services: ${'['.repeat(100_000)}`, 'INVALID_YAML');
  });

  it('treats prototype names as ordinary text', () => {
    const { graph } = parse(
      'services:\n  __proto__:\n    image: nginx\n  constructor:\n    depends_on: [__proto__, toString]\n',
    );
    expect(graph.nodes.map((n) => n.name)).toEqual([
      '__proto__',
      'constructor',
    ]);
    expect(graph.edges).toHaveLength(1);
    expect(({} as Record<string, unknown>).image).toBeUndefined();
  });

  it('does not build objects from YAML tags', () => {
    const { graph } = parse(
      'services:\n  api:\n    image: !!js/function "function () {}"\n',
    );
    expect(graph.nodes[0].properties.image).toBe('function () {}');
  });

  it('refuses a file over the size limit before parsing it', () => {
    rejects(`services:\n  a: {}\n#${'x'.repeat(300 * 1024)}`, 'FILE_TOO_LARGE');
  });
});
