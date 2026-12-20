# ADR-006: Simulated and observed results are different things

Status: Accepted
Date: 2026-12-20

**Context.** A graph simulation looks convincing and is not a measurement.

**Decision.** Scenario results are labelled as modelled and stored apart from evidence. A simulation never marks a relationship verified. Importers cannot set VERIFIED or OBSERVED. Observations are evidence a person records, with its source.

**Consequences.** There is no controlled experiment or runtime ingestion yet, so everything computed by the platform is modelled.

**Revisit when.** experiments or telemetry are added; their results need their own record type.
