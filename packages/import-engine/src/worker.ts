import { parentPort, workerData } from 'node:worker_threads';
import { ImportError, type ImportOptions } from './common.js';
import { IMPORTERS, type ImportFormat } from './parsers.js';

const { format, source, options } = workerData as {
  format: ImportFormat;
  source: string;
  options: ImportOptions;
};

try {
  parentPort!.postMessage({
    result: IMPORTERS[format].parse(source, options),
  });
} catch (error) {
  if (!(error instanceof ImportError)) throw error;
  parentPort!.postMessage({
    error: { code: error.code, message: error.message },
  });
}
