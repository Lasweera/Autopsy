# Performance

Measured with `npm run measure`: median of five runs on a Windows 11 laptop,
Node 24.19, on generated graphs. 2026-12-20.

| Components | Links | Validate ms | Analyse ms | Compose import ms |
| --- | --- | --- | --- | --- |
| 50 | 98 | 0.2 | 2.0 | 9.7 |
| 100 | 198 | 0.4 | 4.4 | 10.5 |
| 300 | 598 | 0.6 | 11.3 | 27.3 |
| 500 | 998 | 1.7 | 18.6 | 34.3 |

## Budgets

For 500 components and 1000 links, the largest import accepted: validation under
50 ms, analysis under 500 ms, import under 1 s. All are well inside.

## Canvas in a browser

One run each on 2026-12-21, release web build, in the desktop app's built-in
browser on the same laptop: 500 components in ten tiers, 900 links. Times are
the browser's blocked stretches over 50 ms.

| Build | Open the canvas | Each zoom step | Panning |
| --- | --- | --- | --- |
| Screen-reader tree for every node | 1.6 s | 50–230 ms | 80–110 ms stalls |
| No screen-reader support at all | 0.7 s | 50–90 ms | none over 50 ms |
| As shipped: drawing left out above 150 nodes | 1.0 s | 50–90 ms | none over 50 ms |

**Not measured:** frame rate, smaller and denser graphs, other browsers, database time,
report generation, and behaviour under concurrent users.
