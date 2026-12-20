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

**Not measured:** canvas drawing and interaction in a browser, database time,
report generation, and behaviour under concurrent users.
