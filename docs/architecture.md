# Architecture overview

```mermaid
flowchart LR
  web[Flutter web app] -->|HTTPS JSON, bearer session| api[NestJS API]
  api --> db[(PostgreSQL)]
  api --> parser[Parser thread]
  worker[Job worker] --> db
  api -. optional, loopback .-> ollama[Local Ollama]
```

One modular monolith. The worker is the same code, inside the API or alone.

| Layer | Depends on | Holds |
| --- | --- | --- |
| `packages/domain` | nothing | Canonical model, validation, snapshot hash |
| `packages/analysis-engine` | domain | Rules, simulation, policies, replay, reports |
| `packages/import-engine` | domain | Parsers |
| `apps/backend` | all three | Access, persistence, audit, jobs |
| `apps/frontend` | the API only | Screens |

## Data flow

1. A file is parsed, without running it, into a **draft** graph with provenance.
2. A person reviews and edits the draft, then publishes it. A published version
   cannot change: the database refuses.
3. An investigation reads one snapshot and writes findings, with the ruleset,
   configuration and hashes that repeat it.
4. Evidence, assumptions and decisions are kept beside versions, by the stable IDs
   of components and links.

Module boundaries: [conventions](development/conventions.md). Choices:
[decision records](adr).
