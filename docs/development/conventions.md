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

## Dependencies

`npm run audit` must report nothing; CI runs it on each push and weekly. The
`overrides` in `package.json` lift two packages that the Prisma and Nest
command-line tools pin to vulnerable versions (`effect`, `minimatch`). Remove
an override once the tool itself ships the fix. See the
[threat model](../threat-model.md).
