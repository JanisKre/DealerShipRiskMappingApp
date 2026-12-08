# Vehicle stock over time: plan

Status: proposal, 8 December 2026. Nothing in this plan is implemented.
It is the agreed result of a planning round between four roles (UI,
research, underwriting, detection/architecture), each of which read the code
and then commented on the others' papers. Effort figures are estimates;
nothing was run or measured for them except where marked.

## Goal

1. On a site's detail page: count the vehicles on every archived image in
   one go and show how the stock developed, including the highest count.
2. In the map's layer panel: stepping between archived images shows each
   image's own count and detections at once, and how it differs from the
   others.

## What exists today, and why it falls short

- **"All images" is not reached.** Discovery stops at 8 releases per zoom
  (`WAYBACK_TIMELINE_LIMIT`, `wayback.service.ts:39`) and the count at the 8
  newest images of 0.25 m or finer (`VEHICLE_TIMELINE_MAX_DATES`). Measured
  at five German points: 8–15 locally changed releases at z19, 0–6 at z20.
- **Only counts are kept.** Per image the timeline stores the count at 71
  thresholds; the boxes are discarded (`vehicle-timeline.service.ts:173-188`).
  The layer panel therefore has nothing to draw for an archived image.
- **The scan is one blocking call** (`ipc/index.ts:257`): no progress, no
  cancel, no partial result, no resume.
- **The result is easy to lose.** It hangs on `detection.timeline` inside
  the site's JSON, without model or boundary stamp. Saving a boundary drops
  it silently, and with it the stock range in the expected loss
  (`boundaryActions.ts:130-148`).
- **The layer panel's recount is a separate path.** It runs a fresh
  inference and overwrites the site's primary detection
  (`analyze.service.ts:531`, `LayerPanel.tsx:521-548`); it neither reads nor
  writes the timeline. Its filter order (roof mask, then boundary) is the
  reverse of the timeline's.
- **Statistics include counts that are not comparable.**
  `summarizeVehicleTimeline` lets images without roof mask, with partial
  tiles or at coarser zoom set minimum and maximum.
- **The same capture can appear twice.** The scene key
  `date|collection|resolution` let one satellite pass through as two images
  (Cologne, 2018-07-03).
- **The chart** defaults to a yearly median line and marks neither the
  maximum nor the analysed image; points are not clickable.

A finding that shapes everything below: most archived Esri captures are
satellite scenes of 0.3–0.5 m, which the detector cannot count comparably
with 0.1–0.2 m orthophotos. In Leipzig 2 of 9 capture dates pass the 0.25 m
limit, in Cologne 5 of 7. Five points are not a sample, but the direction is
clear: lifting the caps alone gives more dots, not many more _comparable_
ones.

## Decisions of the team

| Topic                 | Decision                                                                                                                                                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Data model            | One **image series** per site: a record per captured scene, stored in its own database table, separate from the count the risk model reads.                                                                                                                                    |
| What a record holds   | Capture date with precision (day, month, year, nominal), release, provider, resolution, stated accuracy, comparability class, quality flags, **all context candidates with boxes** and the thresholds each passes, model hash, a small grey thumbnail. About 20 KB per image.  |
| Derived, not stored   | Count at any threshold, boundary filter, roof mask, uncertainty band (count at threshold ±0.10). A threshold, boundary or footprint change needs no new inference; only a new model, capture radius or moved anchor does.                                                      |
| Scene identity        | Capture date + provider family; equal pairs merge, keeping the finer image. Pixel comparison runs afterwards as a "possible duplicate" check, not as part of the key.                                                                                                          |
| Comparability         | Three classes, no score: **comparable** (≤ 0.25 m, full tiles, roof mask), **coarse** (0.26–0.31 m), **shown only** (coarser, undated, partial). All are counted and drawn; only comparable images enter the figures. Coarse may join after validation.                        |
| Figures               | **Typical stock** = median of comparable images. **Highest observed** = highest comparable count, with date and n. **Confirmed peak** only where a second image lies within 20 %; otherwise "single observation". No "second highest" fallback, no percentile below 10 images. |
| Wording               | Never "maximum stock"; always "highest count on n comparable images (date)". A peak from few images is a lower bound: with 3 independent images the chance that all miss the fullest 10 % of days is 73 %.                                                                     |
| Evidence grade        | Fewer than 3 comparable images from different flights: "not enough evidence for a peak". 3–7: indicative. 8 or more over 5 years: supported.                                                                                                                                   |
| Seasonality and trend | No month-of-year view and no fitted line: month is confounded with source, and orthophoto dates are often nominal. Hail-season months are shaded on the time axis. A direction word (rising, falling, no clear direction) only from 8 comparable images over 5 years.          |
| Risk basis            | A scan never changes the risk basis. "Use as analysis basis" is a separate, confirmed step with undo, and needs no inference. Letting the median drive the expected loss is a later risk-model change with its own methodology note.                                           |
| Second source         | Historical state orthophotos (NRW from 1951, 10 cm from 2014, dl-de/zero; Bavaria 2003–2025, 20 cm, CC BY 4.0) join the same series. They fit the existing imagery-source registry and bring the largest gain in comparable images.                                            |
| Positions on the lot  | No per-slot model. A coarse occupancy grid ("used area") from stored box centres, orthophotos only, as a plausibility check and never as a capacity statement.                                                                                                                 |
| Dropped               | Co-registration in the core plan (a boundary buffer by stated accuracy replaces it), appeared/disappeared matching, test-time augmentation, bias correction per resolution, canopy and hail-net detection.                                                                     |

