import { readFileSync } from 'node:fs';
import { analyze } from '@autopsy/analysis-engine';
import { IMPORTERS, type ImportFormat } from '@autopsy/import-engine';

const read = (format: ImportFormat, path: string) =>
  IMPORTERS[format].parse(
    readFileSync(new URL(`../../../fixtures/${path}`, import.meta.url), 'utf8'),
    {
      namespace: 'fixture',
      fileName: path,
      extractedAt: '2026-01-01T00:00:00.000Z',
    },
  );

/** Rule and the components it names, so a change in behaviour is seen. */
const found = (path: string) => {
  const { graph } = read('CANONICAL', path);
  const names = new Map(graph.nodes.map((n) => [n.id, n.name]));
  return analyze(graph)
    .map(
      (f) =>
        `${f.ruleId} ${f.nodeIds
          .map((id) => names.get(id))
          .sort()
          .join('+')}`,
    )
    .sort();
};

describe('golden fixtures', () => {
  it.each([
    'analysis/shared-identity.json',
    'analysis/fallback.json',
    'analysis/cycle.json',
  ])('%s gives the same findings', (path) => {
    expect(found(path)).toMatchSnapshot();
  });

  it('flags the third party that has no fallback, and not the other', () => {
    const external = found('analysis/fallback.json').filter((f) =>
      f.startsWith('AA-EXTERNAL'),
    );
    expect(external).toEqual(['AA-EXTERNAL-001 gateway-b+refunds']);
  });

  it('treats instructions in a file as text, and keeps no secret', () => {
    const { graph, diagnostics } = read('COMPOSE', 'hostile/compose.yaml');
    expect(graph.nodes.map((n) => n.name).sort()).toEqual(['api', 'db']);
    const kept = JSON.stringify({ graph, diagnostics });
    expect(kept).not.toContain('made-up-value');
    // The same file without the planted text gives the same findings.
    const plain = IMPORTERS.COMPOSE.parse(
      'services:\n  api:\n    image: node:24\n    depends_on: [db]\n  db:\n    image: postgres:17\n',
      {
        namespace: 'fixture',
        fileName: 'plain',
        extractedAt: '2026-01-01T00:00:00.000Z',
      },
    ).graph;
    const summary = (g: typeof plain) =>
      analyze(g).map((f) => [f.key, f.severity]);
    expect(summary(graph)).toEqual(summary(plain));
  });
});
