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

## `AWS` (parser `aws-1.0.0`)

Cloud discovery without credentials: you run the AWS CLI yourself and import
what it printed. Nothing here calls AWS. Merge the outputs into one JSON object
(or list them in an array):

```powershell
$all = @{}
aws ec2 describe-instances | ConvertFrom-Json | ForEach-Object { $all.Reservations = $_.Reservations }
aws rds describe-db-instances | ConvertFrom-Json | ForEach-Object { $all.DBInstances = $_.DBInstances }
$all | ConvertTo-Json -Depth 10 > aws.json
```

Read: `Reservations` (EC2, terminated ones skipped), `DBInstances`,
`LoadBalancers` (elbv2), `Functions` (Lambda), `CacheClusters` and `Buckets`.
Each becomes a component with its `region`, and databases and load balancers
that are public get `exposedBy`, so the exposure rules apply. A multi-AZ
database declares two replicas. A listing shows what exists, not who calls
whom, so there are no relationships: add them, then run drift against a
published version to see what changed in the account.
