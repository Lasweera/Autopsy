import {
  distinctUntilChanged,
  from,
  map,
  switchMap,
  take,
  takeWhile,
  timer,
} from 'rxjs';

const EVERY_MS = 500;
/** Ten minutes. A client that still cares reconnects. */
const MOST = 1200;

interface Progress {
  id: string;
  status: string;
  stage: string;
  progress: number;
}

/** One event per change, ending with the job's final state. */
export const jobEvents = (read: () => Promise<Progress>) =>
  timer(0, EVERY_MS).pipe(
    take(MOST),
    // Access is checked on every read, so a removed member stops receiving.
    switchMap(() => from(read())),
    distinctUntilChanged(
      (a, b) => a.status === b.status && a.progress === b.progress,
    ),
    takeWhile((job) => ['QUEUED', 'RUNNING'].includes(job.status), true),
    map((job) => ({
      data: {
        jobId: job.id,
        type: 'investigation.progress',
        status: job.status,
        stage: job.stage,
        progress: job.progress,
        occurredAt: new Date().toISOString(),
      },
    })),
  );
