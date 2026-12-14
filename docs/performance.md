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
npx vitest run src/main/services/analysis/portfolio-5000.perf.test.ts --silent=false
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
| Report export: main-process work before the file is written | 2.6–3.7 s (clone and check of the session)           | 0.41 s (read-only load of the saved portfolio)          |

What changed:

- **Rescore.** A parameter change used to call `risk:score` once per site,
  each call carrying every detection box and the outline, and applied the
  results with a linear search per site. The score reads only counts,
  areas and sources (`main/services/analysis/risk`), so the window now sends one
  `risk:scoreSites` call with `riskInputsOf(site)` (no boxes, no manual
  points, no outline) and applies the results through a map. A site whose
  boundary or count changed while the rescore ran keeps the score of that
  change.
- **Export.** The window used to send the whole session (or the filtered
  selection) to main. It now saves pending changes and sends the portfolio
  id with the selected site ids; main loads the saved portfolio. The window
  no longer clones 133 MB on its own thread, which froze it for seconds.
- **Read-only load for exports** (`loadSessionForReport` in
  `main/db/sessions.repo.ts`). Loading the whole portfolio validated
  every stored site with Zod, its 120 boxes included, and took 4.5–4.9 s
  in the first measurement (2.3 s in a later run on a less loaded
  machine), longer than the old clone and check. Reports, the read-only
  view and the comparison read no vehicle boxes, manual map points,
  alternative or earlier outlines, so their load has SQLite remove those
  parts from each row (`json_remove`) before JavaScript parses it, and
  validates everything else as before; broken rows are repaired or
  requeued the same way. The portfolio file and the window still load the
  whole portfolio. In the same run: read-only load 0.41 s, full load
  1.6 s (a valid row is now parsed once, without the copy a repair
  needs), old clone and check 1.75–1.9 s.
- **Accumulations in a filtered export** are computed over the whole
  portfolio and shown for the selected sites; the notes of the PDF, Excel
  and read-only view say so. Before, they were computed within the
  selection only.

## Batch analysis

A batch analysis runs as a job in the main process
(`main/services/analysis/analysis-queue.service.ts`), three sites at a time. A
cancel aborts the sites in flight: their requests (`fetchWithResilience`)
and the detector's remaining windows stop through the job's `AbortSignal`
(`main/services/analysis/job-signal.ts`), so a stop takes effect within one request
or one detector window instead of after the sites in flight finished. A
window reload no longer ends the run; the window attaches to the job and
stores the results it missed.

A re-analysis of stored sites ("analyse again" for a selection or the
whole portfolio) runs as the same kind of job, with the same cancel,
progress and re-attach. Only each site's input fields and what the run
keeps (a manual or confirmed outline, the manual count and its map
points) are sent, not the detection boxes; `shared/reanalysis.ts` puts
the kept corrections back in main, and the window merges each result
into the stored site, keeping notes, the review decision, site answers,
the history, hand counts, earlier outlines and the AI commentary (stored,
but marked outdated once the risk changed, so the site report leaves it
out). Before, it ran in the window, three sites at a time,
and "Stop" waited for the sites in flight.
