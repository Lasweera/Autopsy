# ADR-017: Evidence ledger and investigation reports

Status: Accepted
Date: 2026-12-20

**Decision.** Evidence records belong to a project and point at a component or relationship by ID. They are retired, never edited or deleted. A relationship can be marked `VERIFIED` only while it has live supporting evidence, and a draft with a verified link lacking it cannot be published. Changing the type of a verified link returns it to `DECLARED`.

Reports are Markdown, generated on request from the stored findings and the ledger as it then stands.

**Limits.**
- "Verified" means a member recorded supporting evidence. The platform does not check the evidence, and any editor can do it.
- Contradicting evidence is listed but does not block verification.
- Retiring evidence does not change published snapshots.
- Sources are stored as text and never fetched. No file uploads.
- The report is not stored, so two copies can differ in the evidence shown.

**Revisit when** a separate reviewer role or signed reports are needed.
