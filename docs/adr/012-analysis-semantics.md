# ADR-012: Analysis semantics

Status: Accepted
Date: 2026-12-20

**Context.** Findings must be deterministic and explain themselves.

**Decision.** `@autopsy/analysis-engine` holds both traversal and rules (one package, not the blueprint's separate graph engine, until something else needs traversal alone). Investigations run on published versions only and are never updated.

**What propagates a failure.** "Source needs target": `SYNC_DEPENDENCY`, `ASYNC_DEPENDENCY`, `DATA_ACCESS`, `HOSTED_ON`, `AUTHENTICATES_WITH`, `AUTHORIZED_BY`. A path with an asynchronous link is `DEGRADED`, otherwise `UNAVAILABLE`. A workload with two or more hosts survives losing one. Routing, network, replication, shared-resource, trust and recovery links do not propagate.

**Rules.**

| Rule | Fires when | Severity |
| --- | --- | --- |
| `AA-SPOF-001` | Failure makes 2+ components unavailable, or 1 and something involved is high or critical | Most critical component involved, at least medium |
| `AA-SHARED-001` | 2+ direct dependants | Medium if one is high or critical, else low |
| `AA-CYCLE-001` | Components depend on each other | Medium |
| `AA-EVIDENCE-001` | Inferred or unverified link touching a high or critical component | Medium |

Ruleset 1.3.0 added attack-path hypotheses; 1.2.0 added rules for trust boundaries, exposure, third parties, recovery and unlinked components: see the [rule catalogue](../analysis-rules.md).

**Confidence.** The least supported relationship used: its stated value, else verified or observed 0.9, declared 0.7, inferred 0.4, unverified 0.2. Halved for a single-point-of-failure candidate that declares `replicas` above 1. These numbers are judgement calls, not measurements.

**Known false positives.** Unmodelled fallbacks; redundancy expressed any other way than two hosts or `replicas`.

**Known false negatives.** A load balancer or gateway modelled only with `ROUTES_TO`.

**Also.** Evidence here means the relationship's own status and provenance. Change any rule and raise `RULESET_VERSION`.
