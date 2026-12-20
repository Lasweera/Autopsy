import { ImportError, MAX_BYTES } from './common.js';

const MAX_SPANS = 5000;
const MAX_NAME = 200;

export interface ObservedCall {
  from: string;
  to: string;
  calls: number;
  errors: number;
}

export interface TraceSummary {
  calls: ObservedCall[];
  spans: number;
  /** ISO times of the first and last span, when the spans say. */
  first?: string;
  last?: string;
}

type Item = Record<string, unknown>;
const list = (value: unknown): Item[] =>
  Array.isArray(value)
    ? value.filter((v): v is Item => !!v && typeof v === 'object')
    : [];

/** One string attribute. Every other attribute is ignored and never kept. */
function attribute(of: Item | undefined, ...keys: string[]) {
  for (const key of keys) {
    const found = list(of?.attributes).find((a) => a.key === key);
    const value = (found?.value as Item | undefined)?.stringValue;
    if (typeof value === 'string' && value.trim()) {
      return value.trim().slice(0, MAX_NAME);
    }
  }
  return undefined;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * Reads an OTLP/JSON trace export into who called whom. Only service names,
 * counts and times survive: span names and attributes can hold secrets.
 */
export function parseTraces(content: string): TraceSummary {
  if (Buffer.byteLength(content) > MAX_BYTES) {
    throw new ImportError('FILE_TOO_LARGE', 'The file is over 256 KiB');
  }
  let document: unknown;
  try {
    document = JSON.parse(content);
  } catch {
    throw new ImportError('INVALID_JSON', 'The file is not valid JSON');
  }
  const resources = list((document as Item | null)?.resourceSpans);
  const spans = resources.flatMap((resource) => {
    const service = attribute(resource.resource as Item, 'service.name');
    return list(resource.scopeSpans)
      .flatMap((scope) => list(scope.spans))
      .map((span) => ({ span, service }));
  });
  if (!spans.length) {
    throw new ImportError('NO_SPANS', 'No spans in an OTLP/JSON export');
  }
  if (spans.length > MAX_SPANS) {
    throw new ImportError('TOO_MANY_SPANS', `Over ${MAX_SPANS} spans`);
  }

  const key = (trace: unknown, span: unknown) => `${text(trace)}/${text(span)}`;
  const byId = new Map(
    spans.map((s) => [key(s.span.traceId, s.span.spanId), s]),
  );
  /** Spans whose call is shown by a child in another service. */
  const answered = new Set<object>();
  const calls = new Map<string, ObservedCall>();
  const failed = (span: Item) => {
    const code = (span.status as Item | undefined)?.code;
    return code === 2 || code === 'STATUS_CODE_ERROR';
  };
  const add = (from: string, to: string, span: Item) => {
    const id = JSON.stringify([from, to]);
    const call = calls.get(id) ?? { from, to, calls: 0, errors: 0 };
    call.calls += 1;
    if (failed(span)) call.errors += 1;
    calls.set(id, call);
  };

  for (const { span, service } of spans) {
    if (!span.parentSpanId) continue;
    const parent = byId.get(key(span.traceId, span.parentSpanId));
    if (parent?.service && service && parent.service !== service) {
      add(parent.service, service, span);
      answered.add(parent.span);
    }
  }
  // A call to something that sends no spans of its own, such as a database.
  for (const { span, service } of spans) {
    const outward = [3, 4, 'SPAN_KIND_CLIENT', 'SPAN_KIND_PRODUCER'].includes(
      span.kind as number | string,
    );
    if (!service || !outward || answered.has(span)) continue;
    const peer = attribute(
      span,
      'peer.service',
      'server.address',
      'db.system.name',
      'db.system',
    );
    if (peer && peer !== service) add(service, peer, span);
  }

  const times = spans.flatMap(({ span }) => {
    const nanos = Number(span.startTimeUnixNano);
    const ms = nanos / 1_000_000;
    return ms > 0 && ms < 4_000_000_000_000 ? [ms] : [];
  });
  const iso = (ms: number) => new Date(ms).toISOString();
  return {
    spans: spans.length,
    calls: [...calls.values()].sort(
      (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
    ),
    ...(times.length
      ? {
          first: iso(times.reduce((a, b) => Math.min(a, b))),
          last: iso(times.reduce((a, b) => Math.max(a, b))),
        }
      : {}),
  };
}
