# ADR-008: Experiments need isolation that does not exist yet

Status: Accepted, amended by [ADR-019](019-experiments-on-stand-ins.md)
Date: 2026-12-20

**Context.** Running containers from a user's model is running untrusted input.

**Decision.** No experiment can be run: the module is empty. Before one is added it needs predefined templates only, a disposable VM or separate Docker daemon, no privileged containers, no host mounts or Docker socket, no outbound network, resource and time limits, approval, and an audit record.

**Consequences.** Recovery behaviour can only be modelled.

**Revisit when.** a safety review of a concrete sandbox design has been done.
