# Known limitations

As of 2026-12-20. For local use; see the [threat model](threat-model.md) before
hosting.

## Not built

- Experiments measure stand-in services only, not your software, and the runner is not isolated in its own VM or Docker daemon ([ADR-019](adr/019-experiments-on-stand-ins.md)).
- Cloud discovery is an import of AWS CLI output you run yourself (no credentials
  or live calls), covers six resource kinds, and finds components, not links.
- Availability is a calculation from declared `availability` figures: components in
  series, replicas independent, undeclared parts counted as perfect (so an upper
  bound). No sampling, correlated failures, repair times or load.
- Regions are what a component declares in its `region` property (set by hand, by
  the `autopsy.region` Compose label, or by a Kubernetes region selector). Zones
  inside a region, latency between regions and data residency are not modelled.
- Drift compares a version with a published one when you ask (a re-import against
  the baseline). It is not scheduled, and it matches by type and name, so it
  cannot follow a rename.
- Report export settings apply to investigation reports only. Reports are
  Markdown; a saved copy can also be downloaded as a PDF, which uses the built-in
  fonts and so shows characters outside Western European text as `?` (accents
  are kept where the font has them). Set `PDF_FONT` to a TrueType file you are
  licensed to use (for example Noto Sans, which is free) to print other scripts.
- Refresh tokens and a second factor.
- Password reset and email confirmation mail a one-time code that is pasted into
  the app (no link). Without `SMTP_URL` the mail is only written to the server
  log, which is for local use. A confirmed address gates one thing, and only if
  `REQUIRE_CONFIRMED_EMAIL=on`: making a collector token.

## Partial

- Importers read a documented subset ([matrix](api/importers.md)).
- Findings rest on the model. No finding does not mean safe.
- Attack paths are hypotheses; controls on the way are not modelled.
- Only investigations run as background jobs.
- The trace collector takes OTLP JSON only.
- Policy rules run on the built-in engine, not OPA.
- The AI explainer's small local model sometimes adds claims of its own.
- Accessibility is checked by rule tests (target size, names, contrast) on the
  main screens; it has not been tried with a screen reader or audited by a person.
  `docs/screen-reader-audit.md` is the script for that audit.
- Above 150 components the canvas drawing is not read by screen readers; the
  version screen lists them.
- A dependency chain longer than twelve steps wraps onto a new row in the
  drawing, so links between rows run backwards.
