# ADR-009: Jobs in PostgreSQL

Status: Accepted
Date: 2026-12-20

**Context.** Analysis should not have to fit in one request, and a second
service such as Redis is not yet justified.

**Decision.** A `Job` table. A worker claims one row with `FOR UPDATE SKIP
LOCKED` and a 60 second lease; an expired lease lets another take it. Failures
retry up to three times with exponential backoff and jitter; a refusal (no
access, not published) fails at once. `Idempotency-Key` returns the same job,
and an investigation records its job so a repeat adds nothing. Access is checked
again when the job runs.

The loop runs inside the API by default. `npm run worker` runs it alone, with
`JOB_WORKER=off` on the API.

**Limits.** Only investigations are queued; imports and scenarios still run in
the request. Progress is available as server-sent events; the web app still polls. The lease
is not renewed, so a job must finish within it. Cancelling work already under way
does not stop it: the job shows cancelled and the result is kept.

**Revisit when** measured throughput needs more than polling one table.
