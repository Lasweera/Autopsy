# ADR-007: AI is optional and comes after the core

Status: Accepted
Date: 2026-12-20

**Context.** The blueprint wants local or hybrid AI without paid services or sending architecture data out.

**Decision.** Nothing in the product depends on a model. None is shipped or called. If one is added it is local by default, off unless configured, given only what the user can already read, and its answers cite the records they use.

**Consequences.** No natural-language help for now.

**Revisit when.** the core workflows are stable and someone chooses to install a local model.
