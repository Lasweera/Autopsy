# Docker Compose import

`POST /api/v1/projects/:id/imports` with
`{ "format": "COMPOSE", "fileName": "compose.yaml", "content": "..." }`.
See also the [Kubernetes import](kubernetes-import.md).

The result is a **draft** version and a list of diagnostics. Review the draft,
then publish it. A project that already has a draft must publish or discard it
first. Parser version: `compose-1.0.0`.

## What is imported

| Compose | Becomes |
| --- | --- |
| A service | A node. Its type is guessed from the image name, else `CONTAINER`. |
| `image`, `build`, `ports`, `networks` | Node properties |
| `environment` | Variable **names** only |
| `deploy.replicas` | `replicas` property, which analysis takes into account |
| `depends_on`, `links` | `SYNC_DEPENDENCY`, **`INFERRED`**, confidence 0.5 |
| A named volume a service mounts | An `OTHER` node and a declared `DATA_ACCESS` link |
| Anchors and merge keys (`<<`) | Expanded |

## What is not

- `depends_on` states startup order. It does not prove one service calls
  another, which is why those links are inferred. Change them to `DECLARED`
  once you have checked, and update or clear their confidence.
- Shared networks create no links.
- Criticality is always `MEDIUM`. **Set it before investigating**, or severity
  will be understated and unconfirmed links on important components will not be
  flagged.
- Host mounts, `extends`, `include`, `secrets`, `configs` and other service
  fields are reported as skipped. `env_file` is never read.
- `${VARIABLES}` are not expanded. Their fallback values are dropped.

## Limits and handling

256 KiB, 500 services, 2000 links, 50 alias expansions, 5 seconds and 128 MB in
a separate thread. Nothing is executed or fetched. The file is not stored: only
its name, size, SHA-256, parser version and diagnostics.

A secret written somewhere other than an environment value (an image reference
or a service name, say) would be imported as written.

Try it with [`fixtures/fintech/compose.yaml`](../../fixtures/fintech/compose.yaml).