Two points stayed open between the roles and are settled here: the grid cell
is 5 m (tolerates residual shift; revisit after validation), and an
unconfirmed highest count is shown but never called a peak.

## Target design

**Detail page.** The section header reads "31 images · 22 counted · 14
comparable". "Scan all images" starts a background job in the main process:
progress as "images done of total", cancel after the current image, results
appear newest first, resume skips what is stored, failed rows get a retry
button. The chart shows one dot per image (filled = comparable, hollow amber
= coarse or flagged, small grey = shown only), an error bar from the
threshold sweep, a dashed line for typical stock, the highest observed image
ringed and labelled, the analysed image highlighted, shaded hail seasons and
a "sensor change" line where the source changes. Clicking a dot selects the
table row and offers "Show on map". Two summary tiles (typical stock, peak)
carry the evidence grade. Per image the user can exclude with a reason or
correct the count; both survive a rescan.

**Layer panel.** The version list shows the site's records with their
counts. An older/newer stepper moves through them; the stored boxes are
drawn at once. A readout gives the count, the difference to the previous and
to the analysed image, and the quality class. "Count this image" adds an
uncounted image to the series without a dialog. An A/B toggle blinks between
two images.

No new UI building block is needed; every part reuses `components/ui` and
existing panels.

## Stages

| #   | Delivers                                                                                                                                                                                                                                                       | Days | Needs |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ----- |
| 1   | **Scan all images and see the chart with the highest count.** Caps lifted, record table with boxes, job with progress, cancel and resume, per-image chart, non-comparable counts out of min/max, one filter order, timeline no longer lost on a boundary save. | 8    | –     |
| 2   | Layer panel: stepper, stored boxes at once, counts in the list, "use as basis" without inference.                                                                                                                                                              | 4    | 1     |
| 3   | Scene key by date and provider family, date precision, comparability classes, quality record, sweep band, boundary buffer by accuracy.                                                                                                                         | 4    | 1     |
| 4   | State archives NRW and Bavaria as a second scene source.                                                                                                                                                                                                       | 4    | 3     |
| 5   | Exclusion and correction per image, evidence grade, typical stock, confirmed peak, "used area" layer.                                                                                                                                                          | 5    | 3     |
| 6   | Export page per site, portfolio queue and ranking by peak against the declared figure.                                                                                                                                                                         | 5    | 5     |
| 7   | Validation set and, if it pays, coarse scenes in the statistics.                                                                                                                                                                                               | 5+   | 3     |

About 35 working days in all. Stage 1 alone answers the first goal, stages
1 and 2 together both. Each stage comes with deterministic tests (fake
Wayback and fake detector for the job, recorded metadata for the scene key,
series fixtures per grade and peak rule). Stages 1, 3 and 5 change what the
stock range reads and need a methodology note; stage 4 updates
`imagery-sources.md` with the licences.

Runtime, extrapolated from `docs/imagery-sources.md`: 1–3 minutes warm and
5–10 minutes cold for 30 images of one site; 15–25 hours cold for 500 sites,
hence a queue with a scope choice. Storage: about 0.6 MB per site.

## Validation

No number exists for how well the detector counts on Wayback or satellite
imagery; the benchmark covers state orthophotos only. Before a figure from
the coarse class is trusted: 12 sites × 3 images (the labelled orthophoto,
one Wayback orthophoto of another year, one satellite scene), 24 new
labellings in the training studio, pre-filled by the detector. Measured per
class: bias, mean absolute error, share of sites within 20 %, whether the
sweep band holds the truth. A class enters the statistics at |bias| ≤ 10 %
and 80 % of sites within 20 %. A free check: the same flight published twice
must give the same count.

Implemented (stage 7) with hand counts per image instead of studio
labellings; see `stock-over-time.md`, "Validation".

## Decisions of the owner (December 2026)

- **No portfolio-wide Wayback scan.** A scan is started by hand, site by
  site; the portfolio queue of stage 6 is dropped, the ranking reads only
  sites that were scanned.
- **No risk-model change.** The stock range keeps its rules; the series'
  figures stay a view.
- **Historical outlines.** Outlines per period are used (`boundaryPeriods`),
  not only an "outline valid from" flag.

## Open decisions for the owner

1. **Esri's terms.** The permitted-uses text that could be read grants
   tracing and validating vector data; whether automated counting and
   long-term storage of derived boxes are covered is not settled. The
   underwriter asks for no Wayback-derived counts in an export, and research
   for no 500-site Wayback queue, until this is decided or answered by Esri.
   Single-site scanning continues what the app already does.
2. **Median as the basis of the expected loss**: after stage 5, as its own
   risk-model change.
3. **Historical outlines.** Today's lot outline is applied to old images.
   The plan only adds a user-set "outline valid from" date that flags older
   images; outlines per period would be a separate project.
4. **Declared figure.** The ranking in stage 6 needs a declared vehicle
   count or value per site to compare against.

## Limits

The series counts open-air vehicles seen from above on the days an image
happens to exist. It cannot see stock under roofs, canopies or hail nets,
cannot tell stock from customer and staff cars, and says nothing about days
without an image. Every figure and export carries the screening
qualification; none of it is an engineering, legal or insurance decision.
