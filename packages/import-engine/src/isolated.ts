import { Worker } from 'node:worker_threads';
import {
  ImportError,
  type ImportOptions,
  type ImportResult,
} from './common.js';

export type ImportFormat = 'COMPOSE' | 'KUBERNETES';

/**
 * Parses in a separate thread with a memory and time limit, so a hostile file
 * cannot stall or exhaust the API. Needs the built worker.js beside this file.
 */
export function parseIsolated(
  format: ImportFormat,
  source: string,
  options: ImportOptions,
  timeoutMs = 5000,
): Promise<ImportResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url), {
      workerData: { format, source, options },
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    });
    const finish = (act: () => void) => {
      clearTimeout(timer);
      void worker.terminate();
      act();
    };
    const fail = () =>
      finish(() =>
        reject(
          new ImportError(
            'PARSE_LIMIT',
            'The file takes too long or too much memory to read',
          ),
        ),
      );
    const timer = setTimeout(fail, timeoutMs);
    worker.once('error', fail);
    worker.once('exit', fail);
    worker.once(
      'message',
      (message: {
        result?: ImportResult;
        error?: { code: string; message: string };
      }) =>
        finish(() =>
          message.result
            ? resolve(message.result)
            : reject(
                new ImportError(message.error!.code, message.error!.message),
              ),
        ),
    );
  });
}
