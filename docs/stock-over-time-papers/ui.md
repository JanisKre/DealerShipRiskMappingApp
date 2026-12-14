# UI/UX position: stock over time across archived images

Paths are relative to `desktop-app/`; `R` = `src/renderer/src`.

## 1. Today

**Detail page.** `R/components/dashboard/DealershipDetailDialog.tsx:663` holds a folded `Disclosure` with `ImageryHistorySection.tsx`: a `Table` of Wayback versions (captured, resolution, source, version, "Show on map"). One button starts `countVehicleTimeline` (`R/store/app/dealershipActions.ts:224`), a single IPC call; the button spins, nothing else. On return a "Vehicles" column, `StockTrendChart.tsx` and a summary line (median, min, max) appear. The chart: time x-axis, grey dots per image (amber if not comparable), a line of yearly medians, threshold slider, two `ToggleGroup`s.

**Layer panel.** `ImageryVersionSelect` (`R/components/map/LayerPanel.tsx:283`) is a `Select` that pins a version. Below: `CountOnShownImage` (confirm `Dialog`, then replaces the stored count and the risk; undo in the toast) and `ThresholdPreviewControl.tsx` (unsaved sweep, kept in memory for one image). `dotsOffImage` warns when the dots belong to another image.

## 2. Weaknesses

1. **Not all images.** Two caps: `VEHICLE_TIMELINE_MAX_DATES = 8` (`src/shared/vehicle-timeline.ts`) and `WAYBACK_TIMELINE_LIMIT = 8` (`src/main/services/imagery/wayback.service.ts:39`).
2. **Blind, all-or-nothing run.** 73–184 s for eight images (`docs/imagery-sources.md`) with no progress, cancel or partial result; `counting` is local state, so closing the dialog loses it.
3. **Fragile results.** The timeline hangs on `detection.timeline`; a re-detection drops it. No per-image cache.
4. **The chart hides the answer.** Maximum, median and the analysed image are not marked; the snapshot verdict (`stockRangeVehicles`) is absent; points are not clickable; seasons are invisible.
5. **The map knows nothing of the scan.** No counts in the `Select`, stepping is open-scroll-pick, and the timeline stores no boxes (`VehicleTimelineCountSchema`, `src/shared/types.ts:545`), so an archived image shows wrong dots or needs a new sweep. The only saving action overwrites the risk basis.
6. **Hidden** in a folded row at the bottom.

## 3. Target design

One concept in both places: an **image series** per site, a set of per-image counts that fills up over time and is separate from the count the risk reads.

### 3.1 Scan all images (detail page)

- Section header: `Badge` "12 of 31 images counted" and one button: `Scan all images` / `Continue (19 left)` / `Cancel`. A `DropdownMenu` offers "Count again" (all, or only uncertain images).
- Running: `Progress` with "Image 7 of 31 · 14 May 2019" and remaining time from the mean of finished images. Newest first.
- **Partial results are results**: each finished image is saved and shows at once in table and chart; pending cells are `Skeleton`, failed rows get a retry `Button size="xs"`; one toast at the end ("27 counted, 4 failed").
- Job state lives in the app store (pattern: `detectionUpdateIds`), so it survives closing the dialog and shows in the layer panel too. Cancel stops after the current image and keeps the rest; resume skips cached images.
- Uncountable images (undated, coarser than 0.25 m) stay listed with the reason.

### 3.2 Chart (`StockTrendChart.tsx`, `ui/chart` + recharts)

- **x** capture date; **y** vehicles at the view threshold, from 0.
- **Default per image**: dots joined by a thin line, broken across gaps of several years; never a zero for a missing year. The yearly raster becomes secondary.
- **Median**: dashed `ReferenceLine`; **min–max**: faint `ReferenceArea`.
- **Maximum**: ring and label on the highest comparable dot. Above the chart a `Badge` row (Max, Median, Min, Analysed image, each with date); a click selects that point.
- **Analysed image**: filled `primary` dot, plus the snapshot verdict in words ("32 % above the median: a full day").
- **Uncertain images**: hollow amber dot (existing `notComparable`), excluded from max and median unless a `Switch` includes them. Uncountable images: ticks on the x-axis, so gaps are explained.
- **Seasons**: quarter in tooltip and table; optional `ToggleGroup` "by date | by month" plotting month-of-year. Subject to research.
- **Interaction**: `ChartTooltipBox` (date, count, difference to median, caveats); click selects the point and its table row, and back; "Show on map" from there (existing `showOnMap`). Arrow keys via `accessibilityLayer`. Threshold slider unchanged.
- The section moves up and opens by default once a series exists.

### 3.3 Layer panel: stepping between images

Around the existing `Select`:

- **Stepper**: `HintButton` ChevronLeft / ChevronRight (older / newer), position "5 / 31", arrow keys; neighbouring tiles preloaded.
- **Select items**: `ImageryOption` detail gains "187 vehicles" or "not counted"; `Badge` for maximum and analysed image.
- **Readout** (the existing `dl`): count, difference to the previous and to the analysed image, caveats.
- **Overlay**: an image in the series draws its own detections at once (`DetectionOverlay.tsx`, slider live), so `dotsOffImage` disappears. Otherwise one button "Count this image" **adds to the series**, without confirmation.
- **Use as analysis basis** is the separate confirmed action (today's dialog with `recountConcerns.ts`), without inference when the image is already counted.
- **Compare**: a `Toggle` that blinks between the shown and the analysed image; no swipe control. If space allows, a control-less `StockTrendChart` with the current image marked, click to jump.

**New building blocks: none.** Only recharts primitives in the existing chart file and new store state.

## 4. Open questions

**Engineer**

- Per-image cache (site, release, boundary, model, parameters) that survives re-detection: what invalidates it?
- Storing boxes with sweep bitsets per image: size, and where (DB table, not session JSON)?
- Progress and cancel over IPC: per-image events, abort within an image? Does the job continue with the dialog closed?
- Lifting both caps: how many versions per site, how slow is the metadata walk?

**Research**

- Is month-of-year sound with 10–30 unevenly spaced images? Is any trend line defensible?
- What makes counts comparable across years; should a quality score replace the binary caveat?

**Underwriter**

- Which figure matters: maximum, a high percentile, or median? Excluding uncertain images?
- May a scan ever change the risk basis by itself?
- How far back is relevant (ownership or lot changes); should users exclude images?
