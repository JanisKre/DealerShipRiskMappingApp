# Performance notes

Measurements for large portfolios, with the test or script that repeats
them. Times are from one developer machine (Apple silicon, Node in
Vitest) and vary by a factor of about 1.5 between runs; the payload sizes
do not depend on the machine.

## Start-up with 500 and 5,000 sites

Measured for the 0.6 release: from start to a loaded portfolio in under
one second for 500 and for 5,000 sites (CHANGELOG, 0.6.0).

## Parameter rescore and report export, 5,000 sites (December 2026)

Repeat with:

```bash
npx vitest run src/main/services/portfolio-5000.perf.test.ts --silent=false
```

The test builds a synthetic portfolio of 5,000 analysed sites with 120
detection boxes (with corners) and a 60-vertex outline each, all with a
hail zone, so no score asks for weather data and no request leaves the
machine. IPC is modelled by the structured clone Electron uses
(`v8.serialize` / `v8.deserialize`) plus the main process's Zod check.

| Step                                                        | Before                                               | After                                                   |
| ----------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------- |
| Rescore after a parameter change: data sent to main         | 5,000 calls, 139 MB                                  | 1 call, 1.3 MB                                          |
| Rescore: clone, check, score and apply in the window        | 1.9–2.4 s (plus 5,000 IPC round trips, not measured) | 0.06–0.08 s                                             |
| Report export: data sent to main                            | 133 MB (the whole session)                           | under 0.1 MB (portfolio id and 2,500 selected site ids) |
| Report export: main-process work before the file is written | 2.6–3.7 s (clone and check of the session)           | 4.5–4.9 s (loading the saved portfolio)                 |

What changed:

- **Rescore.** A parameter change used to call `risk:score` once per site,
  each call carrying every detection box and the outline, and applied the
  results with a linear search per site. The score reads only counts,
  areas and sources (`main/services/risk`), so the window now sends one
  `risk:scoreSites` call with `riskInputsOf(site)` (no boxes, no manual
  points, no outline) and applies the results through a map. A site whose
  boundary or count changed while the rescore ran keeps the score of that
  change.
- **Export.** The window used to send the whole session (or the filtered
  selection) to main. It now saves pending changes and sends the portfolio
  id with the selected site ids; main loads the saved portfolio. The window
  no longer clones 133 MB on its own thread, which froze it for seconds.
  Main does more work than before for this box-heavy portfolio: loading
  validates every stored site with Zod (about 0.9 ms per site with 120
  boxes), slower than checking a cloned session once. An export does not
  read the boxes; a load that skips them is the next step if exports of
  very large portfolios feel slow.
- **Accumulations in a filtered export** are computed over the whole
  portfolio and shown for the selected sites; the notes of the PDF, Excel
  and read-only view say so. Before, they were computed within the
  selection only.

## Batch analysis

A batch analysis runs as a job in the main process
(`main/services/analysis-queue.service.ts`), three sites at a time. A
cancel aborts the sites in flight: their requests (`fetchWithResilience`)
and the detector's remaining windows stop through the job's `AbortSignal`
(`main/services/job-signal.ts`), so a stop takes effect within one request
or one detector window instead of after the sites in flight finished. A
window reload no longer ends the run; the window attaches to the job and
stores the results it missed.
