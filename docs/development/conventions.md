# Conventions and boundaries

## Layout

| Path | Contents |
| --- | --- |
| `apps/backend` | NestJS API. `src/modules/*` are the module boundaries from blueprint 8.2 (those not yet built are empty). |
| `apps/frontend` | Flutter Web, organised by feature under `lib/features`. |
| `packages/domain` | Canonical model, validation and snapshot hashing. |
| `packages/import-engine` | Compose parser and mapping. |
| `packages/analysis-engine` | Graph traversal, failure impact and finding rules. |

## Boundaries

- Controllers call application services; services call domain operations and
  repository interfaces.
- Domain packages never import NestJS, Prisma, Flutter or infrastructure code.
- Prisma stays behind repositories. Its models are not the domain model.
  Architecture and identity use repositories; projects, workspaces, access,
  audit and readiness still query Prisma directly.
- Every project resource is checked for workspace membership on the server.
- Imported files are data. They are never executed.

## Git

- `main` is always passing. Work on `feat/AA-NNN-short-name` or
  `fix/...` branches.
- Commit messages: `type(scope): summary` (`feat`, `fix`, `docs`, `test`,
  `chore`).
- Commit lockfiles. Never commit `.env`.
- Never edit an applied migration; add a new one.

## Known dependency advisories (2026-12-20)

`npm audit` reports 3 high and 2 low, all reached through the Prisma and Nest
command-line tools (`effect`, `minimatch`). The offered fix for Prisma is a
downgrade to 6.x, so it is not applied. Recheck when upgrading either tool.
