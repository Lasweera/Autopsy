# Architecture Autopsy

An engineering investigation workbench: model a system's architecture, find
structural risks with deterministic rules, and keep the evidence behind them.

![Findings for the sample project](docs/images/finding.png)

| Home | Graph |
| --- | --- |
| ![Projects and recent investigations](docs/images/home.png) | ![The sample architecture](docs/images/graph.png) |

**Status:** in the web app you can sign in, import a Docker Compose, Kubernetes, Terraform, OpenAPI or model JSON file,
review the draft, publish it, run an investigation and read the findings and
failure impact paths, also highlighted on a graph of the architecture.
Drafts can be edited on the canvas, with search, an overview map and trust
zones, and versions can be compared ([notes](docs/adr/016-editor.md)). You can
record evidence against components and relationships and export an
investigation report ([notes](docs/adr/017-evidence-and-reports.md)), and try
what-if scenarios on a published version. Assumptions and decisions are tracked
per project ([notes](docs/adr/018-assumptions-and-decisions.md)), a decision can
be reviewed against what has changed since, and a project can state its own
policy rules.

Traces can support modelled dependencies, uploaded or sent by an exporter with a
token ([notes](docs/trace-evidence.md)). A version can be compared with a
published one for drift, regions and declared availability figures feed two
rules and an estimate ([rules](docs/analysis-rules.md)), AWS CLI output imports
as an inventory ([notes](docs/api/other-imports.md)), saved reports download as
PDF, and forgotten passwords can be reset by mailed code ([setup](docs/runbook.md)).
A local model can explain findings if you
configure one ([notes](docs/ai.md)).

**Experiments:** off by default; measure one dependency on stand-in services ([how](docs/experiments.md), [design](docs/experiments-design.md)).

**Licence:** [MIT](LICENSE). **Security:** [how to report a problem](SECURITY.md).

It is built to run on your own machine; see the
[threat model](docs/threat-model.md) for what is missing before hosting.

## Requirements

Node.js 24, Flutter 3.44, Docker.

## Setup

Copy the environment file, then replace both `replace_me` values with the same
password (skip if `.env` already exists):

```powershell
Copy-Item .env.example .env
```

```powershell
npm ci
```

```powershell
npm run db:up
```

```powershell
npm run db:generate
```

```powershell
npm run db:deploy
```

## Run

API on <http://127.0.0.1:3100/api/v1>:

```powershell
npm run start:dev
```

Web app on <http://localhost:5200>, in a second terminal:

```powershell
cd apps/frontend; flutter run -d chrome --web-port 5200
```

The API accepts browser requests only from `WEB_ORIGIN`, so keep port 5200.

| Endpoint | Meaning |
| --- | --- |
| `GET /api/v1/health` | The process is up |
| `GET /api/v1/health/ready` | The database is reachable and migrated |

## Try it

Create an account, create a project, choose **Import Compose file**, then **Use
the sample**. Set `ledger-db` to Critical, publish, and run an investigation.
Reloading the page signs you out.

## API

The full list with request schemas is [openapi.json](docs/api/openapi.json),
generated from the code. All paths start with `/api/v1`. Send `Authorization: Bearer <token>` on
everything except health, register and login.

| Area | Endpoints |
| --- | --- |
| Sign-in | `POST /auth/register`, `/auth/login`, `/auth/logout`, `/auth/logout-all`, `/auth/password` |
| Workspaces | `GET`, `POST /workspaces`; `PATCH /workspaces/:id`; `GET /workspaces/:id/activity`; `GET /alerts` |
| Projects | `GET`, `POST /projects`; `GET`, `PATCH /projects/:id` |
| Versions | `GET`, `POST /projects/:id/versions`; `DELETE /versions/:id` |
| Graph | `GET /versions/:id/graph`, `/diagnostics`; `POST /versions/:id/publish` |
| Nodes | `POST /versions/:id/nodes`; `PATCH`, `DELETE /versions/:id/nodes/:nodeId` |
| Edges | `POST /versions/:id/edges`; `PATCH`, `DELETE /versions/:id/edges/:edgeId` |
| Jobs | `POST /versions/:id/investigation-jobs`, `GET /jobs/:id`, `POST /jobs/:id/cancel`, `GET /jobs/:id/events` (server-sent events) |
| Members | `GET/POST /workspaces/:id/members`, `PATCH/DELETE /workspaces/:id/members/:userId` |
| Import | `POST /projects/:id/imports`, `GET /imports/:id` (what is imported from [Compose](docs/api/compose-import.md) and [Kubernetes](docs/api/kubernetes-import.md), [Terraform, OpenAPI and model JSON](docs/api/other-imports.md)) |
| Investigations | `POST /versions/:id/investigations`; `GET /investigations/:id`, `/findings` |
| Scenarios | `GET`, `POST /versions/:id/scenarios`; `POST /scenarios/:id/simulations`, `/draft`; `GET /simulations/:id`, `/report` ([model](docs/adr/015-scenario-model.md)) |
| Evidence | `GET`, `POST /versions/:id/evidence`; `GET /projects/:id/evidence`; `POST /evidence/:id/retire` |
| Assumptions | `GET /projects/:id/assumptions`; `POST /versions/:id/assumptions`; `PATCH /assumptions/:id` |
| Decisions | `GET`, `POST /projects/:id/decisions`; `PATCH /decisions/:id`; `GET /decisions/:id/report`; `GET /decisions/:id/replay`; `GET`, `POST /decisions/:id/replays` |
| Traces | `POST /versions/:id/trace-evidence` |
| AI | `GET /ai/status`, `POST /investigations/:id/explanations` |
| Saved reports | `GET`, `POST /projects/:id/saved-reports`; `GET /reports/:id` |
| Policies | `GET`, `POST /projects/:id/policies`; `DELETE /projects/:id/policies/:policyId` |
| Investigation report | `GET /investigations/:id/report` |
| Failure impact | `GET /versions/:id/impact?nodeId=` |

How findings are decided: [rules](docs/analysis-rules.md) and
[ADR-012](docs/adr/012-analysis-semantics.md). Importers are compared in
[importers.md](docs/api/importers.md).

## Checks

`npm run format:check`, `lint`, `typecheck`, `test`, `test:e2e` (needs the
database; it uses a separate `_test` database) and `build`. `npm run measure`
times the engines ([results](docs/performance.md)). In `apps/frontend`: `flutter analyze` and `flutter test`.

[Architecture](docs/architecture.md), [demo path](docs/demo.md),
[known limitations](docs/limitations.md) and [cost](docs/cost.md).

Operating it, backup and restore: [runbook](docs/runbook.md). Decisions:
[docs/adr](docs/adr).

See [docs/development](docs/development/conventions.md) for layout and
boundaries.
