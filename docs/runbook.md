# Runbook

For the local setup in the [README](../README.md). Commands run from the
repository root in PowerShell.

## Is it working

| Check | Expected |
| --- | --- |
| `GET /api/v1/health` | 200: the process is up |
| `GET /api/v1/health/ready` | 200: the database is reachable and migrated |
| `GET /api/v1/metrics` with `Authorization: Bearer <METRICS_TOKEN>` | Counters; 404 if no token is set or it is wrong |

Every response has an `X-Request-Id`. The API writes one JSON line per request
with that ID; give it when reporting a failure.

## Back up

The dump holds private architecture data and password hashes. Keep it outside
the repository and protect it.

```powershell
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/autopsy.dump'
```

```powershell
docker compose cp postgres:/tmp/autopsy.dump "$HOME\autopsy.dump"
```

## Restore

This replaces what is in the database. Stop the API first.

```powershell
docker compose cp "$HOME\autopsy.dump" postgres:/tmp/autopsy.dump
```

```powershell
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --exit-on-error /tmp/autopsy.dump'
```

Then run `npm run db:deploy` and check readiness.

**Drilled 2026-12-20:** a dump of the development database restored into an
empty database with the same row counts and triggers. Restoring over a live
database with `--clean`, as above, was not part of the drill.

## Upgrade

Back up, `npm ci`, `npm run db:generate`, `npm run db:deploy`, restart. There
are no down migrations: to go back, restore the backup.

## Jobs

A job that stays `QUEUED` means no worker is running: check `JOB_WORKER` and
`npm run worker`, and `job_queue_oldest_seconds` in the metrics. A worker that
dies leaves its job `RUNNING` until the 60 second lease expires, then another
attempt is made, up to three.

## If something leaks

- A session token: signing out deletes it. To end every session, delete the rows
  of the `Session` table.
- The database password: change it in PostgreSQL and `.env`, restart.
- The metrics token: change `METRICS_TOKEN`, restart.

## Not covered

Scheduled backups, alerting, log retention and hosting. See the
[threat model](threat-model.md).

## Mail (password reset, email confirmation)

Set `SMTP_URL` (for example `smtp://user:pass@mail.example.com:587`) and
optionally `MAIL_FROM`. Any SMTP server works, including a free local one such
as Mailpit for testing. With none set, messages go to the server log, which
holds one-time codes: do not run that way when others can read the log.
Codes work once, reset codes for 30 minutes and confirmation codes for 24
hours; a reset signs out every session.

Set `REQUIRE_CONFIRMED_EMAIL=on` to make a confirmed address a condition for
creating a trace collector token (a credential that works without a session).
It is off by default so a server without mail still works. Members confirm
under Account.

## PDF fonts

The PDF export uses built-in fonts, which print Western European text only.
For other scripts set `PDF_FONT` to the path of a TrueType (.ttf) file that you
are licensed to use, such as Noto Sans (free, SIL Open Font License). One font
is used for everything, so pick one that covers the languages you need.
