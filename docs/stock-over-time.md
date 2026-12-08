# Vehicle stock over time: methodology

A single aerial image is a snapshot of a stock that turns over within weeks.
The image series of a site counts every archived image of the lot once and
keeps what the detector found, so the underwriter sees how full the lot was
on each day an image exists, the typical count and the highest count.

This note covers what the series measures, how an image enters the figures,
and what the risk model reads from it. The plan and the reasoning of the
four roles behind it are in `stock-over-time-plan.md` and
`stock-over-time-papers/`.

## Scope and decisions of the owner (December 2026)

- **Per site, on request.** A scan starts only from a site's detail page
  ("Scan all images"). There is no portfolio-wide scan and no dashboard
  batch; the dashboard tile "Stock over time" only shows sites that were
  scanned.
- **No risk-model change.** The point EAL, the exposure and every portfolio
  sum keep the site's own count N. The hail EAL's stock range
  (`risk-model.md`, "Stock range") reads the same eight newest sharp
  images by the same rules as before; the series only saves the detector
  runs. The figures of the series (typical, highest) are a view.
- **Historical outlines.** An image is counted inside the outline that
  applied when it was taken: the user can store earlier outlines with an
  end date (`boundaryPeriods`), and an image taken before that date uses
  it. Without periods every image uses today's outline.

## What is stored

One record per captured scene (`stock_scenes`, database migration 7), not
per Esri version: the scene key is the capture date plus the provider family
(`sceneKey`, `sceneFamily` in `shared/stock-series.ts`). Esri files one
satellite pass under several collection names and zooms; those copies share
a key and only the sharpest is counted (`distinctScenes`). An undated image
is keyed by its version and zoom.

