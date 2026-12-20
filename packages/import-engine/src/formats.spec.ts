import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateGraph } from '@autopsy/domain';
import { ImportError } from './common.js';
import { IMPORTERS, type ImportFormat } from './parsers.js';

const options = {
  namespace: 'project-1',
  fileName: 'file',
  extractedAt: '2026-01-01T00:00:00.000Z',
};
const fixture = (name: string) =>
  readFileSync(
    resolve(import.meta.dirname, '../../../fixtures/fintech', name),
    'utf8',
  );
const parse = (format: ImportFormat, source: string) =>
  IMPORTERS[format].parse(source, options);
const code = (format: ImportFormat, source: string) => {
  try {
    parse(format, source);
  } catch (error) {
    expect(error).toBeInstanceOf(ImportError);
    return (error as ImportError).code;
  }
  return 'accepted';
};
const links = (result: ReturnType<typeof parse>) => {
  const name = new Map(result.graph.nodes.map((n) => [n.id, n.name]));
  return result.graph.edges
    .map(
      (e) =>
        `${name.get(e.sourceNodeId)} ${e.type} ${name.get(e.targetNodeId)}`,
    )
    .sort();
};
const errors = (result: ReturnType<typeof parse>) =>
  validateGraph(result.graph).filter((d) => d.severity === 'ERROR');

describe('Terraform', () => {
  const result = parse('TERRAFORM', fixture('main.tf'));

  it('maps resources and references, and reports the rest', () => {
    expect(links(result)).toEqual([
      'api DATA_ACCESS ledger',
      'api SYNC_DEPENDENCY events',
    ]);
    expect(errors(result)).toEqual([]);
    const ledger = result.graph.nodes.find((n) => n.name === 'ledger')!;
    expect(ledger).toMatchObject({
      type: 'DATABASE',
      properties: { standby: true, exposedBy: 'publicly_accessible' },
    });
    expect(result.graph.edges[0].verificationStatus).toBe('INFERRED');
    expect(result.diagnostics.map((d) => d.code).sort()).toEqual([
      'MODULE',
      'UNSUPPORTED_RESOURCE',
    ]);
  });

  it('keeps no other values, and refuses what it cannot read', () => {
    expect(JSON.stringify(result)).not.toContain('made-up-password');
    expect(code('TERRAFORM', 'resource "aws_lb" "x" {')).toBe('INVALID_HCL');
    expect(code('TERRAFORM', 'a = "')).toBe('INVALID_HCL');
    expect(code('TERRAFORM', 'variable "x" {}')).toBe('NO_RESOURCES');
  });
});

describe('OpenAPI', () => {
  const result = parse('OPENAPI', fixture('openapi.yaml'));

  it('gives the API and its identity provider', () => {
    expect(links(result)).toEqual([
      'Payments API AUTHENTICATES_WITH identity provider (login)',
    ]);
    expect(result.graph.nodes[0].properties).toMatchObject({
      paths: 1,
      operations: 2,
      serverHosts: 'pay.example.test',
    });
    expect(errors(result)).toEqual([]);
  });

  it('drops credentials in a server URL and refuses other files', () => {
    expect(JSON.stringify(result)).not.toContain('made-up-password');
    expect(code('OPENAPI', 'services: {}')).toBe('NOT_OPENAPI');
  });
});

describe('Canonical JSON', () => {
  const result = parse('CANONICAL', fixture('model.json'));

  it('reads the model but does not trust what it cannot prove', () => {
    expect(links(result)).toEqual(['api DATA_ACCESS db']);
    expect(result.graph.edges[0].verificationStatus).toBe('UNVERIFIED');
    expect(result.graph.nodes[0].provenance.sourceType).toBe('IMPORT');
    expect(result.diagnostics.map((d) => d.code)).toEqual(['STATUS_LOWERED']);
  });

  it('refuses unknown fields, missing ends and other versions', () => {
    const model = (extra: object) =>
      JSON.stringify({ schemaVersion: 1, nodes: [], edges: [], ...extra });
    expect(code('CANONICAL', 'not json')).toBe('INVALID_JSON');
    expect(code('CANONICAL', model({ script: 'x' }))).toBe('INVALID_MODEL');
    expect(code('CANONICAL', model({ schemaVersion: 2 }))).toBe(
      'INVALID_MODEL',
    );
    expect(
      code(
        'CANONICAL',
        model({
          nodes: [{ id: 'a', name: 'a', type: 'BACKEND' }],
          edges: [
            { sourceNodeId: 'a', targetNodeId: 'b', type: 'DATA_ACCESS' },
          ],
        }),
      ),
    ).toBe('INVALID_MODEL');
  });
});
