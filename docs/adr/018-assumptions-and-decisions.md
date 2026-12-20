# ADR-018: Assumptions and decision records

Status: Accepted
Date: 2026-12-20

**Decision.** An assumption has a statement, reason, owner, confidence, review date and status (open, confirmed, rejected), and names the elements it is about. The claim is fixed; only status and review date change. A decision has a context, choice, options not taken, consequences, review condition and cited evidence and assumptions. It starts as proposed, becomes accepted or rejected, and an accepted one can only be superseded by another accepted one. Neither is deleted.

**Limits.**
- Any editor can accept a decision or confirm an assumption; there is no reviewer role.
- "Owner" is free text, not an account.
- Nothing reminds anyone: an overdue assumption is flagged when viewed or reported.
- The web app attaches an assumption to one element; the API accepts up to 20.
- Element names are copied when an assumption is recorded and are not updated.
- Decision replay is not built.
- Assumptions do not change analysis results. Reports show them as they stand when generated.

**Revisit when** reviews need a second person or reminders.
