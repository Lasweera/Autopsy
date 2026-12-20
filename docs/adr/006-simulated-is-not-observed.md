# ADR-006: Simulated and observed results are different things

Status: Accepted
Date: 2026-12-20

**Context.** A graph simulation looks convincing and is not a measurement.

**Decision.** Scenario results are labelled as modelled and stored apart from evidence. A simulation never marks a relationship verified. Importers cannot set VERIFIED or OBSERVED. Observations are evidence a person records, with its source.

**Consequences.** Uploaded traces become observation evidence ([notes](../trace-evidence.md)). There is no controlled experiment yet.

**Revisit when.** experiments are added; their results need their own record type.
