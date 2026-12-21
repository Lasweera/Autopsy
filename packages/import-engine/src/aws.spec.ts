import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateGraph } from '@autopsy/domain';
import { ImportError } from './common.js';
import { parseAws } from './aws.js';

const fixture = readFileSync(
  resolve(import.meta.dirname, '../../../fixtures/fintech/aws.json'),
  'utf8',
);
const options = {
  namespace: 'project-1',
  fileName: 'aws.json',
  extractedAt: '2026-01-01T00:00:00.000Z',
};

describe('parseAws', () => {
  const { graph, diagnostics } = parseAws(fixture, options);
  const node = (name: string) => graph.nodes.find((n) => n.name === name)!;

  it('maps what AWS listed to typed components with regions', () => {
    expect(
      Object.fromEntries(graph.nodes.map((n) => [n.name, n.type])),
    ).toEqual({
      'payments-api': 'SERVER',
      ledger: 'DATABASE',
      edge: 'LOAD_BALANCER',
      notify: 'BACKEND',
      sessions: 'CACHE',
      'statements-archive': 'OTHER',
    });
    expect(node('payments-api').properties.region).toBe('eu-west-1');
    expect(node('ledger').properties.region).toBe('us-east-1');
    expect(node('edge').properties.region).toBe('eu-west-1');
    expect(node('notify').properties.region).toBe('eu-west-1');
  });

  it('marks public exposure and skips terminated instances', () => {
    expect(node('ledger').properties.exposedBy).toMatch(/publicly/);
    expect(node('edge').properties.exposedBy).toMatch(/internet-facing/);
    expect(graph.nodes.some((n) => n.properties.instanceId === 'i-0old')).toBe(
      false,
    );
  });

  it('keeps no addresses, endpoints or tag values but the name', () => {
    const everything = JSON.stringify(graph);
    for (const secret of [
      '10.0.1.5',
      'rds.amazonaws.com',
      'do-not-keep',
      '1111',
    ]) {
      expect(everything).not.toContain(secret);
    }
  });

  it('is a valid graph and says it found no dependencies', () => {
    expect(validateGraph(graph).filter((d) => d.severity === 'ERROR')).toEqual(
      [],
    );
    expect(diagnostics.map((d) => d.code)).toContain('INVENTORY_ONLY');
  });

  it('refuses a file that is not AWS output', () => {
    expect(() => parseAws('{"services": {}}', options)).toThrow(ImportError);
  });
});
