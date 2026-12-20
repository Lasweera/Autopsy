# ADR-016: Editing drafts on the canvas

Status: Accepted
Date: 2026-12-20

**Context.** Drafts need to be built and corrected visually, without weakening version immutability.

**Decision.** The graph view edits drafts and only drafts. Each action is sent at once through the existing draft commands. Undo and redo replay the reverse commands and keep the same identifiers.

Canvas positions are stored per project in `ProjectLayout`, apart from the architecture: moving a box changes no snapshot or hash. Node IDs are stable across versions, so one layout serves them all.

**Limits.**
- Undo history lasts only while the editor is open.
- Deleting or undoing takes several requests, not one transaction. A failure part-way can leave a partial result; the editor then reloads and clears its history.
- Restoring a deleted element records it as manual: the original import provenance is lost.
- Concurrent editors are not merged. The last change wins.

**Revisit when** more than one person edits a draft at once: add a batch command with a version check.
