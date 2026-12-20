# ADR-002: PostgreSQL is the only store

Status: Accepted
Date: 2026-12-20

**Context.** Versions, findings, evidence, sessions and jobs need transactions and relations between them.

**Decision.** PostgreSQL, through Prisma. Snapshots and finding detail are JSONB; rules that must never be broken (published versions are immutable) are database triggers.

**Consequences.** One thing to run and back up. Triggers live in migrations, which Prisma does not describe in its schema, so generated migrations are read before they are applied.

**Revisit when.** measurements show a workload PostgreSQL does not serve.
