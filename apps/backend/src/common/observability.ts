import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Principal } from './http.js';

/** Counters kept in this process. They start again when it restarts. */
const counters = new Map<string, number>();

/** `labels` are ours and few: never put user input in one. */
export function count(
  name: string,
  labels: Record<string, string | number> = {},
  by = 1,
) {
  const pairs = Object.entries(labels)
    .map(([key, value]) => `${key}="${String(value).replace(/["\\\n]/g, '_')}"`)
    .join(',');
  const series = pairs ? `${name}{${pairs}}` : name;
  counters.set(series, (counters.get(series) ?? 0) + by);
}

/** Prometheus text format. */
export const renderMetrics = (gauges: Record<string, number> = {}) =>
  [
    ...[...counters].sort(([a], [b]) => (a < b ? -1 : 1)),
    ...Object.entries(gauges),
  ]
    .map(([series, value]) => `${series} ${value}`)
    .join('\n') + '\n';

/** One JSON object per line. Callers pass no secrets and no request content. */
export function log(event: string, fields: Record<string, unknown>) {
  if (process.env.NODE_ENV === 'test') return;
  process.stdout.write(
    `${JSON.stringify({ time: new Date().toISOString(), event, ...fields })}\n`,
  );
}

type Request = IncomingMessage & {
  principal?: Principal;
  requestId?: string;
  /** Set by Express once a route matches. */
  route?: { path: string };
};

/** Gives each request an ID, then logs and counts how it ended. */
export function observe(
  request: Request,
  response: ServerResponse,
  next: () => void,
) {
  const started = performance.now();
  const given = request.headers['x-request-id'];
  // Echoed into logs, so only a harmless shape is accepted.
  request.requestId =
    typeof given === 'string' && /^[\w-]{8,64}$/.test(given)
      ? given
      : randomUUID();
  response.setHeader('X-Request-Id', request.requestId);
  response.on('finish', () => {
    const ms = Math.round(performance.now() - started);
    // The route pattern, never the address: that holds IDs and queries.
    const route = request.route?.path ?? 'unmatched';
    const labels = {
      method: request.method ?? '',
      route,
      status: response.statusCode,
    };
    count('http_requests_total', labels);
    count('http_request_duration_ms_total', { route }, ms);
    log('request', {
      requestId: request.requestId,
      actorId: request.principal?.userId,
      ...labels,
      ms,
    });
  });
  next();
}
