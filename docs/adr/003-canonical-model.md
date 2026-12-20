# ADR-003: Canonical model independent of Prisma and the UI

Status: Accepted
Date: 2026-12-20

**Context.** Editor, importers, analysis and reports must agree on what an architecture is.

**Decision.** `@autopsy/domain` defines nodes, edges, validation and hashing. Database rows are mapped to it in the architecture mapper.

**Options considered.** Using Prisma types everywhere (ties the model to the schema).

**Consequences.** Some mapping code. Schema changes do not ripple into analysis.

**Choices made here.**

- Node IDs stay the same across versions, so versions can be compared. The database key is `(versionId, id)`, and routes are nested: `/versions/:versionId/nodes/:nodeId`, not the blueprint's `/nodes/:id`.
- People may set only `DECLARED`, `INFERRED` or `UNVERIFIED`. `OBSERVED` and `VERIFIED` need recorded evidence, which does not exist yet.

**Revisit when** the first importer needs something the model cannot hold.
