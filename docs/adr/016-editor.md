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

**Details and zones.** Environment and description are node fields; owner and trust zone are node properties, so all are part of the published snapshot. The canvas draws one box around the members of each zone and marks links between different zones. No zone counts as outside all of them.

- A zone box is only a bounding rectangle: it can also enclose components that are not members.
- Zones do not nest, and analysis rules do not read them yet.

**Comparing versions.** The app compares two graphs by stable ID. A component deleted and added again shows as removed and added. Moving boxes is not a change.

**Revisit when** more than one person edits a draft at once: add a batch command with a version check.
