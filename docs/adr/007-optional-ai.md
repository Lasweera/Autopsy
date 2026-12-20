# ADR-007: AI is optional and comes after the core

Status: Accepted
Date: 2026-12-20

**Context.** The blueprint wants local or hybrid AI without paid services or sending architecture data out.

**Decision.** Nothing in the product depends on a model, and none is shipped. An explainer calls a local Ollama only when configured: loopback only, given chosen fields of one finding the user can already read, with no tools ([notes](../ai.md)).

**Consequences.** Explanations are prose about one finding, not a checked answer with citations.

**Revisit when.** a hosted model or a wider assistant is wanted.
