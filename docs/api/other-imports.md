# Terraform, OpenAPI and model JSON import

`POST /api/v1/projects/:id/imports` with
`{ "format": "...", "fileName": "...", "content": "..." }`. One file, at most
256 KiB. The result is a draft. Nothing is run, fetched or followed.

## `TERRAFORM` (parser `terraform-1.0.0`)

Reads `resource` blocks of these types:

- AWS: `aws_db_instance`, `aws_rds_cluster`, `aws_dynamodb_table`,
  `aws_elasticache_cluster`, `aws_elasticache_replication_group`,
  `aws_sqs_queue`, `aws_sns_topic`, `aws_msk_cluster`, `aws_kinesis_stream`,
  `aws_lb`, `aws_alb`, `aws_api_gateway_rest_api`, `aws_apigatewayv2_api`,
  `aws_route53_zone`, `aws_instance`, `aws_ecs_cluster`, `aws_eks_cluster`,
  `aws_ecs_service`, `aws_lambda_function`, `aws_secretsmanager_secret`,
  `aws_wafv2_web_acl`, `aws_cognito_user_pool`
- Google: `google_sql_database_instance`, `google_redis_instance`,
  `google_pubsub_topic`, `google_cloud_run_service`, `google_container_cluster`
- Azure: `azurerm_postgresql_flexible_server`, `azurerm_mssql_database`,
  `azurerm_redis_cache`, `azurerm_servicebus_namespace`, `azurerm_key_vault`,
  `azurerm_kubernetes_cluster`

One resource naming another becomes an **inferred** link with confidence 0.5.
The only attribute values kept are literal `count` and `desired_count`
(replicas), `multi_az = true` (standby) and `publicly_accessible = true`
(exposed). Modules, data sources, variables, other resource types, `for_each`
and computed values are not expanded or evaluated. `terraform` is never run.

## `OPENAPI` (parser `openapi-1.0.0`)

One OpenAPI 3 or Swagger 2.0 document, YAML or JSON, becomes one component with
its path and operation counts, server host names, tags and security schemes.
`oauth2` and `openIdConnect` schemes add an identity provider. A description
does not show that the API is deployed or who calls it. `$ref` is not followed.

## `CANONICAL` (parser `canonical-1.0.0`)

```json
{ "schemaVersion": 1, "nodes": [{ "id": "a", "name": "api", "type": "BACKEND" }], "edges": [] }
```

Nodes and edges use the [domain model](../../packages/domain/src/model.ts).
Unknown fields reject the file. IDs are replaced with stable ones, provenance is
replaced, and `VERIFIED` or `OBSERVED` links become `UNVERIFIED`. Descriptions
and properties are **kept as written**, so check the file for secrets.

Samples are in [`fixtures/fintech`](../../fixtures/fintech).
