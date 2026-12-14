# Position paper: detection/architecture engineer

Paths are relative to `desktop-app/src/`. Timings are the repo's own measurements (`docs/imagery-sources.md:336-342, 367-368`) extrapolated; nothing was run.

## 1. How it works today

**Finding images.** `waybackSiteHistory` (`main/services/imagery/wayback.service.ts:278`) runs `waybackTimeline` at z20 and z19 and merges them (`shared/imagery-wayback.ts:303`). Each walk asks Esri's tilemap for the one tile under the geocoded point (`wayback.service.ts:145-146`), jumps from holder release to holder release, and stops after 8 holders or 24 requests (`:39, :46, :151`). Date and resolution come from the holder's metadata layer (`:99`).
**De-duplication.** Within a zoom by `capturedAt|collection|resolution` (`:252-256`); across zooms by `isSameImage` = date + resolution only (`imagery-wayback.ts:224`).
**Gate and cap.** Dated and `resolutionM <= 0.25` (`vehicle-timeline.service.ts:139-146`, `imagery-sources.ts:455`), then the newest 8 (`VEHICLE_TIMELINE_MAX_DATES`, `shared/vehicle-timeline.ts:21`); stated reason: each count is a full detector run.
**One count.** Context capture of 125 m, or 190 m when the boundary reaches past it (`:70-95`), one retry for failed tiles (`:230`); one sweep inference giving 71 thresholds 0.10-0.80 (`detection.service.ts:597`); per threshold boundary filter, then roof mask with footprints fetched once per run (`:127, :165-173`).
**Stored.** Per image only `candidateId, capturedAt, resolutionM, publishedAt, vehicleCount, roofMask, tileCoverage, zoom, thresholdCounts[]` (`shared/types.ts:545-570`). **All boxes of archived images are discarded** (`vehicle-timeline.service.ts:173-188`). The timeline sits in `detection.timeline` in the site's JSON blob (`main/db/database.ts:232-235`), written by the renderer (`renderer/src/store/app/dealershipActions.ts:224-258`).
**Cache keys / invalidation.** None for results. The timeline carries no model version, boundary hash or footprint source (`types.ts:578-595`). Only tiles (30 d, 1.5 GB cap, `tiles.service.ts:50, :65`), tilemaps and metadata are cached.
**Duration.** About 2 s inference per image; 6 images 12 s warm; 8 images of a large lot 184 s cold, of which ~18 s per image are ~400 tiles.
**Cancel / quit.** One blocking `ipcMain.handle` (`main/ipc/index.ts:257`): no progress, no abort signal, nothing persisted until the last image. Quit or any error loses everything. The portfolio batch is a renderer loop that stops only between sites (`dealershipActions.ts:260-275`).
**Layer panel.** A separate path and store: `recountVehicles(..., wayback)` (`analyze.service.ts:531`) **overwrites the site's primary detection** after a confirm dialog (`components/map/LayerPanel.tsx:521-548`, `boundaryActions.ts:183-212`); the threshold preview (`sweepVehiclesOnImage`, `analyze.service.ts:577`) is "not stored". Neither touches the timeline.
**Risk model.** The timeline feeds only `hailDetail.stockRange` (EAL at min/median/max and the snapshot flag: `shared/vehicle-timeline.ts:228-280`, `main/services/analysis/risk/financial-loss.ts:75-101`) plus one evidence line. The point EAL uses the current count.

## 2. Weaknesses and bugs

1. **"All images" is cut twice**: 8 holders per zoom before the gate and de-dup (`wayback.service.ts:151` vs `:247`), then 8 eligible. The reported maximum is the maximum of at most the 8 newest.
2. **The 0.25 m gate excludes most satellite scenes** (typically 0.3-0.5 m); "not counted" silently shapes the series. Undated images are excluded too (`vehicle-timeline.service.ts:142`).
3. **Scene identity from one tile and one metadata point**; the two de-dup keys disagree (collection in one only).
4. **All-or-nothing**: one failing image throws out of the loop (`:161-189`); a re-detection during the run discards minutes of work (`dealershipActions.ts:254-255`); the spinner is component state (`ImageryHistorySection.tsx:206`).
5. **Silent invalidation**: saving a boundary replaces the detection without the timeline (`boundaryActions.ts:130-148`), so the stock range vanishes from the EAL without notice, while counting on a shown image keeps it (`:194-198`). A model update leaves old counts in place, undetectable.
6. **Filter order differs**: timeline = boundary then roof mask (`vehicle-timeline.service.ts:165-172`); recount and preview = roof mask then boundary (`analyze.service.ts:550-558, 605-607`). The mask's parking-deck rule depends on how many detections sit on a roof, so comparability (`:52-54`) is unproven.
7. **Min/max include non-comparable counts** (blank tiles, no roof mask, coarser zoom): `summarizeVehicleTimeline` (`shared/vehicle-timeline.ts:59`) ignores the caveats the table marks with `*`.
8. **Layer panel**: every step to another version costs a dialog plus capture and inference and destroys the previous basis; dots from another image are merely dimmed. Its version list is resolved at the map centre (`useMapImagery.ts:182`), not from the site history.
9. **No quality signal** beyond tile coverage; `accuracyM` and sensor are parsed (`shared/imagery-metadata.ts:26-32`) but unused.

## 3. Target architecture

