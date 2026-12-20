# ADR-005: Deterministic analysis is the source of truth

Status: Accepted
Date: 2026-12-20

**Context.** A finding has to be explained and repeated, or a reviewer cannot act on it.

**Decision.** Findings come only from versioned rules over a published snapshot. Each run records the ruleset version, configuration, snapshot hash and result hash. Any later AI feature is read-only and advisory: it may explain a finding, never create, change or verify one.

**Consequences.** The platform only reports what a rule can show. There is no AI feature yet.

**Revisit when.** an AI feature is proposed.
