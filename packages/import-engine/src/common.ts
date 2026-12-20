import { createHash } from 'node:crypto';
import type { ArchitectureGraph, NodeType } from '@autopsy/domain';
import { LineCounter, parseAllDocuments } from 'yaml';

export const MAX_BYTES = 256 * 1024;
export const MAX_EDGES = 2000;
const MAX_DIAGNOSTICS = 500;
const MAX_DOCUMENTS = 1000;

export interface ImportDiagnostic {
  /** SKIPPED: not modelled. AMBIGUOUS: check it. INVALID: left out as wrong. */
  kind: 'SKIPPED' | 'AMBIGUOUS' | 'INVALID';
  code: string;
  message: string;
  /** Where in the file, for example `services.api.depends_on`. */
  locator: string;
}

export interface ImportResult {
  graph: ArchitectureGraph;
  diagnostics: ImportDiagnostic[];
}

export interface ImportOptions {
  /** Keeps IDs equal when the same project imports the same names again. */
  namespace: string;
  fileName: string;
  extractedAt: string;
}

/** The whole file was rejected. The message never quotes its content. */
export class ImportError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type Yaml = Map<unknown, unknown>;
export const isMap = (value: unknown): value is Yaml => value instanceof Map;

/** Guesses from the image name. Each guess is reported for review. */
const IMAGE_TYPES: [RegExp, NodeType][] = [
  [/^(postgres|postgis|mysql|mariadb|mongo|mssql|cassandra)/, 'DATABASE'],
  [/^(redis|valkey|memcached)/, 'CACHE'],
  [/^(rabbitmq|activemq|nats)/, 'MESSAGE_QUEUE'],
  [/^(kafka|cp-kafka|redpanda|pulsar)/, 'EVENT_BUS'],
  [/^(nginx|traefik|haproxy|envoy|kong|caddy)/, 'GATEWAY'],
  [/^(keycloak|dex|authentik)/, 'IDENTITY_PROVIDER'],
  [/^vault/, 'SECRET_STORE'],
];

export function guessType(image: string | undefined): NodeType | undefined {
  const repository = image?.split('@')[0].split('/').pop()?.toLowerCase();
  return IMAGE_TYPES.find(([re]) => re.test(repository ?? ''))?.[1];
}

export function diagnosticsList() {
  const diagnostics: ImportDiagnostic[] = [];
  const note = (
    kind: ImportDiagnostic['kind'],
    code: string,
    locator: string,
    message: string,
  ) => {
    if (diagnostics.length < MAX_DIAGNOSTICS) {
      diagnostics.push({ kind, code, locator: clip(locator), message });
    }
  };
  return { diagnostics, note };
}

/** Every YAML document of the file, with maps kept as `Map`. */
export function loadYaml(source: string): unknown[] {
  if (Buffer.byteLength(source) > MAX_BYTES) {
    throw new ImportError('FILE_TOO_LARGE', 'The file is over 256 KiB');
  }
  const lineCounter = new LineCounter();
  try {
    const parsed = parseAllDocuments(source, { merge: true, lineCounter });
    const documents = Array.isArray(parsed) ? parsed : [];
    if (documents.length > MAX_DOCUMENTS) {
      throw new ImportError(
        'TOO_MANY_DOCUMENTS',
        `At most ${MAX_DOCUMENTS} YAML documents can be imported`,
      );
    }
    return documents.map((document) => {
      const [error] = document.errors;
      if (error) {
        // The library's message quotes the source, which may hold secrets.
        const { line, col } = lineCounter.linePos(error.pos[0]);
        throw new ImportError(
          'INVALID_YAML',
          `Not valid YAML (${error.code}) at line ${line}, column ${col}`,
        );
      }
      return document.toJS({ mapAsMap: true, maxAliasCount: 50 }) as unknown;
    });
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError(
      'INVALID_YAML',
      'The YAML is too deeply nested or expands too many aliases',
    );
  }
}

export const clip = (value: string, max = 500) => value.slice(0, max);
export const text = (value: unknown) =>
  typeof value === 'string' ? value : undefined;
export const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

/** `${NAME:-fallback}` keeps the name only: a fallback can be a secret. */
export const redact = (value: string) =>
  value.replace(/\$\{([A-Za-z_]\w*)[^}]*\}?/g, '${$1}');

/** A UUID derived from the input, so it does not change between imports. */
export function stableId(input: string): string {
  const h = createHash('sha256').update(input).digest('hex');
  const variant = ((parseInt(h[16], 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