**Store (main process, new tables in the main DB).**
`site_image` - one row per site and scene: scene key (capture date, resolution, collection, zoom, holder release), provider, published date, sensor, `accuracyM`, capture radius, tile coverage, quality flags, registration offset (dx, dy, score), model sha256 + preprocessing version, status (`queued|running|done|failed|skipped` with reason), error, and a BLOB of **all context candidates at the lowest threshold with their kept-threshold bitset** (not only on-lot boxes).
`site_image_review` - manual corrections per image (added/removed points, excluded flag).
`scan_job` - queue row per site: state, counts done/total, created/finished.

Counts are **derived, not stored as truth**: boundary filter + roof mask over the stored candidates takes milliseconds, memoised by (boundary hash, footprint hash). So:

- threshold change: nothing to do;
- boundary or footprint change: re-derive, no inference, timeline stays;
- model or preprocessing change: rows marked stale, shown as such, rescan offered;
- lot grows beyond the stored radius: rescan those rows wide.

**Job runner.** One queue in main; interactive analyses pre-empt between images. Per image: capture, sweep, quality, registration, commit the row. The abort signal is checked between images and passed to tile fetches. At app start `running` rows return to `queued` and finished rows are skipped: resumable and idempotent. Discovery walks every holder; coarse or undated scenes become `skipped` or low-confidence rows, per the research verdict.
**IPC** (each with constant, Zod schemas, handler, preload method): `stockScan:start`, `:cancel`, `:status`, `:records` (rows without boxes), `:boxes` (one image), `:review`, and a validated push event `stockScan:progress`, following the existing stream pattern (`main/ipc/index.ts:637-826`).

**Quality flags without AI** (image statistics inside the boundary, thresholds fitted on fixtures): blank tile share, zoom fallback, no roof mask, winter month, brightness/saturation share (snow), Laplacian variance (blur/haze), `accuracyM`, registration residual (proxy for off-nadir and misregistration).
**Co-registration.** Needed: Esri scenes shift by metres. Phase correlation of downsampled edge images against the reference image, limited to about 10 m; the offset is applied to boxes before comparison and roof mask; a weak peak sets a flag.
**Change.** After the shift, greedy centre matching (about 1.5 m) between consecutive images gives appeared/disappeared/persisting. Across years "persisting" means "slot occupied", not the same car. Occupancy on a 5 m grid: share of dates occupied and peak simultaneous count.

**Layer panel.** Version list = the site's `site_image` rows. Pinning a version draws its stored boxes at once (`stockScan:boxes`), with count, flags and delta to the previous image; "use as count basis" becomes a pointer change plus rescore, with undo and no inference. An unscanned version enqueues a one-image job.

**Size.** About 20 bytes per candidate in binary; ~1,000 context candidates per image gives 20 KB; 30 images 0.6 MB per site; 500 sites about 300 MB before compression. JSON with corners would be about ten times that.
**Runtime (16 GB laptop CPU, estimates).** Warm tiles: 2-5 s per image, 30 images 1-3 min. Cold: plus 8-18 s per image, 5-10 min. Memory: a 190 m capture is about 95 MB RGBA, one image at a time. Portfolio of 500 sites with ~10 scenes each: 15-25 h cold, so a background, rate-limited queue; tiles are refetched on a model change (cache cap).

## 4. Stages

| Stage | Content                                                                                                                        | Effort | Tests / fixtures                                                                                       |
| ----- | ------------------------------------------------------------------------------------------------------------------------------ | ------ | ------------------------------------------------------------------------------------------------------ |
| 0     | Unify filter order, per-image failure tolerance, comparable-only min/max, model+boundary stamp on the timeline, no silent drop | 2 d    | fake-detector fixtures: order equality, partial failure                                                |
| 1     | Tables, repo, box codec, derivation; import existing timelines                                                                 | 4 d    | codec round trip; derived counts equal today's on a golden sweep                                       |
| 2     | Job runner, full discovery, IPC + progress, cancel, resume                                                                     | 4 d    | fake Wayback + fake detector: cancel mid-run, crash-resume, idempotence, IPC schema tests              |
| 3     | Detail chart and layer panel read the records                                                                                  | 3 d    | renderer tests, one e2e on a seeded DB                                                                 |
| 4     | Quality flags, registration, change metrics                                                                                    | 5 d    | synthetic shifted/blurred/whitened images; frozen real tiles outside the repo; labelled multi-date set |
| 5     | Portfolio queue; risk note and `RISK_MODEL_VERSION` bump if `stockRange` changes                                               | 3 d    | deterministic stock-range fixtures, methodology note                                                   |

## 5. Open questions

- **Research**: how accurate is the detector on 0.3-0.5 m satellite scenes? Count them as low-confidence or keep the 0.25 m gate? Is there a labelled multi-date set? Is phase correlation robust on off-nadir scenes? May data derived from Esri imagery be stored long-term?
- **Underwriter**: which maximum counts: raw max, max over comparable images, a high percentile, or peak slot occupancy? Should it change the EAL or stay a range beside it? Do per-image manual corrections rescale the series?
- **UI**: where do progress and cancel live when the dialog closes? How are stale, skipped and flagged images shown in chart and panel?
- **All**: key records by site id within a session, or by anchor coordinates so copied sessions share scans? Do scan records belong in backups?
