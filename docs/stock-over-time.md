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
   up to 200 versions, `waybackSiteHistory(…, full)`) and, in NRW and
   Bayern, the flights of the state's orthophoto archive over the point
   (`stateArchiveCandidates`, "State archives" below), reduced to one image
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

## State archives

NRW and Bayern publish every orthophoto flight since the 1950s (NRW) and
2003 (Bayern) as open WMS layers, one per year, with an info layer that
lists the flights over a point with their day (`shared/state-dop-archive.ts`,
checked in December 2026):

| State  | Service                                                              | Years scanned | Resolution                          | Licence        |
| ------ | -------------------------------------------------------------------- | ------------- | ----------------------------------- | -------------- |
| NRW    | `wms.nrw.de/geobasis/wms_nw_hist_dop`, `nw_hist_dop_{year}`          | 2000–2024     | from the info answer (0.1–0.3125 m) | dl-de/zero-2-0 |
| Bayern | `geoservices.bayern.de/od/wms/histdop/v1/histdop`, `by_dop_{year}_h` | 2003–2025     | 0.4 m until 2005, 0.2 m since 2006  | CC BY 4.0      |

- **Discovery**: one text/plain GetFeatureInfo per state and site
  (`archiveInfoUrl`; NRW one layer in WMS 1.3.0, Bayern one info layer per
  year in WMS 1.1.1), cached for seven days like the other imagery
  metadata. Flights before 2000 (scanned film) and black-and-white flights
  (NRW "Photometrie PAN") are left out; where two tiles of one year meet at
  the point, the later day is kept. An archive that does not answer adds
  no images; the scan goes on with Esri's.
- **One scene per flight**: an archive flight is keyed `date|survey:NW`
  (or `:BY`), apart from Esri's copy of the same flight (`date|survey`).
  When a counted archive flight and an Esri survey image are both in the
  series, the Esri image is marked as a copy and shown only, so the flight
  weighs once (`surveyCopyOf`): a day-exact Esri date matches the flight of
  that day, a nominal one (first of a month or year) the flight of its
  year. The archive holds one flight per year at a point, and Esri's
  nominal month need not be the flight's (Siegburg: Esri "2023-03-01", the
  state's index 4 May 2023, both 57 vehicles). Esri's copy is still
  counted: the stock range below reads it.
- **Time**: an archive flight is captured from WMS tiles the state
  renders on request. Measured on 8 December 2026: a Bavarian site with
  10 flights and 5 Esri images took about 12 minutes (roughly 50 s per
  flight, tiles not cached); in NRW the flights came at a pace similar to
  Esri's images.
- **Dates**: the state's own flight day. A date on the first of a month is
  read as a month (NRW lists "2023-03-01" for its 2023 flight), like
  Esri's nominal survey dates.
- **Not in the stock range or the automatic choice**: archive flights are
  candidates of the series only. `stockRangeTimeline` skips them, and
  `selectImagery` never sees them, so a site's own count and its risk
  figures stay as they were.
- **On the map**: the stepper and the version list (group "State archive")
  draw a flight from its year layer (`candidateStateService`). A flight
  can be counted from the stepper; "Recount vehicles" and the
  live threshold preview are not offered on it, because both would count
  the automatic image.

### Smoothing of coarse flights

The archive services enlarge a coarse flight to the requested tile by
repeating pixels: a car of 0.4 m pixels arrives as hard blocks. The detector
never saw such blocks in training and misses about half of the vehicles.
Since 26 December 2026 a flight of a state archive coarser than 0.25 m
(`DETECTION_MAX_RESOLUTION_M`; NRW 0.3125 m, Bayern 0.4 m until 2005) is
smoothed with a Gaussian of 0.375 native pixels before it is counted
(`blockSmoothingM`: 0.12 m and 0.15 m on the ground).

| Check                                                         | Without | With  |
| ------------------------------------------------------------- | ------- | ----- |
| Validation tiles made blocky at 0.40 m, WAPE at 0.55          | 47.6 %  | 7.4 % |
| Validation tiles made blocky at 0.3125 m, WAPE at 0.55        | 23.3 %  | 5.9 % |
| Bayern 2004, 0.4 m, app capture at 0.55 (counted blind: 34)   | 13      | 33    |
| Bayern 2005, 0.4 m, app capture at 0.55 (counted blind: 35)   | 16      | 34    |
| NRW 2007, 0.3125 m, app capture at 0.55 (counted blind: 27.5) | 26      | 26    |

The error hardly changes between 0.25 and 0.45 native pixels, so the value
is not tuned to these images.

- **Only these images.** Sharp flights, Esri's images and the site's own
  count are not smoothed: on sharp tiles smoothing costs precision.
- **Recount.** Each count stores the smoothing it was made with
  (`smoothingM`). A coarse flight counted before has none, is listed as
  outdated and is counted again by the next scan. Hand counts and reviews
  stay.
