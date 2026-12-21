# Controlled experiments: sandbox design

Status: **built** as decided in [ADR-019](adr/019-experiments-on-stand-ins.md); how to run it is in [experiments.md](experiments.md). Answers to the open questions: (1) yes, worth it, labelled as testing the pattern only; (2) not met on a laptop, the runner uses whichever Docker it is started on, and a spare machine or VM is advised; (3) a lone member may self-approve, recorded, otherwise a different administrator.

## Purpose

Check one modelled claim by measurement, for example "payments keeps answering
when the cache stops", and record the result as an observation.

## The main decision

The model comes from user files, so experiments never run the user's images,
commands or configuration. They run **our** stand-in services, shaped like the
relevant part of the graph. The result tests the dependency pattern (timeouts,
retries, fallbacks as declared), **not the user's software**, and must say so.

## Templates

A fixed list, reviewed in the repository. First: stop a dependency; add latency
to a link. Parameters are numbers within stated limits, never strings that reach
a command.

## Isolation

| Control | Setting |
| --- | --- |
| Where | A separate VM or dedicated Docker daemon, not the host's |
| Images | Our own, pinned by digest, built ahead |
| Privileges | Non-root, all capabilities dropped, `no-new-privileges`, default seccomp |
| Filesystem | Read-only root; no host mounts; never the Docker socket |
| Network | One `internal` network per run; no outbound traffic |
| Limits | 8 containers, 0.5 CPU and 256 MiB each, 100 processes, 5 minutes |
| Cleanup | Removed after every run, and by a sweep for leftovers |

## Flow

Draft, then approval by an administrator who is not the requester, then a queued
job in a separate runner process. The API never talks to Docker. The runner has
no database credentials beyond its job and result. Every step is audited.

Results are a new record type, `MEASURED`, kept apart from simulations
([ADR-006](adr/006-simulated-is-not-observed.md)).

## Threats to accept or reject

- A container escape reaches the VM, and whatever the VM can reach.
- The runner can control its Docker daemon completely; compromising it is
  compromising the VM.
- One administrator per workspace means no second approver.
- On a developer laptop a "separate VM" is the Docker Desktop VM, shared with the
  project database. That does **not** meet the isolation above.

## Questions for review

1. Is testing stand-ins, rather than your software, still worth building?
2. Where would the dedicated VM or daemon run?
3. May one person approve their own run in a single-user workspace?

Until these are answered the feature stays unbuilt
([ADR-008](adr/008-experiment-isolation.md)).
