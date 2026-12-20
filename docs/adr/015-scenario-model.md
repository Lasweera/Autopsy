# ADR-015: Scenario and simulation model (ruleset 1.1.0)

Status: Accepted
Date: 2026-12-20

**Context.** Engineers need to compare a proposed change with what exists, without altering it or overstating what a graph can predict.

**Decision.** A scenario is a list of explicit changes plus one failure, over a published version. The same failure is run on the baseline and on a changed copy, and both are analysed. Every result is labelled `SIMULATED`. Runs are stored and never updated. Accepting a scenario creates a draft.

| Change | Effect |
| --- | --- |
| Remove component / link | Removed from the copy |
| Set replicas | Lowers confidence in a single-point-of-failure finding. Does not stop an outage. |
| Add standby | Sets the `standby` property: that component's own failure no longer propagates |

| Failure | Model |
| --- | --- |
| Outage | Union of failure impact. A workload that loses all its hosts fails too. |
| Latency | Travels back along synchronous paths. Compared with each link's `timeoutMs`. |
| Queue backlog | `(arrival − processing) × duration`, constant rates |
| None | Structural comparison only |

An unavailable external API is modelled as an outage of its component.

**Assumption to watch.** A standby is taken to work completely and share no failure cause. It is a claim by the person adding it, and it removes findings. The result says so.

**Not modelled.** Retries, capacity, partial outages, failover time, probability.

**Limits.** Scenario results are highlighted on the baseline diagram, so removed items still appear there. `timeoutMs` can only be set through the API.

**Revisit when** runtime evidence or experiments can check these assumptions.