- **On record.** The method line of the detection names the smoothing.
- **No figure changes.** The flights known to be this coarse (0.3125 m and
  0.4 m) are shown only (table below). The typical and highest count, the
  boundary cascade, the stock range and the EAL do not read them.
- **Limits.** Three real images, each counted on one 64 m tile by two AI
  counters, not by people; the sites also appear in the training data with a
  newer image. Validation tiles are artificial. Smoothing does not bring back
  detail: smeared or low-contrast images stay unreliable. If a service starts
  to enlarge smoothly, the rule has to be measured again.

## Which images enter the figures

Every counted image is listed and drawn. Only **comparable** images enter
the typical and the highest count (`sceneComparability`):

| Class      | Rule                                                                   | In the figures |
| ---------- | ---------------------------------------------------------------------- | -------------- |
| comparable | ≤ 0.25 m, dated, every tile loaded at the image's zoom, roofs masked   | yes            |
| coarse     | up to 0.31 m, or no roof mask, or a capture zoom below the image's own | no, pale bar   |
| shown only | coarser than 0.31 m, undated, or tiles missing                         | no, pale bar   |

The detector is trained on 0.10–0.20 m orthophotos; on 0.3–0.5 m satellite
scenes it misses vehicles, so a coarse image would set a minimum by how it
was captured, not by the stock. Coarse images may join after validation
("Validation" below).

## Review per image

Every counted image can be reviewed by hand on the dashboard's image table
(`SceneReviewForm.tsx`, IPC `stockSeries:review`, table
`stock_scene_reviews`):

- **Excluded**, with a reason: not the lot, obstructed (clouds, snow,
  shadow), construction, miscounted or other. An excluded image is shown
  only and leaves the figures and the used area.
- **Hand count**: the number of vehicles counted by eye. It replaces the
  detector's count at every threshold and has no band, since it does not
  rest on borderline detections. A hand count counts even when the
  detector's count is stale, and the image leaves the used area (its
  vehicles are not placed).
- **Note**, up to 500 characters.

A review is stored per image key and survives a recount; an empty review
is deleted. The stock range of the risk model does not read reviews.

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
- **Range**: the lowest and highest comparable count, in the typical
  stock's hint.
- **Development** (`stockTrend`): the highest comparable count of the
  first year with one against that of the last, as a change in percent;
  within ±10 % (`TREND_STEADY_SHARE`) it reads "steady". A plain
  comparison of two years, not a fitted trend: one busy or empty day at
  either end moves it. Shown only from the _indicative_ grade on (at least
  3 comparable images, two years).

**Year view.** The chart has one bar per calendar year (`stockByYear`),
up to the year's highest comparable count; a year with only coarse or
shown-only images gets a pale bar, a year without an image an empty slot,
so gaps in the archive stay visible. A bar selects its image; "Show this
image on the map" opens it there with its stored vehicles. The full list
with classes, bands, review and retry is folded under "All images".

- **Evidence** (`evidenceGrade`): fewer than 3 comparable images is
  _insufficient_ (the figures are shown but rest on too few days, and the
  highest count is not called confirmed or single); 3–7, or fewer than 5
  years between the first and last, is _indicative_; 8 or more over at
  least 5 years is _supported_. The grade describes how many days were
  seen, not how good the detector is.
- **Peak confirmed**: the highest count is called confirmed when a second
  comparable image comes within 20 % of it (`PEAK_CONFIRM_SHARE`); a single
  high image may be a sale event, a delivery or a miscount.

All figures follow the session's stock view threshold (the slider); the
risk model keeps the analysis's own threshold.

## Earlier outlines

A lot changes over twenty years: a showroom extension, a bought
neighbouring plot, a new car park. Under the image table, "Earlier
outlines" (`BoundaryPeriodsEditor.tsx`) lists the site's outline periods
and adds one: the user picks a date and keeps today's outline for the
images before it, then edits the outline for the newer images on the map
as usual. An image is counted in the outline of the first period that ends
after its capture date, otherwise in the current one (`outlineFor`). A new
period must end after the latest existing one; at most
`BOUNDARY_PERIODS_MAX` periods are kept. Changing periods saves the
session without rescoring: the risk model reads the current outline only.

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
  and hides them as with the threshold preview. The map loads them itself
  (`useSeriesImageVehicles`), so they show with the layer panel closed,
  for an image opened from the detail dialog too. While an archived image
  without stored vehicles is shown, the site's own dots are not drawn at
  all: they were counted on another image and would sit on empty stalls.
  An image opened from the dialog is framed on its lot. A readout gives the count,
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

### Used area

The layer panel's "Used area (image series)" toggle (`UsedAreaLayer.tsx`, IPC
`stockSeries:usedArea`) draws 5 m cells over the lot, shaded by the share
of images in which a vehicle stood in the cell at the stock view
threshold. Each image counts a cell once. Only comparable survey
orthophotos enter (`usedAreaScene`: state archive flights and Esri's copies
of survey flights, not stale, not excluded, no hand count); satellite
scenes state 5–8.5 m positional accuracy, too coarse for 5 m cells. The
layer needs at least three such images and otherwise says how many there
are. It shows where stock stood on the days photographed, not where it
always stands, and does not enter any figure or the risk model.

