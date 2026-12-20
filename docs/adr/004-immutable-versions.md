# ADR-004: Immutable architecture versions

Status: Accepted
Date: 2026-12-20

**Context.** An investigation must be reproducible against exactly what it analysed.

**Decision.** A project has at most one draft. Publishing validates it, stores a canonical JSON snapshot and its SHA-256, and numbers it. Changes start a new draft from a published version.

**Enforcement.** The API locks the version row during edits and publication, and database triggers reject writes to a published version, its nodes or its edges.

**Options considered.** API checks only (a bug or a script could rewrite history).

**Consequences.** Published projects cannot be hard-deleted; they are archived. A retention or erasure feature will need a deliberate migration.

**Limit.** The triggers stop accidents, not a database owner, who can disable them.

**Revisit when** retention and deletion rules are defined.
