import { ImportError } from './common.js';
import { IMPORTERS, IMPORT_FORMATS } from './parsers.js';

const options = {
  namespace: 'fuzz',
  fileName: 'file',
  extractedAt: '2026-01-01T00:00:00.000Z',
};
const PIECES = [
  ...'{}[]"\'<>=:-#/$.,*&\n \t',
  'resource',
  'aws_lb',
  'services',
  'kind',
  'Deployment',
  'apiVersion',
  'openapi',
  '3.0.0',
  'schemaVersion',
  'nodes',
  'edges',
  '<<EOF\n',
  '${',
  'null',
  '1',
];

/** Seeded, so a failure can be repeated from its number. */
function noise(seed: number) {
  let state = seed + 1;
  const next = (below: number) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
  return Array.from(
    { length: next(80) },
    () => PIECES[next(PIECES.length)],
  ).join('');
}

describe.each(IMPORT_FORMATS)('%s given noise', (format) => {
  it('either reads it or refuses it in its own words', () => {
    for (let seed = 0; seed < 1500; seed++) {
      try {
        IMPORTERS[format].parse(noise(seed), options);
      } catch (error) {
        expect(error, `seed ${seed}`).toBeInstanceOf(ImportError);
      }
    }
  });
});
