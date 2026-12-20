import { graphBuilder } from './build.js';
import {
  clip,
  diagnosticsList,
  ImportError,
  isMap,
  list,
  loadYaml,
  text,
  type ImportOptions,
  type ImportResult,
  type Yaml,
} from './common.js';

export const OPENAPI_PARSER_VERSION = 'openapi-1.0.0';

const METHODS = new Set([
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
]);

const map = (value: unknown): Yaml => (isMap(value) ? value : new Map());

/** The host only: a server URL can carry credentials or a key. */
function host(url: unknown) {
  try {
    return new URL(String(url)).host || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads one OpenAPI 3 or Swagger 2 description as a single component. A
 * description does not show that the API is deployed or who calls it, and no
 * `$ref` or URL is followed.
 */
export function parseOpenApi(
  source: string,
  options: ImportOptions,
): ImportResult {
  const [root, ...others] = loadYaml(source);
  const document = map(root);
  const version = String(
    document.get('openapi') ?? document.get('swagger') ?? '',
  );
  if (others.length || !/^(3\.|2\.0)/.test(version)) {
    throw new ImportError(
      'NOT_OPENAPI',
      'This is not an OpenAPI 3 or Swagger 2.0 description',
    );
  }
  const title = text(map(document.get('info')).get('title'))?.trim();
  if (!title) {
    throw new ImportError('NOT_OPENAPI', 'The description has no info.title');
  }

  const { diagnostics, note } = diagnosticsList();
  const build = graphBuilder(options, OPENAPI_PARSER_VERSION);

  const paths = [...map(document.get('paths'))];
  const operations = paths.flatMap(([, item]) =>
    [...map(item).keys()].filter((key) => METHODS.has(String(key))),
  );
  const hosts = [
    ...list(document.get('servers')).map((s) => host(map(s).get('url'))),
    text(document.get('host')),
  ].filter(Boolean);
  const tags = list(document.get('tags')).flatMap(
    (t) => text(map(t).get('name')) ?? [],
  );
  const components = map(document.get('components'));
  const schemes = [
    ...map(
      components.get('securitySchemes') ?? document.get('securityDefinitions'),
    ),
  ].map(([name, scheme]) => ({
    name: clip(String(name), 100),
    type: clip(text(map(scheme).get('type')) ?? 'unknown', 30),
  }));

  const api = build.node(
    'api',
    {
      externalId: 'api',
      name: clip(title, 200),
      type: 'BACKEND',
      criticality: 'MEDIUM',
      properties: {
        paths: paths.length,
        operations: operations.length,
        ...(hosts.length
          ? { serverHosts: clip([...new Set(hosts)].join(', ')) }
          : {}),
        ...(tags.length ? { apiTags: clip(tags.join(', ')) } : {}),
        ...(schemes.length
          ? {
              securitySchemes: clip(
                schemes.map((s) => `${s.name} (${s.type})`).join(', '),
              ),
            }
          : {}),
      },
      tags: ['openapi'],
    },
    'info',
    'Type and criticality are defaults, not from the file',
  );

  for (const { name, type } of schemes) {
    if (type !== 'oauth2' && type !== 'openIdConnect') continue;
    const at = `securitySchemes.${name}`;
    const provider = build.node(
      `scheme\n${name}`,
      {
        externalId: name,
        name: `identity provider (${name})`,
        type: 'IDENTITY_PROVIDER',
        criticality: 'MEDIUM',
        properties: { scheme: type },
        tags: ['openapi'],
      },
      at,
    );
    build.link(
      name,
      {
        sourceNodeId: api.id,
        targetNodeId: provider.id,
        type: 'AUTHENTICATES_WITH',
        direction: 'DIRECTED',
        properties: {},
        verificationStatus: 'DECLARED',
      },
      at,
    );
  }
  if (!schemes.length) {
    note(
      'AMBIGUOUS',
      'NO_SECURITY_SCHEME',
      'components',
      'No security scheme is declared. That does not show the API is open',
    );
  }
  note(
    'AMBIGUOUS',
    'INTERFACE_ONLY',
    'paths',
    'A description shows an interface, not a deployment or its callers. Add those links',
  );

  return { graph: build.graph(), diagnostics };
}
