import type { NodeType, Properties } from '@autopsy/domain';
import { graphBuilder } from './build.js';
import {
  clip,
  diagnosticsList,
  ImportError,
  MAX_BYTES,
  type ImportOptions,
  type ImportResult,
} from './common.js';
import { literal, parseBlocks, references, type Block } from './hcl.js';

export const TERRAFORM_PARSER_VERSION = 'terraform-1.0.0';

/** The resource types that are read. Everything else is reported. */
export const TERRAFORM_TYPES: Record<string, NodeType> = {
  aws_db_instance: 'DATABASE',
  aws_rds_cluster: 'DATABASE',
  aws_dynamodb_table: 'DATABASE',
  aws_elasticache_cluster: 'CACHE',
  aws_elasticache_replication_group: 'CACHE',
  aws_sqs_queue: 'MESSAGE_QUEUE',
  aws_sns_topic: 'EVENT_BUS',
  aws_msk_cluster: 'EVENT_BUS',
  aws_kinesis_stream: 'EVENT_BUS',
  aws_lb: 'LOAD_BALANCER',
  aws_alb: 'LOAD_BALANCER',
  aws_api_gateway_rest_api: 'GATEWAY',
  aws_apigatewayv2_api: 'GATEWAY',
  aws_route53_zone: 'DNS',
  aws_instance: 'SERVER',
  aws_ecs_cluster: 'CLUSTER',
  aws_eks_cluster: 'CLUSTER',
  aws_ecs_service: 'MICROSERVICE',
  aws_lambda_function: 'MICROSERVICE',
  aws_secretsmanager_secret: 'SECRET_STORE',
  aws_wafv2_web_acl: 'FIREWALL',
  aws_cognito_user_pool: 'IDENTITY_PROVIDER',
  google_sql_database_instance: 'DATABASE',
  google_redis_instance: 'CACHE',
  google_pubsub_topic: 'EVENT_BUS',
  google_cloud_run_service: 'MICROSERVICE',
  google_container_cluster: 'CLUSTER',
  azurerm_postgresql_flexible_server: 'DATABASE',
  azurerm_mssql_database: 'DATABASE',
  azurerm_redis_cache: 'CACHE',
  azurerm_servicebus_namespace: 'MESSAGE_QUEUE',
  azurerm_key_vault: 'SECRET_STORE',
  azurerm_kubernetes_cluster: 'CLUSTER',
};

const DATA = new Set<NodeType>(['DATABASE', 'CACHE']);

/**
 * Reads one `.tf` file as text. Terraform is never run, no provider or module
 * is loaded, and only the few attributes below are kept: never other values.
 */
export function parseTerraform(
  source: string,
  options: ImportOptions,
): ImportResult {
  if (Buffer.byteLength(source) > MAX_BYTES) {
    throw new ImportError('FILE_TOO_LARGE', 'The file is over 256 KiB');
  }
  const { diagnostics, note } = diagnosticsList();
  const build = graphBuilder(options, TERRAFORM_PARSER_VERSION);
  const found = new Map<string, { id: string; type: NodeType; block: Block }>();

  for (const block of parseBlocks(source)) {
    const [type, name] = block.labels;
    const at = `line ${block.line}`;
    if (block.type === 'module') {
      note('SKIPPED', 'MODULE', at, 'Modules are not expanded');
      continue;
    }
    if (block.type !== 'resource' || !type || !name) continue;
    const nodeType = Object.hasOwn(TERRAFORM_TYPES, type)
      ? TERRAFORM_TYPES[type]
      : undefined;
    if (!nodeType) {
      note(
        'SKIPPED',
        'UNSUPPORTED_RESOURCE',
        `${at} ${type}`,
        'This resource type is not imported',
      );
      continue;
    }
    const address = `${type}.${name}`;
    if (found.has(address)) {
      note('INVALID', 'DUPLICATE_RESOURCE', at, 'Declared more than once');
      continue;
    }
    const properties: Properties = { resourceType: type };
    for (const attribute of ['desired_count', 'count']) {
      const copies = Number(literal(block, attribute));
      if (Number.isInteger(copies) && copies > 0) properties.replicas = copies;
    }
    if (literal(block, 'multi_az') === 'true') properties.standby = true;
    if (literal(block, 'publicly_accessible') === 'true') {
      properties.exposedBy = 'publicly_accessible';
    }
    const node = build.node(
      address,
      {
        externalId: clip(address, 200),
        name: clip(name, 200),
        type: nodeType,
        criticality: 'MEDIUM',
        properties,
        tags: ['terraform'],
      },
      at,
      'Criticality is a default, not from the file',
    );
    found.set(address, { id: node.id, type: nodeType, block });
  }
  if (!found.size) {
    throw new ImportError(
      'NO_RESOURCES',
      'The file declares no supported Terraform resource',
    );
  }

  for (const [address, from] of found) {
    for (const reference of references(from.block)) {
      const to = found.get(reference);
      if (!to || to.id === from.id) continue;
      build.link(
        `${address}\n${reference}`,
        {
          sourceNodeId: from.id,
          targetNodeId: to.id,
          type: DATA.has(to.type) ? 'DATA_ACCESS' : 'SYNC_DEPENDENCY',
          direction: 'DIRECTED',
          properties: {},
          verificationStatus: 'INFERRED',
          confidence: {
            value: 0.5,
            reason: 'A configuration reference is not proof of traffic',
          },
        },
        `line ${from.block.line}`,
      );
    }
  }
  return { graph: build.graph(), diagnostics };
}
