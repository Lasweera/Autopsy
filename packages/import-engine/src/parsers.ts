import { AWS_PARSER_VERSION, parseAws } from './aws.js';
import { CANONICAL_PARSER_VERSION, parseCanonical } from './canonical.js';
import { parseCompose, PARSER_VERSION } from './compose.js';
import { KUBERNETES_PARSER_VERSION, parseKubernetes } from './kubernetes.js';
import { OPENAPI_PARSER_VERSION, parseOpenApi } from './openapi.js';
import { parseTerraform, TERRAFORM_PARSER_VERSION } from './terraform.js';

export const IMPORT_FORMATS = [
  'COMPOSE',
  'KUBERNETES',
  'TERRAFORM',
  'OPENAPI',
  'AWS',
  'CANONICAL',
] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

export const IMPORTERS = {
  COMPOSE: { parse: parseCompose, version: PARSER_VERSION },
  KUBERNETES: { parse: parseKubernetes, version: KUBERNETES_PARSER_VERSION },
  TERRAFORM: { parse: parseTerraform, version: TERRAFORM_PARSER_VERSION },
  OPENAPI: { parse: parseOpenApi, version: OPENAPI_PARSER_VERSION },
  AWS: { parse: parseAws, version: AWS_PARSER_VERSION },
  CANONICAL: { parse: parseCanonical, version: CANONICAL_PARSER_VERSION },
} satisfies Record<ImportFormat, unknown>;
