# UI/UX round 2

Paths under `desktop-app/src/renderer/src/`.

## 1. Answers to questions put to UI

- **Band, quality, source per point (research).** Band: recharts `ErrorBar` per dot (count at threshold ±0.10). Quality: three dot styles only (filled = comparable, hollow amber = flagged, small grey = outside the statistics). Source: tooltip and table column; a source change draws a dashed `ReferenceLine` "sensor change".
- **"n images, m usable" (research, underwriter).** Header `Badge`: "31 images · 22 counted · 14 comparable"; stale counts add "6 outdated" with a rescan button.
- **Evidence grade, excluded images, peak image (underwriter).** Grade is a `Badge` with a `TileInfo` ⓘ listing criteria met and missed. Exclude via a row `DropdownMenu` with a reason `Select`; excluded rows stay, muted, reason as tooltip. Peak image: ringed dot, summary tile with date, "Show on map".
- **Progress with the dialog closed; stale/skipped/flagged (engineer).** Job state in the app store, fed by `stockScan:progress`; shown in the section, the layer panel and a persistent `notify` toast with Cancel. Row states: queued = `Skeleton`, failed = retry button, skipped = "–" with reason, stale = muted count with clock icon.

## 2. Changes and disagreements

**Changed.**

- Two figures replace my Max/Median/Min badges: tiles **Typical stock** (median of comparable images, dashed line) and **Peak** (robust peak as number and line; "highest seen" as labelled dot and sub-line, flagged "single observation" where it is one). Wording always "highest of n images".
- Non-comparable images never set peak or median; my "include uncertain" `Switch` is dropped (underwriter §3, engineer bug 7). 0.25–0.31 m: amber, in the statistics only if research's label set supports it. 0.4–0.5 m, no roof mask, partial tiles: grey or amber dot, a "Quality" `Badge` column in the table, steppable on the map, outside the figures.
- Weekday and month join tooltip and table.
- The layer panel lists the site's records, not the map centre (engineer bug 8). "Use as basis" is a pointer change: undo toast, `Dialog` only when `recountConcerns` fire.

**Disagreements.**

- _Underwriter §4, view by month of year_ against _research §3, seasonality not estimable_: I follow research and withdraw my month plot. Instead hail-season months are shaded (`ReferenceArea`) on the time axis.
- _Research §2.3, bias-corrected second value_: tooltip only, labelled; two numbers per dot overload the chart.
- _Engineer, appeared/disappeared metrics_: not in the first UI; across years it reads as turnover, which research rules out.

**Second source.** One series, one time axis. Source is a table column and a `SelectGroup` in the layer panel ("Esri Wayback", "State orthophoto"). Circle versus square dots; figures per source family by default. Flight-year-only dates plot mid-year with a horizontal whisker and do not count as in-season.

**Occupancy grid.** Yes: one more `Switch` in the existing layer list ("Used area"), for a selected site with at least three registered orthophoto images, with an entry in the Legend `MapCard`; drawn like `DetectionOverlay`. Not for satellite scenes before co-registration.

**Scan flow.** 1–10 minutes means a background job, never a modal: start, keep working, results fill in newest first. Portfolio: the dashboard's "Stock over time" run becomes a queue with `Progress`, per-site state in the table, pause and cancel. A 15–25 h cold run needs an estimate before start and a scope choice (selected sites, newest n images).

## 3. Work packages, in order

1. Scan job state and progress: store slice, `Progress`, `Button`, `notify`, `Skeleton`.
2. Series table: status, quality `Badge`s, weekday, source, exclusion (`Table`, `Tooltip`, `DropdownMenu`, `Select`).
3. Chart rebuild in `dashboard/StockTrendChart.tsx`: per-image default, two lines, peak marker, `ErrorBar`, season bands, sensor-change line, click-to-select (`ui/chart`, `ChartTooltipBox`, `ToggleGroup`, `StockControls` slider).
4. Summary tiles and evidence grade (`Badge`, `TileInfo`); section moved up in `DealershipDetailDialog.tsx`.
5. Layer panel: record-based `Select` with counts, `HintButton` stepper, readout `dl`, stored boxes in `map/DetectionOverlay.tsx`, "Count this image", pointer-change basis.
6. A/B compare `Toggle`; mini chart in the panel.
7. Portfolio queue view (dashboard tile, `Progress`, `Table`).
8. Second source (`SelectGroup`, dot shape).
9. "Used area" layer (`Switch`, Legend `MapCard`).
10. Export page (existing report path).

No new building block in any package.