Per scene the series stores the image, the scan status, the detector
(`activeModelId`), the capture radius and zoom, the share of tiles that
loaded, which building footprints the roof mask used, and every vehicle the
detector found anywhere in the capture at the lowest threshold: position,
score, corners, the set of sweep thresholds it survives at (0.10 to 0.80 in
steps of 0.01 plus the analysis's own) and the roof it stands on. The
vehicles are deflated into one blob per scene (`box-codec.ts`), a few
kilobytes per image.

Counts are derived, never stored (`deriveOnLot` in `derive.ts`): for any
threshold, any outline and the roof mask, from the stored vehicles. A
threshold change or a new outline needs no detector run. A scene is
**stale**, and counted again on the next scan, when another detector is in
use or its capture is too small for the outlines it is now counted with.

## How a scan runs

`stock-series/scan.service.ts`, IPC `stockSeries:scan`, `:cancel`,
`:get`, `:boxes`, `:stockRange`, progress on `stockSeries:progress`.

1. **Discovery.** The full Wayback history of the site point (z20 and z19,
   up to 200 versions, `waybackSiteHistory(…, full)`), reduced to one image
   per scene. New scenes are stored as `queued`.
2. **Footprints once per scan.** The roof-mask footprints (OSM and official
   buildings) are fetched once, with the analysis's deadlines, and mask
   every image alike.
3. **Per image**, newest first: the context capture around the site point
   (radius from the largest outline in use, as in the analysis), one
   detector sweep over every threshold, then the scene is saved as `done`
   with its vehicles. A capture with missing tiles is taken once more. A
   failed image is saved as `failed` with the reason; a failure on an image
   already counted keeps the old count.
4. **Queue.** One scan runs at a time; other sites wait in line. Cancel
   stops after the current image. Quitting keeps what was counted; the next
   scan counts only queued, failed and stale scenes. A scan of only some
   scenes (retry) is possible by key.
5. **Without a detection model** the scan is refused
   (`STOCK_SCAN_NEEDS_MODEL`): the area heuristic would repeat one estimate.

When a scan ends, the site's stock range (`detection.timeline`) is rebuilt
from the series (`stockRangeTimeline`) and the risk is rescored as before.

## Which images enter the figures

Every counted image is listed and drawn. Only **comparable** images enter
the typical and the highest count (`sceneComparability`):

| Class      | Rule                                                                   | In the figures   |
| ---------- | ---------------------------------------------------------------------- | ---------------- |
| comparable | ≤ 0.25 m, dated, every tile loaded at the image's zoom, roofs masked   | yes              |
| coarse     | up to 0.31 m, or no roof mask, or a capture zoom below the image's own | no, drawn hollow |
| shown only | coarser than 0.31 m, undated, or tiles missing                         | no, drawn small  |

The detector is trained on 0.10–0.20 m orthophotos; on 0.3–0.5 m satellite
scenes it misses vehicles, so a coarse image would set a minimum by how it
was captured, not by the stock. Coarse images may join after validation
(plan, "Validation").

## Quality record per image

Besides the comparability class, every counted image carries what limits
its count, shown in the table's tooltip:

- **Date precision** (`capturePrecision`): survey orthophotos in Esri's
  archive often carry a nominal date, the first of a month (the flight
  season) or of the year. Such dates read "Jul 2018" or "2018". Satellite
  passes and the state flight indexes give the day.
- **Stated positional accuracy** (`statedAccuracyM`, Esri's
  `accuracyM`; 99999 means unknown): Maxar scenes state 5–8.5 m, state
  orthophotos about 1 m.
- **Same picture twice** (`markDuplicates`): Esri publishes one picture
  under two dates now and then. An image with the same number of
  detections and the same count at every threshold as a newer listed one
  (at least five detections) is marked, shown only and kept out of the
  figures, so the picture counts once.
- Missing tiles, a coarser capture zoom, no roof mask, a stale count.

## Uncertainty band

Each count has a band (`sceneBandAt`), drawn as a bar through its dot and
given in the count's tooltip:

- **low**: the count at the threshold 0.10 higher, inside the outline
  shrunk by the edge margin;
- **high**: the count at the threshold 0.10 lower, inside the outline
  grown by the edge margin.

The edge margin (`edgeMarginM`) is the image's stated positional accuracy
within 1–10 m, 3 m where none is stated. It replaces co-registering the
images: a shift of the image by its accuracy moves vehicles within this
margin into or out of the lot. Distances are measured to every ring of the
outline (`distanceToOutlineM`). The band says how much of a count rests on
borderline detections and vehicles at the lot edge; it is not a
statistical confidence interval and does not enter the figures or the risk
model.

## Figures

- **Typical stock**: the median count of the comparable images at the
  chosen threshold.
- **Highest count**: the highest count among the comparable images, with
  its date and the number of images it is the highest of. It is the
  maximum of the images that exist, not of the stock: a lot photographed
  three times has a 73 % chance that none of the three caught one of its
  fullest 10 % of days. The UI never calls it "maximum stock".
- **Lowest count**: likewise, the lowest comparable count.

All figures follow the session's stock view threshold (the slider); the
risk model keeps the analysis's own threshold.

## On the map

With a site selected and its lot in view, the layer panel's image version
section carries the series (`SeriesImageControl.tsx`):

- **Counts in the version list.** Each archived version shows the stored
  count of its image at the stock view threshold, where the series has
  one.
- **Stepper.** "Older image" and "Newer image" walk through the site's
  images, newest capture first (the series where it was scanned, else the
  archive list of the map centre); stepping past the newest returns to the
  automatic image. The stepper stays while the map still looks a version
  up.
- **Stored vehicles at once.** For an image the series has counted, the
  map draws its stored vehicles (IPC `stockSeries:boxes`) in place of the
  site's own dots, without a detector run, and the threshold slider shows
  and hides them as with the threshold preview. A readout gives the count,
  the difference to the next older dated image and to the image of the
  site's count, and the comparability class.
- **Count this image.** An image the series has not counted is added and
  counted in a few seconds: the scan request carries the image itself
  (`images`), so the archive is not looked up again when every wanted key
  is known.
- **Compare.** "Compare with the older image" switches the map between the
  image in view and the next older counted one every second.

Making an archived image the count basis stays "Count vehicles on this
image" (one detector run, confirmed, with undo): the series keeps no
vehicle classes, and the hail EAL splits the stock by class, so a count
basis from stored positions alone would lose the class split.

## Filter order

The roof mask keeps a roof whose detections are packed like a parking deck,
and how many it sees depends on whether the outline is applied first. The
series and the map use **mask first** (roofs judged on the whole capture,
then the outline), as the analysis and the threshold preview do. The stock
range the risk model reads uses **outline first**, as it always did, so its
input is unchanged. On most sites both give the same count; they differ
only where a roof straddles the outline.

## Tests

`derive.test.ts` (both filter orders against `excludeRoofDetections` and
`filterDetectionToBoundary`, outline periods, thresholds), `scan.service.test.ts`
(fake archive and fake detector: discovery, resume, cancel, failure keeps a
count, stale scenes, the queue), `stock-series.test.ts` (scene key,
comparability, figures), and `vehicle-timeline.service.test.ts` for the
capture retry.

## Limits

The series counts open-air vehicles seen from above on the days an image
happens to exist. It cannot see stock under roofs, canopies or hail nets,
cannot tell stock from customer and staff cars, and says nothing about days
without an image. Images are years apart and from different seasons;
differences mix stock variation with image quality, shadows, boundary fit
and site changes. Only the context capture is counted (at most 190 m around
the point, more for a large outline). Esri's terms on automated counting of
Wayback imagery and storing derived boxes are not settled (plan, "Open
decisions"); the series is therefore per site and not exported. This is a
screening estimate, not a stock audit and not an engineering, legal or
insurance decision.
