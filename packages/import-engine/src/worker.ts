import { parentPort, workerData } from 'node:worker_threads';
import { ImportError, type ImportOptions } from './common.js';
import { parseCompose } from './compose.js';
import type { ImportFormat } from './isolated.js';
import { parseKubernetes } from './kubernetes.js';

const { format, source, options } = workerData as {
  format: ImportFormat;
  source: string;
  options: ImportOptions;
};
const parse = { COMPOSE: parseCompose, KUBERNETES: parseKubernetes }[format];

try {
  parentPort!.postMessage({ result: parse(source, options) });
} catch (error) {
  if (!(error instanceof ImportError)) throw error;
  parentPort!.postMessage({
    error: { code: error.code, message: error.message },
  });
}
