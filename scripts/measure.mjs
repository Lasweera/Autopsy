// Times the engine on generated graphs. Run after `npm run build`.
import { analyze } from '../packages/analysis-engine/dist/index.js';
import { validateGraph } from '../packages/domain/dist/index.js';
import { IMPORTERS } from '../packages/import-engine/dist/index.js';

const provenance = {
  sourceType: 'MANUAL',
  extractedAt: '2026-01-01T00:00:00.000Z',
};
const graph = (size) => ({
  nodes: Array.from({ length: size }, (_, i) => ({
    id: `n${i}`,
    name: `n${i}`,
    type: i % 5 ? 'MICROSERVICE' : 'DATABASE',
    criticality: i % 7 ? 'MEDIUM' : 'HIGH',
    properties: {},
    tags: [],
    provenance,
  })),
  // A tree with a few cross links: about twice as many links as components.
  edges: Array.from({ length: (size - 1) * 2 }, (_, i) => {
    const child = 1 + (i % (size - 1));
    const parent =
      i < size - 1
        ? Math.floor((child - 1) / 3)
        : Math.floor((child - 1) / 7);
    return {
      id: `e${i}`,
      sourceNodeId: `n${child}`,
      targetNodeId: `n${parent}`,
      type: i % 4 ? 'SYNC_DEPENDENCY' : 'DATA_ACCESS',
      direction: 'DIRECTED',
      properties: {},
      verificationStatus: 'DECLARED',
      provenance,
    };
  }),
});

const median = (work) => {
  const times = Array.from({ length: 5 }, () => {
    const start = performance.now();
    work();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  return times[2].toFixed(1);
};
const compose = (size) =>
  'services:\n' +
  Array.from(
    { length: size },
    (_, i) =>
      `  s${i}:\n    image: node\n` +
      (i ? `    depends_on: [s${Math.floor((i - 1) / 3)}]\n` : ''),
  ).join('');

console.log('| Components | Links | Validate ms | Analyse ms | Compose import ms |');
console.log('| --- | --- | --- | --- | --- |');
for (const size of [50, 100, 300, 500]) {
  const g = graph(size);
  const source = compose(size);
  const options = { namespace: 'm', fileName: 'f', extractedAt: provenance.extractedAt };
  console.log(
    `| ${size} | ${g.edges.length} | ${median(() => validateGraph(g))} | ${median(() => analyze(g))} | ${median(() => IMPORTERS.COMPOSE.parse(source, options))} |`,
  );
}
