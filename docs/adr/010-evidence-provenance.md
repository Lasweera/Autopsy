# ADR-010: Findings carry their provenance

Status: Accepted
Date: 2026-12-20

**Context.** A finding is only as good as the relationships behind it.

**Decision.** Every node and edge records where it came from, and links carry a verification status and may carry a confidence. A finding lists the links it rests on with their status and source, its assumptions and limitations, and a confidence derived from them.

**Consequences.** Confidence is a stated heuristic, not a probability.

**Revisit when.** runtime evidence can confirm or contradict links automatically.
