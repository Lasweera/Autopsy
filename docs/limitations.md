# Known limitations

As of 2026-12-20. For local use; see the [threat model](threat-model.md) before
hosting.

## Not built

- Controlled experiments ([proposed design](experiments-design.md)).
- Probability models, multi-region analysis, drift detection, cloud discovery.
- A trace collector endpoint; traces are uploaded as files.
- Report export settings apply to investigation reports only. Reports are
  Markdown; there is no PDF.
- Refresh tokens, email verification, password reset, second factor.

## Partial

- Importers read a documented subset ([matrix](api/importers.md)).
- Findings rest on the model. No finding does not mean safe.
- Attack paths are hypotheses; controls on the way are not modelled.
- Only investigations run as background jobs.
- Policy rules run on the built-in engine, not OPA, and not in simulations.
- The AI explainer has not been run against a real model.
- Accessibility is checked by rule tests (target size, names, contrast) on the
  main screens; it has not been tried with a screen reader or audited by a person.
- Above 150 components the canvas drawing is not read by screen readers; the
  version screen lists them.
- A dependency chain longer than twelve steps wraps onto a new row in the
  drawing, so links between rows run backwards.
