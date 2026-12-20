import { parseTraces } from './traces.js';

const attr = (key: string, stringValue: string) => ({
  key,
  value: { stringValue },
});
const service = (name: string, spans: object[]) => ({
  resource: { attributes: [attr('service.name', name)] },
  scopeSpans: [{ spans }],
});
const span = (spanId: string, extra: object = {}) => ({
  traceId: 't',
  spanId,
  startTimeUnixNano: '1767225600000000000',
  ...extra,
});

describe('OTLP trace summary', () => {
  it('counts calls between services and to silent peers', () => {
    const summary = parseTraces(
      JSON.stringify({
        resourceSpans: [
          service('web', [span('a', { kind: 3 })]),
          service('api', [
            span('b', { parentSpanId: 'a', status: { code: 2 } }),
            span('c', {
              parentSpanId: 'b',
              kind: 'SPAN_KIND_CLIENT',
              attributes: [
                attr('db.system', 'postgresql'),
                attr('db.statement', "SELECT 'secret-value'"),
              ],
            }),
          ]),
        ],
      }),
    );
    expect(summary.calls).toEqual([
      { from: 'api', to: 'postgresql', calls: 1, errors: 0 },
      { from: 'web', to: 'api', calls: 1, errors: 1 },
    ]);
    expect(summary.first).toBe('2026-01-01T00:00:00.000Z');
    expect(JSON.stringify(summary)).not.toContain('secret-value');
  });

  it.each(['nonsense', '{}', 'null', '{"resourceSpans":[1]}'])(
    'refuses %s in its own words',
    (content) => {
      expect(() => parseTraces(content)).toThrow(/valid JSON|No spans/);
    },
  );
});
