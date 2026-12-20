import { parentPort, workerData } from 'node:worker_threads';
import { ImportError, parseCompose, type ImportOptions } from './compose.js';

const { source, options } = workerData as {
  source: string;
  options: ImportOptions;
};

try {
  parentPort!.postMessage({ result: parseCompose(source, options) });
} catch (error) {
  if (!(error instanceof ImportError)) throw error;
  parentPort!.postMessage({
    error: { code: error.code, message: error.message },
  });
}
