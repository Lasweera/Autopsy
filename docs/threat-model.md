# Threat model

Reviewed 2026-12-20. Scope: the API, database, web app, job worker and importers as
run on one developer machine. **The API is not ready to be hosted**: it listens
on loopback only and the open items below come first.

## What is protected

Architecture models and findings (they describe where a system is weak),
passwords, session tokens, and the record of what was verified and by whom.

## Trust boundaries

1. Browser to API: everything sent is untrusted.
2. Uploaded file to parser: hostile input.
3. Workspace to workspace: one account must not learn of another's data.
4. API to database.

## Threats and controls

| Threat | Control | Tested in |
|---|---|---|
| Reading or changing another workspace | One access service; outsiders get 404, viewers 403 | `security.e2e-spec.ts` (every route with an ID) |
| A new route left open | Session required unless marked public | `security.e2e-spec.ts` (every route) |
| Password guessing | 10 sign-ins or sign-ups a minute per address; scrypt | `security.e2e-spec.ts` |
| Request flooding | 600 requests a minute per address and route; 20 imports; 600 KB bodies | sign-in limit and body size only |
| Stolen database reveals sessions | Only token digests are stored; 12-hour expiry; sign-out deletes | `security.e2e-spec.ts` |
| Hostile import (alias bomb, deep nesting, huge file, prototype names) | 256 KiB cap, alias limit, parser thread with memory and 5-second limits | `compose.spec.ts` |
| Secrets in an imported file being kept | Environment values are never read; parse errors do not quote the file | `compose.spec.ts`, `import.e2e-spec.ts` |
| Server fetching attacker URLs | Nothing in a file or evidence source is fetched or run | by design |
| SQL injection | Prisma parameterised queries; the raw queries are tagged templates | by design |
| API responses framed, sniffed or cached | Security headers; one exact CORS origin | `security.e2e-spec.ts` |
| Script injection through names | Flutter draws text, not HTML; reports remove line breaks and escape Markdown | `scenario.spec.ts` |
| Changing published history | Database triggers and snapshot hash | `architecture.e2e-spec.ts` |
| A trace file leaking secrets into records | Only service names, counts and times are read | `traces.spec.ts` |
| Architecture data sent off the machine by the explainer | Off by default; loopback address only; chosen fields; no redirects | `env.spec.ts`, `traces-and-ai.e2e-spec.ts` |
| Text in the model steering the explainer | No tools; answer is labelled and changes nothing. The wording can still be steered | by design |
| Vulnerable dependencies | `npm audit` and Trivy fail CI, also weekly; Dependabot config | CI |
| Secrets or flaws committed | Gitleaks over the whole history and Semgrep fail CI; importer samples are excluded from Semgrep and Trivy | CI |
| Logs or metrics leaking data | Logs hold route patterns and IDs, never addresses or content; metrics need their own token | `metrics.e2e-spec.ts` |
| A queued job outliving access | Access is checked again when the job runs | `jobs.e2e-spec.ts` |

## Open, before any hosting

- No TLS: a reverse proxy must provide it, with HSTS. The rate limit would then
  see the proxy's address, so `trust proxy` must be set for that proxy only.
- The web app's host must send its own security headers; none are set here.
- Rate limits are in memory: they reset on restart and are not shared.
- Registration says whether an email is taken. No email verification, password
  reset, account lockout or second factor.
- The audit log is not tamper-proof and has no screen or retention rule.
- Backups are manual ([runbook](runbook.md)). No encryption at rest or secret
  manager.
- Dependabot reads its file from the default branch, so it starts only once
  this reaches `main`. Flutter packages have no other advisory scan.
- No independent review or penetration test.