## Site report and ranking

**Site report.** The location report PDF ("Report" in the site details)
adds a section "Vehicle stock on archived state aerial images" when the
site's series holds a counted state flight (`exportedSeries`). It lists
the state flights, newest first, at each image's standard threshold (a
hand count where the user gave one), with class and band, and the figures
over these flights alone. Counts from Esri images, Esri's copies of state
flights included, stay in the app (`exportableScene`): Esri's terms on
passing on counts derived from Wayback imagery are not settled. The
section says how many counted Esri images were left out and carries the
attribution the state licences ask for (dl-de/zero-2-0, CC BY 4.0). The
report request carries the portfolio id; the main process reads the
stored series itself (`reportStockSeries`). The stock range line of the
EAL derivation is unchanged.

**Ranking.** The dashboard tile "Stock on archived images"
(`SeriesRankingPanel.tsx`, IPC `stockSeries:sites`) lists the sites whose
series was scanned by hand, with comparable images, typical stock, highest
count (confirmed or single), evidence grade, and the highest count against
a reference: the vehicles of the hail EAL (`hailVehicleBasis`) or the
vehicles the declared portfolio value stands for (declared value ÷ vehicle
value from the parameters). Sites are ordered by how far the highest count
lies above the reference (`rankByRatio`); sites without one come last. The
figures follow the stock view threshold. There is no portfolio-wide scan:
a site enters the ranking once its series was scanned in its details.

## The boundary

A scanned series is evidence for the site's outline as well: a new
analysis of the site reads the vehicles of every usable archived image
(`archiveVehicles`), and the boundary cascade drops joined parcels no
image shows in use and joins bordering parcels in use with the site on
most images. The rules, how they were set and their blind check are in
`docs/boundary-model.md`, "Archive images". The figures above are not
affected; the series is never scanned for the boundary alone.

## Validation

No number existed for how well the detector counts on Esri's archive or
on satellite scenes; the benchmark covers state orthophotos only. The
ranking tile's "Vehicle detection against hand counts" (`SeriesValidation.tsx`,
`shared/stock-validation.ts`) measures it from the user's hand counts:
every image of a scanned site that carries a hand count (and is neither
excluded nor stale) is a sample, with the detector's own count at the
image's standard threshold beside it. The hand count is made in the
image table, inside the outline valid at the capture date, so both count
the same vehicles.

Per comparability class and per source (state flights, Esri aerial
images, satellite images) it gives:

- **Bias**: Σ(detector − hand count) / Σ hand count;
- **Mean error** in vehicles;
- **Within 20 %**: share of images the detector counts within 20 % of the
  hand count;
- **Range holds**: share of images whose uncertainty band contains the
  hand count;
- **Result**: a group meets the bar from 12 sites
  (`VALIDATION_MIN_SITES`) with at most ±10 % bias and 80 % of its images
  within 20 %. The plan counts the 80 % per site; per image is the same
  with one hand-counted image per site and class, and stricter where a
  site has several. With fewer sites the result says so.

The **free check** pairs Esri's copy of a state flight with the state's
own image (`copyPairs`, only `surveyCopyOf` links: Esri's "same picture
twice" duplicates match by construction). One flight published twice
should give the same count; on the first NRW site the five pairs differed
by 0.8 vehicles on average, all within 20 %.

The plan asked for 24 new labellings in the training studio. Box labels
there need tile exports and the studio; a hand count per image measures
the same quantity the series reports (vehicles on the lot), needs no new
tool, and accumulates as the user reviews images, so it replaces them.
Box-level labels for retraining stay with the training studio.

**Coarse images stay out of the figures.** The readout does not change
which images enter the typical and highest count: a class that meets the
bar is admitted only by a methodology change with its own note and
tests. Nothing here enters the risk model.

**Per site, in the review queue.** The same samples, copied into the site
after each hand count and each scan (`handCountsFromScenes`,
`shared/review-signals.ts`), put a site in the review queue as
"Abweichung zur Handzählung" when the detector misses one hand-counted
image by more than 20 % ([ai-features.md](./ai-features.md), "Review
points from observations"). This needs no AI and changes no figure.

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
count, stale scenes, coarse flights counted before the smoothing, the queue, reviews kept through a recount, the used
area), `stock-series.test.ts` (scene key, comparability, figures, evidence
grade, confirmed peak, exclusion and hand count, export extract, ranking
order), `stock-validation.test.ts` (samples, bias and the bar, copy
pairs), `location-report.service.test.ts` (series section of the report), and `vehicle-timeline.service.test.ts` for the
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
decisions"); counts from Esri images therefore stay in the app, and only
the states' own flights reach the site report. This is a
screening estimate, not a stock audit and not an engineering, legal or
insurance decision.
