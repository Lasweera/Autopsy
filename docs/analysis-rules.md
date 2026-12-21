# Analysis rule catalogue

Ruleset `1.4.0`. Every rule reads one published snapshot and is deterministic.
How failure propagates and how confidence is set are in
[ADR-012](adr/012-analysis-semantics.md). A finding is a prompt to check, not a
verdict: no rule says a system is secure or available.

| Rule | Fires when | Severity | Can be wrong when |
| --- | --- | --- | --- |
| `AA-SPOF-001` | Losing a component makes 2 or more unavailable, or 1 and something involved is high or critical | Most critical involved, at least medium | A fallback or redundancy is not modelled |
| `AA-SHARED-001` | 2 or more components depend directly on one | Medium if one is high or critical, else low | Sharing is intended |
| `AA-CYCLE-001` | Components depend on each other | Medium | One link is optional |
| `AA-EVIDENCE-001` | An inferred or unverified link touches a high or critical component | Medium | The link is right but not yet marked |
| `AA-TRUST-001` | A dependency joins two trust zones, or a zone and none | Medium if a high or critical component is involved, else low | The link is already protected |
| `AA-REGION-001` | A synchronous or data-access dependency joins components that declare different `region` properties | Medium if a high or critical component is involved, else low | A cache or retry hides the distance |
| `AA-REGION-002` | Two or more high or critical components declare a region, and it is the same one | High if one is critical, else medium | Another region exists outside the model |
| `AA-EXPOSED-001` | A database, cache, queue, event bus or secret store has published ports or is exposed by a Service | High | A firewall or loopback binding limits it |
| `AA-PATH-001` | An exposed component reaches a store through one or more dependencies; a hypothesis, not a proven attack | High if the store is high or critical, else medium | The links on the way are authorised and checked |
| `AA-EXTERNAL-001` | A high or critical component calls a third party synchronously and has no `RECOVERS_THROUGH` link | Medium | The fallback is in the code |
| `AA-RECOVERY-001` | A high or critical store has no replicas, standby, replication or recovery link | High if critical, else medium | Backups or failover are outside the model |
| `AA-ISOLATED-001` | Components have no relationships at all (one finding for all) | Low | They really stand alone |

Assumption freshness is not a rule, because assumptions are not part of the
snapshot; reports list them with their review dates.

## Project policies

A project's administrators can add rules of their own. Each investigation checks
them and reports breaches as `AA-POLICY-001`, at the severity the policy states:

- a dependency from one component type on another is forbidden;
- components of a type must state a property;
- components of a type need a number of replicas.

A run records the policies it used, so it can be repeated after they change.
Policies are data, not code. They are not applied to scenario simulations.

## Regions

Set a component's `region` property to use the two region rules. In a scenario,
**Whole region** under an outage selects every component that declares it.
