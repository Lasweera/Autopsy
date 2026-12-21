# ADR-019: Experiments run on our own stand-ins

Status: Accepted. Builds on [ADR-008](008-experiment-isolation.md) and keeps [ADR-006](006-simulated-is-not-observed.md).
Date: 2026-12-21

**Decision.** An experiment measures one dependency link on **stand-in services** from one image we build ourselves (`docker/standin`). It never runs the user's images, commands or configuration. Two templates exist, stop a dependency and add latency to it, and their parameters are integers within limits. A request is stored as a plan, compared with what the scenario model predicts, and waits for approval. Only a separate runner process (`npm run runner`) talks to Docker, issues fixed argument lists with no shell, and removes everything it made, labelled `autopsy-experiment`, after each run and at start-up. The result is stored on the experiment, labelled as measured on stand-ins, and is never merged into simulation results.

**Isolation used.** Internal network with no outbound traffic, read-only root, non-root user, all capabilities dropped, `no-new-privileges`, 0.5 CPU, 256 MiB, 100 processes per container, at most two containers, images never pulled during a run, no mounts, never the Docker socket. Each call set is capped at 60 s and a whole run at 5 minutes.

**Approval.** Editors plan; an administrator approves. The requester may not approve their own plan unless they are the workspace's only member, and then the record says it was self-approved. Experiments are off unless the server sets `EXPERIMENTS=on`, and nothing runs unless someone starts the runner.

**Limits (honest).**
- ADR-008 asked for a disposable VM or a separate Docker daemon. This build runs against whichever Docker the runner's machine uses. On Docker Desktop that VM is shared with everything else, so the "separate daemon" control is **not met**. Use a spare machine or a VM for the runner if the server is shared.
- The image is referenced by tag and its ID is recorded with each result, not pinned by digest in advance.
- Results test the dependency pattern with the numbers given, not the user's software.
- A request is not cancelled mid-run; a run already started finishes and is kept.

**Revisit when** the runner has its own daemon, or a third template is wanted.
