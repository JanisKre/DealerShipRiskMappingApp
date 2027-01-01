# Boundary model

How the app decides where a dealership's operational lot is, how good that
answer is, and how to measure whether a change made it better.

This document covers the _lot boundary_ only. The risk model that consumes the
resulting area lives in [risk-model.md](risk-model.md); the vehicle detector
that runs inside the boundary is in
[detection-benchmark.md](detection-benchmark.md).

## What the boundary is meant to be

The **operational lot**: the contiguous area a dealership actually uses —
display forecourt, customer and staff parking, workshop yard, and the buildings
between them.

It is deliberately _not_:

- a **cadastral parcel**, which is a legal unit. Dealerships routinely occupy
  several adjacent parcels, or only part of one.
- a **building footprint**, which is the showroom, not the lot.
- a **single OSM parking polygon**, which is usually one bay of several.

That gap is the central design constraint: the shape we want is normally the
_union_ of things several sources each describe partially, bounded by roads,
fences and greenery. No source publishes it directly.

## Measuring quality

`npm run benchmark:boundary` (in `desktop-app/`) scores the engine against
`resources/benchmarks/boundary-public-fixtures.json` — real, publicly mapped
`shop=car` areas from OpenStreetMap, regenerable with
`scripts/build-public-boundary-fixtures.mjs`. See
`resources/benchmarks/LICENSES.md` for licensing and for what these references
are and are not. Since 19 November 2026 this is version 2 of the set (76
lots); every figure in this document dated earlier was measured on version 1,
of which 8 of 17 references were showroom roofs — see
["Reference set v2"](#reference-set-v2-november-2026) before comparing
numbers across that date.

Reported metrics come from `src/main/services/boundary/boundary-benchmark.ts`:

| Metric                 | Reads as                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| mean IoU               | overall shape agreement                                                                                       |
| mean Boundary-F1 @ 2 m | how closely the _outline_ tracks the reference                                                                |
| mean coverage          | share of the true lot that was captured; `1 − coverage` is the **missing share**                              |
| coverage ≥ 90% rate    | share of sites essentially fully captured                                                                     |
| mean excess share      | area of the result outside the reference, as a share of the reference: **what was taken that is not the lot** |
| mean area bias         | `predicted/reference − 1`; **positive means too large**                                                       |
| calibration MAE        | how far stated confidence is from realised IoU                                                                |

IoU and area bias mix two different faults. A result twice the size of the
lot and a result half its size both score an IoU of 0.5; the missing share
and the excess share tell them apart, and they are what a reviewer sees as
"cut off" and "too much".

The replay and the live run also report what no overlap score shows
(`replayDiagnostics`, `boundary/boundary-replay.ts`):

| Diagnostic                            | Reads as                                                                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| buildings cut by the outline          | footprints of at least 50 m² with 15–85 % of their area inside the result — an outline that runs through a building |
| reference vehicles inside             | of the detected vehicles standing on the reference, how many the result holds                                       |
| result vehicles outside the reference | vehicles the result counts that are not the dealer's by the reference                                               |

The vehicle figures matter most for the risk figure: what a dealership
insures against hail is the stock standing outside, and the boundary's job
is to decide which vehicles count.

Overlap is measured on a **0.5 m raster** (`polygonRasterIoU`). The older
`approximatePolygonIoU` clamps to a 200×200 sample grid, which over a 400 m
site is 2 m per cell — the same magnitude as the 2 m tolerance the Boundary-F1
metric reports against, so it could not resolve the errors it was meant to
measure. `approximatePolygonIoU` remains in use for the cheap in-pipeline
`sourceAgreement` signal, where that precision is not needed.

### Strata

Results are reported three ways: **all**, **tuning**, and **hold-out**. The
hold-out stratum is what decides whether a change is an improvement. Splitting
is **geographic**, by region — not random — because two dealerships a few
hundred metres apart share imagery, cadastre service and mapping conventions,
so a random split leaks.

### What the public set deliberately does not measure

The benchmark calls detection with **coordinates only** — no name, no address —
even though the fixtures carry both.

That is not an oversight. The reference polygon _is_ the OSM object; passing its
name to an address-matching provider would have that provider look up that exact
object and hand it back, producing an IoU near 1.0 that measures nothing. The
public set therefore scores the coordinate-only path, which is the honest
setting for it.

The consequence is that identity-matched sources — `nominatim-polygon`, and OSM
name matching inside `scoreOsmBoundary` — contribute nothing here by
construction. Their value can only be measured on the manual-correction set,
where the name and address come from the user's own portfolio rather than from
the reference.

### Ground truth from manual corrections

`scripts/export-boundary-groundtruth.mjs` turns saved manual boundary edits
into a second evaluation set: each corrected site yields the polygon the engine
produced and the polygon a human decided was right.

This set is **biased** and must be reported separately. Users only correct
boundaries they _noticed_ were wrong, so it over-represents visible failures
and is silent about boundaries that were quietly wrong. It is also
customer-derived: the script refuses to write anywhere inside the git working
tree, and `*.local.json` is gitignored.

## Baseline: the engine before this work

Measured on the 17-site public set (version 1, with its eight roof
references), engine as of v0.2.1. Recorded in
`resources/benchmarks/boundary-baseline.json`.

|                    | all (n=17) | tuning (n=13) | hold-out (n=4) |
| ------------------ | ---------- | ------------- | -------------- |
| mean IoU           | 0.331      | 0.334         | 0.323          |
| mean Boundary-F1   | 0.181      | 0.215         | 0.073          |
| mean coverage      | 0.677      | 0.664         | 0.718          |
| coverage ≥ 90%     | 0.294      | 0.308         | 0.250          |
| outline within 2 m | 0.059      | 0.077         | 0.000          |
| mean area bias     | +0.900     | +0.772        | +1.317         |
| calibration MAE    | 0.399      | 0.394         | 0.413          |

Read plainly: the predicted lot overlaps the true lot by about a third, is on
average **90% too large**, its outline is almost never within 2 m, and
**every one of the 17 sites was flagged for manual review**. Confidence is
badly calibrated — the engine reports ~0.8 where realised IoU is ~0.33.

Winning source: `alkis` on 11 sites (all in the seven states with a cadastre
service), `synthetic` — the 100 m fallback octagon — on the remaining 6.

## Findings this baseline exposed

**1. The OSM semantic provider returned nothing, ever.** The reference
polygons in the benchmark _are_ OSM `shop=car` ways; the pipeline queries OSM
for exactly that tag; and it still never produced a candidate.

The cause is the Overpass output statement. `fromOsm` ended its query with
`out geom center tags;`. Queried directly, that statement returns the expected
38 elements around a test site — including the exact reference way — but **not
one of them carries a `geometry` array**. `fromOsm` then drops every element at
its `e.geometry && e.geometry.length >= 3` filter and returns an empty list.
`out` takes at most one geometry mode, and combining `geom` with `center` (and
the `tags` verbosity, which omits coordinates) does not yield full geometry.
The fix is the plain `out geom;` that `fromOsmBuildings` already used — which
is why building candidates worked while the semantic dealership lookup did not.

This is the single most consequential finding in the baseline: the source that
maps the operational lot directly was inert, so the engine was choosing between
a cadastral parcel and a drawn circle.

Both halves of that were observed against the live service. `out geom` is what
`scripts/build-public-boundary-fixtures.mjs` uses, and it returned full rings of
16-53 points for all 17 fixtures. The shipped `out geom center tags;` returned
38 elements around a test site — including the exact reference way — and not
one `geometry` array among them.

**2. Outside the seven cadastre states there was no vector source at all.**
With OSM inert, sites in Bayern, Hessen and Austria fell straight through to
the synthetic octagon — a fixed 100 m ring drawn around the geocoded point.

**3. Cadastre alone over- or under-shoots badly.** Where ALKIS did win, the
single containing parcel ranged from 449 m² against a 6,889 m² reference to
33,496 m² against a 9,570 m² one. Both failure directions are the same root
cause: a dealership is not one parcel.

**4. Confidence did not track accuracy.** ALKIS candidates carry a fixed 0.9
prior, so sites reported ~0.8 confidence at ~0.3 IoU. A calibration MAE of 0.40
means the number cannot be used to triage review.

## Workflow at a glance (current, cascade v16)

One analysis decides the lot in six steps. The sections below record how each
rule came about; this is what runs today.

1. **Point.** The geocoded or given position. Where the cadastre publishes
   addresses and the point lies on a street or a foreign plot, it moves to
   the parcel with the dealership's address (v9). A road parcel is never
   the parcel at the point: without an address parcel the site starts from
   the plot beside the road that holds the most vehicles (v13).
2. **Image and vehicles.** One aerial image of 125 m around the point; the
   vehicle model runs on it; roofs are masked. When the site, or a parcel in
   doubt at its edge, reaches beyond that image, the analysis takes the
   190 m image and decides again (v16).
3. **Cadastre.** Parcels around the point (all 16 states; Bayern from the
   parcel map, with open land inside a parcel as a unit of its own, v12),
   building footprints, and a vegetation raster from the same image.
4. **Evidence.** For every parcel bordering the parcels chosen so far: how
   much border they share and whether a hedge, a wall or open ground lies
   on it, whether a building stands on both, how many vehicles stand on it
   and whether the rows of the lot at the point run onto it, its house
   number and its land use (`site-graph.ts`).
5. **Parcels of the site (stage 1).** The parcel at the point; then, one at
   a time, the bordering parcel the site model gives the highest
   probability, while one reaches 0.4 (`site-model.ts`, "Site model"
   below). There is no reach limit around the point. Roads never join;
   plots the site all but encloses do.
6. **Outline.** The union of the chosen parcels, holes filled. **The outline
   consists of cadastral lines only**: nothing is cut off or added by what
   the image shows (v12). A building is not divided: a footprint that lies
   mostly on the chosen parcels, and the building at the point, is in the
   result whole, along its own outline (v14).

A parcel that joined below 0.5, or stayed out at 0.3 or more, is a doubt: the
result then carries the partial confidence, goes to review, and the site
without the first ("sure parcels only") and with the second ("with doubtful
neighbouring parcels") are offered as alternatives.

When step 5 has no parcel at the point, or no vehicle lot stands on the
parcels, the fallbacks apply in order: the outline of the vehicle lot
(stage 2), a cached OSM dealer area (stage 3), the same parcels without a
vehicle lot (stage 4), a circle or marker (stage 5). Every result carries
its stage, a trace of reasons, a fixed confidence per stage and review flags.

## Source cascade (current engine)

The app runs the **source cascade** (`src/main/services/boundary/cascade.ts`;
its stages and helpers are in the `cascade-*.ts` files next to it, which
`cascade.ts` re-exports, so the file references below still resolve).
This section describes version 2; version 3 keeps its structure and changes
the rules listed under "Cascade v3" below. Version 2 (`CASCADE_VERSION` 2) lets the **detected vehicles decide how far the
site reaches and the cadastre decide its shape**.

### Why vehicles

Version 1 asked OSM first, then ALKIS, then OSM parking. In practice it almost
always returned a single ALKIS parcel, for two reasons:

- **OSM was not available.** The public Overpass servers answer "at capacity"
  most of the time and ask automated clients to run their own instance, so
  stages 1 and 3 rarely ran, and joining small parcels depended on OSM parking.
- **A parcel is not the lot.** Dealers use several adjacent plots (a showroom
  plot and a yard plot), or one plot of a larger dealer centre. No map source
  records which plots a dealer actually uses.

What a dealership insures against hail is the stock standing outside, and that
is exactly what the aerial image shows. The analysis detects the vehicles anyway
(`detectVehiclesInContext`, about 2–3 s), so version 2 builds on them.

### Stages

Each stage has **one acceptance rule**, and the first stage that accepts wins.

| Stage | Result                                                                                                                | Accepted when                                                                   | Confidence                                                      |
| ----- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1     | Parcel at the point plus every adjacent parcel (shared edge) on which ≥ 10 lot vehicles stand; grows parcel by parcel | a vehicle lot exists, the parcel at the point is ≤ 30,000 m²                    | 0.75 when the parcels hold ≥ 80 % of the lot vehicles, else 0.6 |
| 2     | Outline of the vehicle lot                                                                                            | no usable parcel at the point, ≥ 20 lot vehicles                                | 0.55                                                            |
| 3     | OSM dealer area — only when OSM is already cached                                                                     | contains the point, or matches name/address within `boundaryNearPointDistanceM` | 0.45–0.65                                                       |
| 4     | Parcel at the point                                                                                                   | no vehicle lot seen, 300–30,000 m²                                              | 0.4                                                             |
| 5     | Synthetic circle of `syntheticBoundaryRadiusM`                                                                        | always                                                                          | 0.1                                                             |

**Vehicle lot.** Vehicles within 120 m of the point (80 m until cascade
v17) are clustered by single
linkage with gaps of at most 12 m: a parking row links across an aisle, a lot
across a road does not. A cluster belongs to the site when it has at least
3 vehicles and comes within 25 m of the point or stands on the parcel at the
point. Detections on roofs are masked first (docs/official-buildings.md).

**Parcels (stage 1).** Street-like parcels (narrower than 20 m and more than
six times as long as wide) never join, so a site never jumps a road. Growth
stops at `boundaryMaxAreaSqm`.

**Outline (stage 2).** Each vehicle is stamped on a 1 m raster as a 20 m disk
and the mask is shrunk again (a morphological closing). That fills aisles,
empty bays and a showroom between rows, follows an L-shaped lot, and ends
about 10 m beyond the outermost vehicles. The outline is squared up along the
lot's axis. With fewer than 20 vehicles the stock was not seen, and the
outline of a few cars would be far too small, so the stage declines.

**OSM is never waited for.** The analysis uses OSM only when it is already
cached (`OSM_WAIT_MS` 0). The request runs in the background for up to 60 s
(`OSM_EVIDENCE_BUDGET_MS`) and fills the cache for the website lookup and
stage 3 of a later analysis. Since v20 its buildings count only where no
official footprint is at hand, and a result that OSM could still change says
so ("Cascade v20").

**Review.** The confidence values are fixed priors per stage, not calibrated
probabilities. Only stage 1 with good vehicle coverage clears the default
review threshold (`boundaryReviewConfidence` 0.7). A result is also reviewed
when more than five vehicles stand within 15 m outside it
(`vehiclesOutsideNearby`), which usually means a clipped lot.

**Alternatives.** Later stages still run, and every geometry they produce is
kept in `candidates`, so a reviewer can switch with one click. `quality.reasons`
carries one line per consulted stage, for example "parcel at the point + 2
adjacent parcel(s) hold 67 of 69 lot vehicles (97%)".

### Measured

`npm run benchmark:boundary`, 17 public sites, 10 November 2026. Each site ran
like an analysis: context image, detection, boundary; OSM not cached.

|                                                     | mean IoU, all | tuning (13) | hold-out (4) | mean area bias |
| --------------------------------------------------- | ------------- | ----------- | ------------ | -------------- |
| Cascade v1 (reference hidden, OSM partly reachable) | 0.298         | 0.290       | 0.323        | 0.86           |
| Parcel or circle only (v2 without vehicles)         | 0.322         | 0.322       | 0.323        | 0.91           |
| **Cascade v2**                                      | **0.446**     | **0.474**   | **0.358**    | 1.02           |

Winning stage: 11 sites parcels with vehicles, 4 vehicle outlines, 2 circles.
Vehicle parcels lifted the sites where the lot spans several plots the most
(for example 0.19 → 0.78 and 0.27 → 0.85).

**How the limits were set, and what that means for the numbers.** The limits
were compared offline on the stored inputs of these 17 sites
(`BOUNDARY_BENCHMARK_DUMP`). The first version (150 m reach, 3 vehicles per
joined parcel, 4 m outline margin) scored 0.332 with an area bias of 1.6: lots
chained across business parks, and outlines were too tight. The chosen values
are round numbers that removed those two failures. The hold-out sites were
looked at during that comparison, so **0.358 is not an independent hold-out
result**. A fair check needs new sites.

**Limitations.**

- Vehicles under trees or in shadow, and stock in a hall, are not seen. An
  empty lot (a Sunday image, a new site) falls back to the parcel.
- A neighbour's customer car park joins when it shares an edge and holds ten
  or more cars; the 120 m reach limits but does not prevent this in retail
  parks.
- Parcels follow legal lines. Part of a joined parcel can belong to another
  use.
- Without a cadastre the result is an outline of the vehicles, not a surveyed
  boundary; the showroom is only included when it lies between rows.
- The references are OSM dealer areas, a proxy for the operational lot (see
  "What the public set deliberately does not measure").

### Fallback circle (stage 5)

When no stage accepts, the boundary is a regular octagon around the point:
eight corners, so at most eight points to drag. Its sides lie at
`radius · cos(22.5°)` from the centre (92 % of the corner radius).

**Target (QA, November 2026).** The octagon should hold the whole lot on at
least 90 % of a sample of dealerships, so a reviewer only has to shrink it.

**Method.** For each of the 17 public fixtures,
`syntheticRadiusToCover` computes the smallest corner radius whose octagon
around the fixture point holds every vertex of the reference polygon. The
default is the smallest 10 m step at which at least 90 % of the sites are
fully held. `synthetic-calibration.test.ts` recomputes this offline on
every test run and pins the default, and checks the formula against the
octagon that is actually drawn.

| Corner radius                       | Sites fully held    |
| ----------------------------------- | ------------------- |
| 100 m (default until November 2026) | 6 of 17 (35 %)      |
| 120 m                               | 10 of 17 (59 %)     |
| 150 m                               | 14 of 17 (82 %)     |
| **160 m (default)**                 | **16 of 17 (94 %)** |
| 240 m                               | 17 of 17            |

Radius needed per site (m, sorted): 57, 72, 76, 79, 81, 95, 103, 110, 110,
119, 128, 141, 148, 150, 155, 159, 230. The one site above 160 m is a
57,755 m² lot in Dresden.

**Re-measured on reference set v2 (19 November 2026).** The 17 fixtures
above included eight showroom roofs, which are small and easy to hold. On
the 76 lots of version 2:

| Corner radius       | Sites fully held    |
| ------------------- | ------------------- |
| 100 m               | 34 of 76 (45 %)     |
| 120 m               | 44 of 76 (58 %)     |
| 150 m               | 61 of 76 (80 %)     |
| **160 m (default)** | **66 of 76 (87 %)** |
| 190 m               | 70 of 76 (92 %)     |
| 240 m               | 76 of 76            |

The default therefore misses the 90 % target by three points; 190 m would
reach it. It has not been changed: a 190 m octagon is 41 % larger again
and takes in that much more of the neighbours. `synthetic-calibration.test.ts`
pins both figures.

**Limitations.**

- The fixture point is the centre of the reference polygon. A geocoded
  address usually sits nearer the street or the showroom, so in practice
  the octagon holds the whole lot less often than 94 %. No sample with real
  geocoded points and reviewed lots is in the repository yet; the manual
  corrections export (`scripts/export-boundary-groundtruth.mjs`) can provide
  one.
- 17 sites is a small sample; one site more or less moves the share by six
  points.
- A larger octagon also covers neighbours. A 160 m octagon is about
  72,400 m², between seven and eight times the median fixture lot (9,570 m²), so
  vehicles of neighbouring lots are counted and the area-based capacity is
  far too high until the boundary is corrected. This is why every fallback
  boundary is flagged for review, drawn dashed and listed under the
  "Fallback boundary" filter.
- Sessions that still carry the old default of 100 m move to 160 m when
  loaded; a radius someone set deliberately is kept. Existing boundaries
  change only when a location is analysed again.

## Cascade v3 (November 2026)

`CASCADE_VERSION` 3. A 15-site audit on 13 November 2026 traced the weak
results of v2 to a handful of rules; v3 changes those rules and nothing else.
The stages, their order and their acceptance rules stay as above, except
where listed here.

### What changed and why

| #   | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Where                                                                      | Failure it addresses                                                                                                                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **Complete cadastre.** Parcel queries page with `startIndex` (up to 4 × 250 features). A page that adds nothing new means the service ignores paging (Niedersachsen does); then a second query with 100 m radius is merged in. `completeRadiusM` records how far the answer is complete; a capped answer without the parcel at the point flags `cadastreIncomplete`.                                                                                                                                                                    | `alkis.service.ts` `fetchParcelRings`, `fetchParcelsNear`                  | 27 of 57 cached NRW answers were capped at 250 parcels; in 7 the parcel at the point was missing and the cascade fell back to the outline or the circle.             |
| P2  | **Street test by length.** A parcel is street-like only when 2·area/perimeter < 20 m _and_ its minimum bounding rectangle is longer than 150 m (or 2·area/perimeter < 10 m).                                                                                                                                                                                                                                                                                                                                                            | `cascade.ts` `isStreetLike`                                                | The old elongation test rejected L-shaped and deep yards (39 × 97 m with 64 dealer cars).                                                                            |
| P3  | **Empty-parcel test.** An adjacent parcel joins only with at least 3 (5 above 10,000 m² unbuilt since v4) lot vehicles per 1,000 m² of its _unbuilt_ area (parcel minus building footprints, at least 20 % of the parcel).                                                                                                                                                                                                                                                                                                              | `vehicleParcelStage`, `unbuiltAreaSqm`                                     | A 12,000 m² meadow joined because ten cars stood at its edge (confidence 0.75). A plain density rule was rejected: it drops showroom parcels, which are mostly roof. |
| P3b | **Small lots.** The join threshold is 10 vehicles or 30 % of the lot, whichever is smaller (at least 3).                                                                                                                                                                                                                                                                                                                                                                                                                                | `vehicleParcelStage`                                                       | A small dealer's yard never holds ten cars; the result was the building parcel alone.                                                                                |
| P4  | **Named review reasons and calibrated outside rule.** `boundaryReviewReasons` returns why a result needs review (`synthetic`, `lowConfidence`, `pointOutside`, `vehiclesOutside`, `cadastreIncomplete`, `noLotAtPoint`, `winterImagery`, `legacyEngine`); the detail dialog shows them. With a known lot size, vehicles outside count only as ≥ 10 _and_ ≥ 15 % of the lot; vehicles on street-like parcels never count. The outline's confidence drops from 0.55 to 0.45. Winter imagery (November–February) sends a result to review. | `shared/boundary-review.ts`, `finalizeCascadeResult`, `analyze.service.ts` | 44 of 61 portfolio results were flagged by the same two signals; the outline scored a mean IoU of 0.23 at confidence 0.55.                                           |
| P5  | **Anchor reach.** A cluster belongs to the lot within 40 m of the point (was 25 m), or within 25 m of the edge of the building the point lies in. Detected vehicles without any lot at the point flag `noLotAtPoint`.                                                                                                                                                                                                                                                                                                                   | `vehicleLot`, `runCascade`                                                 | A point on a 50–80 m showroom roof reached the cars on one side only, or none.                                                                                       |
| P6  | **Parking decks and footprint timing.** A roof with ≥ 15 detections at ≤ 60 m² each is a parking deck and is not masked. The analysis waits up to 5 s for official footprints after detection (`OFFICIAL_BUILDINGS_WAIT_MS`) instead of skipping them when they arrive late.                                                                                                                                                                                                                                                            | `roof-mask.ts`, `roof-mask.service.ts`, `analyze.service.ts`               | A dealer's rotunda deck (≈ 100 cars) was masked whole; whether footprints were used depended on timing.                                                              |
| P7  | **Bounded lot extension.** After the parcel growth, clusters up to 160 m from the point join the lot if they continue it or stand on its parcels, and growth runs once more. The result is taken when it adds at most 25 % area; a larger jump is offered as an alternative. A lot that touches the image edge (≥ 3 vehicles within 15 m of it) triggers one wider capture (190 m instead of 125 m).                                                                                                                                    | `extendLot`, `vehicleParcelStage`, `lotReachesImageEdge`                   | A 122-car car park 113 m from the point was cut off. An unbounded extension was rejected: it chained into neighbouring businesses (7,070 → 51,678 m²).               |
| P8  | **Outline with buildings.** The vehicle outline adds every building of which half the footprint or half the outline lies within 20 m of the lot vehicles, fills holes, removes street-like parcels and drops parts without lot vehicles.                                                                                                                                                                                                                                                                                                | `vehicleHullStage`, `completeOutline`                                      | The outline ringed the showroom without including it (IoU 0.03) and followed kerbside cars into the road.                                                            |

### Data sources

Unchanged: ALKIS parcels (14 states, see "Cadastre coverage"), official
ALKIS building footprints where published (`docs/official-buildings.md`),
OSM buildings and dealer areas only when cached, vehicles detected on the
context image (official DOP where available, otherwise Esri).

**Bayern (checked 13 November 2026).** Parcels are not open data: the fee
schedule of the surveying administration charges per parcel and the ALKIS WFS
requires a login. Building outlines (Hausumringe) are open, but only as
shapefile downloads per administrative region; the probed OpenData WFS paths
answer 404. Bayern therefore stays on the vehicle outline. Since v4 its
building footprints come from the open LoD2 model, read by 2 km tile
(`bavaria-lod2.service.ts`, docs/official-buildings.md), so the outline can
include the showroom and the roof mask works there too.

### Measured

Replay of the frozen inputs of the audit's 15 sites
(`npm run benchmark:boundary:replay`, inputs local and outside the repository
because eight sites come from a customer portfolio). The seven public
fixtures have a reference; imagery as in the app (`auto`).

|                                                 | v2                        | v3                                                                                                                                    |
| ----------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| mean IoU, 7 fixtures                            | 0.367                     | **0.539**                                                                                                                             |
| Kassel / Hannover / Dortmund / Dresden          | 0.59 / 0.47 / 0.03 / 0.81 | 0.76 / 0.90 / 0.52 / 0.94                                                                                                             |
| München / Nürnberg (no cadastre, no footprints) | 0.11 / 0.09               | unchanged                                                                                                                             |
| portfolio results that changed visibly          | —                         | 6 of 8 (Bergisch Gladbach, Hennef, Troisdorf, Rheine improved; Düsseldorf and Hamburg unchanged, extension offered as an alternative) |

Public benchmark, all 17 fixtures, 13 November 2026, imagery `auto`, roof
mask on (`npm run benchmark:boundary`): v3 scores **0.451** mean IoU
(tuning 0.487, hold-out 0.333; area bias +1.03, calibration MAE 0.29). The
same frozen inputs replayed through v2 score 0.407 — with the complete
cadastre already given to v2, so the P1 gain (Hannover 0.47 → 0.90) is not
in that difference. Per site: four improve by more than 0.03 (Kassel,
Dortmund, Dresden, Berlin-West), one gets worse (Linz, Austria, 0.62 → 0.54,
outline only), the rest are unchanged. The 10 November figure for v2 (0.446)
was measured with Esri imagery and is not comparable.

Still weak: both Bayern sites (≈ 0.1, no cadastre or footprints), the two
Sachsen-Anhalt hold-out sites (≈ 0.15–0.20: one large parcel holds the lot,
the reference is a part of it) and Leipzig / Dortmund-Nord (≈ 0.27, parcel
far larger than the OSM dealer area).

**These rules were designed on these same 15 sites.** The numbers show the
rules do what they were written for and break none of the 15; they are not
an independent result. The public benchmark (`npm run benchmark:boundary`,
now with `auto` imagery, roof mask and v3) and new sites decide whether v3
generalises. The thresholds (40 m, 3 per 1,000 m², 30 %, 160 m, 25 %,
15 detections / 60 m²) are round values chosen to separate the audited
failures, not fitted.

**Limitations of v3.**

- A dense car park on a solar roof could be read as a deck and kept.
- The extension's 25 % limit is a heuristic: a genuinely larger site is
  offered as an alternative and needs one click in review.
- The empty-parcel test needs building footprints; without them (Bayern,
  missing ALKIS buildings) the unbuilt area is the whole parcel and showroom
  parcels with few cars outside may not join.
- A geocoded point inside a block of street-parked cars can still form a
  lot; `noLotAtPoint` only catches points where no lot forms at all.

## Cascade v4 (November 2026, second check)

`CASCADE_VERSION` 4, 5 for the building at the point and the Bayern
footprints, and 6 for the Bayern traffic areas (rows marked in the table). A second check on 25 further portfolio sites from 13
states (13 November 2026, imagery `auto`) judged 16 boundaries plausible,
4 partial, 4 wrong and 1 unclear; all 8 flawed ones were flagged for review,
as were 9 of the 16 plausible ones. It found patterns the first audit had
not shown; v4 addresses three of them.

| Change                                                                                                                                                                                                                                                                                                                                                                                   | Where                                                                    | Failure it addresses                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Field strips.** A street-like parcel with at least two parallel (≤ 15°) street-like neighbours is a field strip, not a street. A point on a field strip declines stage 1, so the vehicle outline (with buildings) is used. Field strips are not removed from outlines; they still never join a parcel union, and their vehicles, like kerbside ones, do not count as outside vehicles. | `isFieldStrip`, `streetParcels`, `vehicleParcelStage`, `completeOutline` | A dealership across five 10–15 m strips (Sachsen-Anhalt) became one strip running 150 m into the field; the neighbouring strips with 21 cars counted as streets.                                                                                                                                                                                                               |
| **Point off the lot.** When the parcel at the point holds under 25 % and the result under 50 % of the lot vehicles that are not on a street, the result is kept but flagged `anchorOffLot`, and the parcels grown from the parcel holding most of the lot are offered as an alternative.                                                                                                 | `anchorOffLot` in `cascade.ts`                                           | The point lay on a warehouse holding 3 of 18 lot vehicles, or in a row of houses on a main road; the only review reason was "low confidence".                                                                                                                                                                                                                                  |
| **Stale imagery.** Imagery four or more years old sends the result to review (`staleImagery`, `STALE_IMAGERY_REVIEW_YEARS`).                                                                                                                                                                                                                                                             | `analyze.service.ts`                                                     | Sachsen-Anhalt fell back to 2020 Esri imagery showing a construction site.                                                                                                                                                                                                                                                                                                     |
| **Empty-parcel test for large areas:** 5 instead of 3 lot vehicles per 1,000 m² when a parcel's unbuilt area exceeds 10,000 m².                                                                                                                                                                                                                                                          | `CASCADE_LIMITS.parcelMinVehiclesPer1000SqmLarge`, `largeUnbuiltSqm`     | In the 50-site run a 13,900 m² sand lot with 49 scattered detections (3.5 per 1,000 m²) joined a Berlin dealership at confidence 0.75; real yards stand at 20–70. Rejected alternatives: a global 5 cut a dealer's own yard where the lot reached only part of its rows; counting every vehicle on the parcel let dense inner-city street parking join (Hannover 0.90 → 0.34). |
| **Building at the point in the outline:** the building the point lies in, with the buildings attached to it (≤ 1 m), joins the vehicle outline (up to 30,000 m²).                                                                                                                                                                                                                        | `completeOutline`, `buildingComplex`                                     | The point is the dealership's address or POI; its building is the showroom. Bayern fixtures: Munich 0.13 → 0.53, Nuremberg 0.06 → 0.61 IoU (with LoD2 footprints); no other fixture changes.                                                                                                                                                                                   |
| **Building footprints for Bayern** from the open LoD2 model, read by 2 km tile.                                                                                                                                                                                                                                                                                                          | `bavaria-lod2.service.ts`                                                | Bayern had no footprints, so outlines left showrooms out (C-shapes, split parts). Now all 14 audited Bayern sites get 45–409 footprints.                                                                                                                                                                                                                                       |
| **Traffic areas for Bayern** from the free ALKIS land-use map (WMS `geoservices.bayern.de/od/wms/alkis/v1/tn`, layer `by_alkis_tn_verkehr`, CC BY 4.0), rendered at 1 m per pixel where no parcels exist; the outline is cut back there and kerbside cars on it do not count as outside vehicles.                                                                                        | `bavaria-landuse.service.ts`, `CascadeInput.isStreetAt`                  | Without parcels the outline ran across roads (Bayern). The layer also contains public squares and rail, which are not dealership land either.                                                                                                                                                                                                                                  |
| **Minimum area in stage 1:** a parcel at the point under 300 m² with nothing joined declines stage 1.                                                                                                                                                                                                                                                                                    | `vehicleParcelStage`                                                     | A 128 m² town-centre plot was returned as the lot.                                                                                                                                                                                                                                                                                                                             |
| Bounding-box pre-check for parcel adjacency.                                                                                                                                                                                                                                                                                                                                             | `isAdjacent`                                                             | Field-strip detection compares parcels pairwise; with the pre-check the cascade is faster than v3 on the replayed sites.                                                                                                                                                                                                                                                       |

Replayed on the frozen inputs of all 107 sites so far (15 + 25 + 50 audit
sites, 17 public fixtures), v4 against v3: the German fixtures move from
0.475 to 0.476 mean IoU; the field-strip site becomes an outline of showroom
and car park (1,627 → 4,258 m²), the 128 m² plot an outline (3,817 m²), the
Berlin sand lot leaves (37,978 → 24,137 m²), an oversized Sachsen-Anhalt
fixture halves (46,819 → 22,364 m²), three outlines change slightly because
field strips are no longer cut out, and 14 sites gain `anchorOffLot`.
Review flags: 77 of 107 (v3: 75).

The 50-site run itself (13 November 2026, emphasis on the eastern states and
Bayern) found no failure mode beyond those above; the recurring weakness is
Bayern, where without parcels or building footprints the vehicle outline
leaves the showroom out or runs across a road (of 10 Bayern sites: 2 plausible, 6 partial, 1 wrong, 1 unclear).
With LoD2 footprints and the building at the point, outlines there include
the showroom (for example 8,899 → 15,228 m² and 3,561 → 6,695 m² on two
sites that had been split around it); since v6 the land-use map's traffic areas
cut outlines back at roads in Bayern.

**Simulated and rejected** in the same check: removing kerbside cars from the
lot changed no geometry but raised confidence to 0.75 on boundaries known to
be wrong; clipping oversized parcel unions to the vehicle outline lowered
the German fixtures from 0.444 to 0.406 (Dresden 0.94 → 0.36, because the
outline only knows vehicles within 80 m). Oversized unions (Leipzig,
Dortmund-Nord, Berlin-West, Sachsen-Anhalt) stay open.

**Limitations.** The field-strip test needs at least two parallel
neighbours in the cadastre answer; a strip at the edge of the search box may
be missed. `anchorOffLot` cannot catch a wrong point inside a block of
street-parked cars that forms a lot of its own.

## Review calibration (November 2026)

Review flags were checked against 76 sites judged by eye on the aerial
image (49 correct, 27 partial, wrong or unclear; Bayern left out, where
the vehicle outline is always flagged) and the 17 public fixtures (IoU
≥ 0.5 counted as correct). With `CASCADE_VERSION` 6, 25 of the 49 correct
results were flagged, mostly for "low confidence" (stage 1 covering 70–78 %
of the lot) and "vehicles outside" (a neighbouring forecourt, 15–24 % of the
lot); 24 of 27 flawed results were flagged.

Two thresholds changed (`CASCADE_VERSION` 7): full stage-1 confidence from
70 % lot coverage (`goodCoverage`, was 80 %), and "vehicles outside" only at
25 % of the lot (`MAX_OUTSIDE_SHARE`, was 15 %). Correct results flagged:
25 → 13 of 49. Flawed results flagged: 24 → 23 of 27; the one no longer
flagged is a site whose rear yard may or may not belong to the dealer. The
three unflagged flawed results are two fixtures with oversized parcels and a
site on six-year-old imagery, which the analysis flags as `staleImagery`.

Rejected: counting coverage only on vehicles off the street (correct flags
10 of 49) also cleared a fixture with IoU 0.14.

These thresholds were set on the sites they were measured on; they are a
calibration of a screening flag, not a validated classifier.

## Cascade v8 (November 2026, parcel check)

`CASCADE_VERSION` 8. Since v3 the result follows the cadastre closely,
and a reviewer saw the price of that: parts of the car park missing, and
pieces cut out of the middle of a lot where the cadastre has a plot of its
own. A check on 88 sites (the 5 locations of the user's own portfolio and
83 dealers of the public 100-dealer sample outside Bayern and Saarland,
captured live on 13 November 2026, imagery `auto`) traced this to three
stage-1 rules, each of which v8 relaxes. The stage order and acceptance
rules are unchanged.

| Change                                                                                                                                                                                                                                                                                                                                                                                  | Where                                                      | Failure it addresses                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Small dense parcels.** An adjacent parcel also joins with fewer than 10 lot vehicles when it holds at least 5 and at least 8 per 1,000 m² of its unbuilt area.                                                                                                                                                                                                                        | `parcelDenseMinVehicles`, `parcelDenseVehiclesPer1000Sqm`  | A 970 m² corner of a yard with five cars was cut out as a notch; the user's manual correction of that site included it. Half a forecourt (26 and 5 cars on two plots) was missing at another site. With 3 vehicles, an apartment block whose courtyard held three cars joined; 5 keeps it out.                              |
| **Parking strips.** A parcel that is street-like only because it is narrow (bounding length ≤ 150 m) joins when at least 15 lot vehicles stand per 1,000 m² of it. It is a leaf: nothing grows on from it, so a strip cannot lead the lot along a road. Field strips qualify too. The minimum area of stage 1 counts only the parcel at the point and parcels joined by their vehicles. | `isShortStrip`, `stripMinVehiclesPer1000Sqm`               | A 607 m² L-shaped corner with 26 cars counted as a street, so the result was the 538 m² building plot (Dresden). Display rows along a ramp or a highway sat on strips of their own. Measured on the whole strip, not its unbuilt area: a driveway with a building and six cars at its edge otherwise reached the threshold. |
| **Enclosed parcels.** A parcel of which at least 75 % of the outline borders the parcels already chosen joins whatever stands on it, up to half the lot's area. Long streets never join.                                                                                                                                                                                                | `enclosedMinShare`, `enclosedMaxShareOfLot`, `borderShare` | Workshop buildings and narrow plots inside a dealer block were left out as holes or slots. 50 % was tried and rejected: it took in a residential house, a meadow and a belt of trees beside three lots.                                                                                                                     |
| **No holes.** Interior rings of the parcel union are dropped.                                                                                                                                                                                                                                                                                                                           | `withoutHoles`                                             | Slivers and plots left out for their size between the chosen parcels.                                                                                                                                                                                                                                                       |

The trace names what joined, for example "parcel at the point + 4 adjacent
parcel(s) (1 parking strip(s), 2 enclosed)".

### Measured

All on frozen inputs, v7 against v8, so the difference is the rules alone.

|                                                      | v7    | v8                                           |
| ---------------------------------------------------- | ----- | -------------------------------------------- |
| 88-site check: results that change                   | —     | 24 (all stage 1, all larger: +1 % to +128 %) |
| Manually corrected site (IoU against the correction) | 0.72  | **0.86**                                     |
| 17 public fixtures, mean IoU                         | 0.509 | 0.512                                        |
| Results flagged for review, 88 sites                 | 38    | 35                                           |

Judged by eye on the aerial image, the larger changes are improvements:
the whole forecourt instead of half of it (2,185 → 4,980 m²), the corner
car park in Dresden (538 → 1,143 m²), two slots inside a dealer block
filled (4,664 → 5,997 m²), holes of two workshop buildings closed, display
rows on separate strips included. Changes of 1–5 % fill slivers. One
change is doubtful: a row of parking bays along a public street joined a
town-centre lot that was already flagged for review.

On the public fixtures two sites improve (Niedersachsen 0.79 → 0.87,
Brandenburg 0.63 → 0.66) and two get slightly worse (Hessen 0.76 → 0.72:
a row of houses enclosed by the dealer block joins; NRW 0.28 → 0.26: rows
of parked cars beside the yard that the OSM reference leaves out). The
references are OSM dealer areas, a proxy for the lot.

**These thresholds were chosen on the sites they were measured on**, as in
v3 and v4. The 83 public sites have no reference outline, so their
judgement is by eye; only one site carries a manual correction. The
cascade takes about 5 % longer on the 88 sites (0.19 s per site) and 50 %
longer on the larger public fixtures (0.6 s per site), mostly for the
enclosure test.

**Limitations.** A plot the dealer encloses but does not use (a
neighbour's house in the middle of the block) now joins. A row of public
parking bays registered as its own narrow parcel joins when it is full.
Customer parking with only a few cars on a parcel of its own still stays
out: the cascade cannot tell a sparsely used car park from a meadow
without a surface classification.

## Cascade v9 (November 2026, new sources)

`CASCADE_VERSION` 9. Up to v8 the cascade knew two things about a parcel:
its outline and the vehicles on it. Which plots belong to the dealership,
what a plot is used for and what stands on it besides cars had to be
guessed from shape and counts. v9 adds three sources that say so, and one
that gives Bayern parcels at all. The stage order and acceptance rules are
unchanged.

### New sources

| Source                                                                                                                               | What it adds                                                                                                 | Where                                                                  | Coverage                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Parcel address** (`lagebeztxt` of the simplified ALKIS product `ave:Flurstueck`)                                                   | Street and house number of each parcel. Parcels with the same address are one property.                      | `alkis.service.ts` `parseParcelFeatures`, `boundary/parcel-address.ts` | NRW, Rheinland-Pfalz, Thüringen, Sachsen, Niedersachsen, Sachsen-Anhalt, Hamburg, Hessen, Brandenburg |
| **Actual land use** (`tntxt` of the same product)                                                                                    | Share of each parcel that is traffic area, industry and trade, mixed use, housing or open land.              | `alkis.service.ts` `parseLandUse`, `classifyLandUse`                   | as above, without Hessen and Brandenburg                                                              |
| **Vegetation on the aerial image**                                                                                                   | Grass and trees on the image the vehicles are detected on, as a 1 m raster. Costs no request.                | `boundary/vegetation.ts`, `analyze.service.ts`                         | everywhere, in the growing season                                                                     |
| **Bayern parcel map** (WMS `geoservices.bayern.de/od/wms/alkis/v1/parzellarkarte`, layer `by_alkis_parzellarkarte_farbe`, CC BY 4.0) | Parcels for Bayern, read back from the rendered map at 0.25 m per pixel, with land use from the fill colour. | `bavaria-parcels.service.ts`                                           | Bayern                                                                                                |

The first two come with the parcels the app already requested: the three
states on `ave:Flurstueck` returned them all along and the parser dropped
them. Six more states moved from the INSPIRE parcel service to their
`ave:Flurstueck` service (probed live on 13 November 2026); the INSPIRE
service stays as the fallback when the new one fails. Schleswig-Holstein
and Mecklenburg-Vorpommern serve the product in projected coordinates only
and stay on INSPIRE; Baden-Württemberg, Berlin and Bremen publish neither
field with the parcel.

### What changed and why

| Change                                                                                                                                                                                                                                                                                                                           | Where                                       | Failure it addresses                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Streets by land use.** Where land use is published, a parcel is a street when at least half of it is traffic area and it has no house number; the shape test only applies where land use is unknown. Field strips need no special case there.                                                                                  | `streetByUse`, `isStreetParcel`             | The shape test calls every plot under about 20 × 20 m street-like: on the 58 replayed sites with land use, 3,090 parcels were street-like by shape but not traffic area, and 214 traffic parcels were not street-like. Small yard plots joined only as full "parking strips"; wide road, rail and verge parcels joined as lot (9,102 → 3,463 m² at one site, where a 5,651 m² road parcel with 19 parked cars had joined). One dealer's yard is registered as "Weg" under its own house number, hence the house-number exception. |
| **Same address.** A neighbouring parcel that shares a street and house number with the parcel at the point, or with the dealership's address, joins without cars on it: up to 5,000 m², beyond that only while it is no larger than the parcels chosen so far, and not when it is housing, open land or mostly vegetation.       | `vehicleParcelStage`, `sharesAddress`       | 17 of 74 replayed sites with addresses had parcels of the dealer's own address left out: rear yards, the second half of a forecourt, workshop plots with few cars outside.                                                                                                                                                                                                                                                                                                                                                        |
| **Point moved to the address.** When the point lies on no parcel, on a street, or on a parcel with another house number and fewer than three vehicles, and a parcel within 150 m carries the dealership's address, the stages start from that parcel. A point on a parcel without a house number, or with vehicles on it, stays. | `addressAnchor`, `runCascade`               | A geocoded point on the road or on the neighbour's plot gave the circle or the neighbour's parcel.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Housing and open land.** A parcel that is mostly housing or open land by the cadastre, or mostly vegetation on the image, joins only by the dense rule (5 cars and 8 per 1,000 m²), and as an enclosed plot only up to 200 m². A parcel that is mostly vegetation does not join by its address either.                         | `isForeignUse`, `greenShare`                | v8 took in a neighbour's house or a meadow the lot enclosed, and a meadow with a row of cars at its edge joined when it held ten of them.                                                                                                                                                                                                                                                                                                                                                                                         |
| **Vegetation trimmed (removed in v12).** Vegetation of at least 600 m² at the edge of the parcel union, more than 10 m wide and with no detected vehicle within 8 m, was cut off. Islands inside the lot, rows of trees, the lawn along a forecourt and building footprints stayed.                                              | `trimVegetation` (removed)                  | The parcel at the point is often larger than the lot: a wood, a meadow or an embankment on the same plot. See "Cascade v12" for why the cut was removed.                                                                                                                                                                                                                                                                                                                                                                          |
| **Parcels in Bayern.** Stage 1 runs on the parcels read from the parcel map; their traffic areas are streets. The land-use raster of v6 is only used when the map fails.                                                                                                                                                         | `bavariaParcelsNear`, `boundary.service.ts` | Bayern had only the vehicle outline (stage 2).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

The trace names what joined and what was removed, for example "parcel at
the point + 4 adjacent parcel(s) (2 by address, 1 enclosed) hold 61 of 64
lot vehicles (95%); 1,250 m² of vegetation without vehicles trimmed off".

### Measured

All on frozen inputs, v8 against v9, so the difference is the rules and the
new sources. Imagery `auto`, 13 November 2026.

**Replay set (105 sites):** the 88 sites of the v8 check and the 17 public
fixtures, with their parcels requested again (74 sites now carry addresses,
58 of them land use) and a vegetation raster read from the context image.

|                                                      | v8    | v9                                                        |
| ---------------------------------------------------- | ----- | --------------------------------------------------------- |
| Results that change                                  | —     | 34 (13 larger by more than 5 %, 7 smaller, 14 within 5 %) |
| Sites where a parcel joins by its address            | —     | 16                                                        |
| Circle replaced by parcels                           | —     | 2                                                         |
| Vehicle outline replaced by parcels                  | —     | 2                                                         |
| Point moved to the dealership's address              | —     | 2                                                         |
| Vegetation trimmed                                   | —     | 3                                                         |
| Results flagged for review                           | 41    | 40                                                        |
| Mean IoU, 17 public fixtures and 1 manual correction | 0.531 | 0.529                                                     |

**Fresh set (73 sites):** dealers of the public 500-dealer sample that no
earlier version was tuned or checked on, 26 of them in Bayern, captured
live with name and address as the app does.

|                                            | v8      | v9                                    |
| ------------------------------------------ | ------- | ------------------------------------- |
| Results that change                        | —       | 44                                    |
| Bayern: parcel-based result (stage 1 or 4) | 0 of 26 | 26 of 26 (v8: 21 outlines, 5 circles) |
| Sites where a parcel joins by its address  | —       | 10                                    |
| Vegetation trimmed                         | —       | 5                                     |
| Results flagged for review                 | 48      | 34                                    |

Judged by eye on the aerial image (about 45 of the changed sites):

- Address joins complete the lot where v8 stopped at a parcel line: the
  whole street front instead of the showroom plot (3,332 → 6,058 m²), a
  paved rear yard (4,472 → 7,973 m²), a workshop wing (7,077 → 8,741 m²).
  In Hessen, which publishes addresses but no land use, a town-centre lot
  went from an outline across three streets to its own three parcels.
- Streets by land use remove road and rail parcels that had joined (9,102
  → 3,463 m², 2,763 → 860 m²); both results are flagged, because cars
  parked on the road parcel now count as outside.
- In Bayern 12 of 20 viewed results are clearly better than the outline
  (the lot's own parcel with the showroom, no spill across the road, two
  circles replaced by the dealer's plot). Seven are tighter than the
  outline and miss a second lot across a road or on a neighbouring parcel;
  all seven are flagged. One is larger (17,794 → 32,238 m², a storage yard
  on the same parcel).
- Trimming removed a meadow, a garden and a house plot from the parcel at
  the point (20,692 → 16,511 m², 5,396 → 4,243 m²).

The mean IoU on the public fixtures does not move. One fixture gets worse
(Brandenburg 0.66 → 0.57: a 2,815 m² parcel with the dealer's address and
24 cars joins, and the OSM dealer area leaves it out), four improve by
0.01–0.02. The oversized fixtures (Sachsen-Anhalt, Leipzig, Dortmund) stay
as they were: their imagery shows no vegetation to trim (Esri 2020, bare
ground), or the reference is the building alone.

**Tried and changed during the check.**

- Moving the point whenever another parcel carried the address was wrong
  twice: a showroom on a parcel without a house number (the numbered plot
  was the house behind it), and a yard registered under the neighbour's
  number. The point now stays on a parcel without a number or with
  vehicles on it.
- Joining every parcel of the same address doubled two Sachsen-Anhalt
  fixtures (19,400 → 44,050 m²: woodland under the dealer's address). An
  address join is now limited to 5,000 m² or the size of the lot so far,
  and excludes housing, open land and parcels that are mostly vegetation.
- Trimming at 400 m² and 4 m cut the lawn in front of the display rows,
  so the outline followed the cars; 600 m² and 5 m leave it.
- A dark roof passed the colour test and was cut out of a lot; building
  footprints are now excluded from the vegetation test.

**These rules were designed on the replay set**, as in v3–v8; its numbers
show what the rules do, not how well they generalise. The fresh set was
captured after the rules were written, but three thresholds (the point
rule, the trimming width, the roof exclusion) were corrected after looking
at it, so it is not an untouched hold-out either. Neither set has
reference outlines beyond the 17 OSM fixtures; the judgement is by eye.

**Limitations of v9.**

- Address and land use are what the cadastre registers. A dealer's yard was
  found registered as a path, a meadow as trade land; the house-number
  exception and the vegetation test cover these two cases, not every one.
- The vegetation test is a colour rule. It needs imagery from the growing
  season, misses vegetation in deep shade, and can take a green surface
  (artificial turf, a painted yard) for vegetation. Where the image shows
  none, nothing is trimmed.
- A trimmed outline follows the vegetation on a 1 m raster, not a legal
  line, and has more corners than a parcel.
- Bayern parcels are read from a rendered map: good to about half a metre,
  without numbers or addresses. A building that spans its parcel splits
  it; a building on the parcel line may go to the neighbour; parcels at
  the edge of the 400 m map are cut off. The service draws the map only
  up to 1:5,000.
- With parcels, a Bayern result no longer reaches across a road. A dealer
  with a second lot opposite gets the lot at the point and a review flag;
  the vehicle outline remains an alternative.
- Schleswig-Holstein, Mecklenburg-Vorpommern, Baden-Württemberg, Berlin
  and Bremen published neither address nor land use with the parcel; there
  only the vegetation rules were new. (v10 adds SH, MV, BW and Saarland.)
- The dealership's address is compared by street and house number only.
  A wrong or missing house number in the portfolio simply switches the
  address rules off for that site.

## Cascade v10 (November 2026, four more states and a lot across the street)

`CASCADE_VERSION` 10. v9 left three gaps: states whose parcels carry no
address or land use, Saarland without parcels, and dealers with a second
lot across a street. v10 closes the first two with new sources and adds
one rule for the third.

### New sources

| State                  | Source                                                                                                                                               | What it adds                                                                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mecklenburg-Vorpommern | Simplified ALKIS `ave:Flurstueck` (`geodaten-mv.de/dienste/alkis_wfs_einfach`), EPSG:25833                                                           | Address and land use. The search box is sent and the answer read in UTM zone 33 (`utm.ts`).                                                                                      |
| Schleswig-Holstein     | Simplified ALKIS (`service.gdi-sh.de/WFS_SH_ALKIS_vereinf_OpenGBD`), stored query `ave-by-bbox`, EPSG:25832                                          | Address. Plain GetFeature on `ave:Flurstueck` is rejected; the stored query returns every layer, of which only the `Flurstueck` members are read (`onlyFeatureMembers`).         |
| Baden-Württemberg      | ALKIS WFS `nora:` (`owsproxy.lgl-bw.de/owsproxy/wfs/WFS_LGL-BW_ALKIS`): address points `v_al_lagebezeichnung`, land use `v_al_tatsaechliche_nutzung` | Address (the house numbers whose points lie in the parcel) and land use (shares sampled on a 14 × 14 grid over the parcel). Parcels stay on INSPIRE (`bw-parcel-attributes.ts`). |
| Saarland               | INSPIRE `cp:CadastralParcel` (`geoportal.saarland.de/gdi-sl/inspirewfs_Flurstuecke_Grundstuecke_ALKIS`)                                              | Parcels at all. The service moved; the old name answers "no service". Geometry only.                                                                                             |

All four were probed live on 14 November 2026. The INSPIRE services of SH
and MV stay as fallbacks. Addresses are now published for 12 states and
land use for 9; Berlin and Bremen remain geometry-only, Bayern has parcels
from the parcel map.

### What changed

| Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Where                                    | Failure it addresses                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Lot across the street.** A parcel directly across a street parcel the lot borders (adjacent to the street, not to the lot) joins as a second part when at least 10 lot vehicles stand on it at 15 per 1,000 m² or more, or when it carries the dealership's address and at least 3 lot vehicles. Housing, open land, green parcels and streets never join this way; the lot may grow on from the joined parcel by the usual rules. The choice is made on the lot within 80 m and reused for the lot beyond. A result with such a part keeps the partial confidence, so it is offered for review. | `vehicleParcelStage` (`acrossTheStreet`) | v9 stopped at every road: a dealer with a storage lot opposite got the showroom plot and a review flag (seven of the twenty Bayern sites viewed for v9). |

The trace names the part, for example "parcel at the point + 2 adjacent
parcel(s) (1 across the street) hold 184 of 201 lot vehicles (92%)".

### Measured

Frozen inputs, v9 against v10 on the same parcels (the across rule alone):

|                                        | v9    | v10   |
| -------------------------------------- | ----- | ----- |
| replay set, 105 sites: results changed | —     | 6     |
| … review flags                         | 40    | 41    |
| … mean IoU, 17 fixtures + 1 manual     | 0.529 | 0.529 |
| fresh set, 73 sites: results changed   | —     | 2     |
| … review flags                         | 34    | 34    |

By eye, the eight changed sites: a dense storage lot or car lot across the
street joined at five (P190, P224, P276, P391, P465); two are unclear (a
town-centre car park, a row of cars along a village plot); at one the rule
took in neighbouring yards with a few cars (P426). All eight are flagged
for review.

New sources, same engine, old against refetched parcels: in SH and MV two
of seven sites change, both visibly better (Schwerin: the whole forecourt
of one address instead of half of it; a Schleswig-Holstein site: the car park under
the same address). In BW five of seventeen change: one better (a house the
lot enclosed is left out), one worse (an office block with a car park in
its courtyard joins, because a connecting plot is no longer street-like by
shape once land use is known), one unclear, two only in their review
flags. Both Saarland sites move from the vehicle outline to parcels with
nearly the same area; one gains a neighbouring hall and stays flagged.

**Tried and changed.** Running the across rule again on the lot beyond
80 m made that extension exceed its 25 % limit at two sites, which then
fell back to a smaller result than v9's; the across choice is now made once
on the first lot.

**Limitations of v10.**

- Whether a lot across the street is the dealer's is a guess from vehicle
  density and address; a public car park or a neighbour's full yard looks
  the same. Such results are flagged.
- BW land use is sampled, not intersected: shares are good to a few
  percent; very thin parcels may get none.
- BW addresses come from address points; a point placed on a building that
  spans two parcels names only one of them.
- The SH stored query returns every layer of the area, about 2.5 MB for a
  120 m box, mostly administrative boundaries; it is cached for 30 days.

## Cascade v11 (November 2026, point off the site)

`CASCADE_VERSION` 11. A user added a dealership from a directory entry
without a street. Its point lay in a closed forest about 1 km from the yard.
The parcel at the point was a 52 ha forest parcel, no vehicles were seen,
and stage 5 drew the 160 m fallback octagon (about 7 ha) into the trees.
Hessen publishes no land use, so nothing told the engine the ground was
woodland.

### What changed

| Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Where                                              | Failure it addresses                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------- |
| **Point check.** When no vehicle lot formed at the point (no result, or only the stage 4 parcel), the point is called off the site if no building lies within 50 m, fewer than 3 vehicles stand within 60 m, and the ground is woodland or open land: at least 75 % vegetation in a 60 m disc on the aerial image (`greenShare`, roofs excluded), or at least 80 % open land on the parcel in the cadastre. With neither image nor land use the check says nothing and the result stays as before. | `pointSiteCheck`                                   | A lot drawn into a forest or a field.         |
| **No woodland parcel.** An off-site point does not get its stage 4 parcel. The parcel stays an alternative for review.                                                                                                                                                                                                                                                                                                                                                                             | `runCascade`                                       | A forest parcel offered as the lot.           |
| **Nearest lot.** The nearest vehicle lot (at least 20 vehicles) within 250 m is outlined as stage 1 or 2 would from one of its vehicles. Its confidence is capped at 0.3, so it is always reviewed, and the trace gives the distance.                                                                                                                                                                                                                                                              | `nearestLot`                                       | The point a few rows off a real lot.          |
| **Small marker.** Without such a lot the caller draws a 25 m marker instead of the 160 m octagon.                                                                                                                                                                                                                                                                                                                                                                                                  | `boundary.service.ts` (`OFF_SITE_MARKER_RADIUS_M`) | A 7 ha "lot" nobody can tell from a real one. |

Every off-site result carries the review flag `pointOffSite` ("the point
lies in woodland or open land with no building or vehicles – correct the
position"). The engine never moves the point itself. A lot 250 m away may
belong to a neighbour, so the user confirms or corrects the position.

### Measured

Frozen inputs, v10 against v11:

|                                                            | v10               | v11                             |
| ---------------------------------------------------------- | ----------------- | ------------------------------- |
| replay set, 105 sites: results changed                     | —                 | 0                               |
| fresh set, 73 sites: results changed                       | —                 | 0                               |
| refetched SH/MV/BW/Saarland set, 17 sites: results changed | —                 | 0                               |
| the reported forest point (live capture)                   | 72,408 m² octagon | 1,768 m² marker, `pointOffSite` |

None of the 195 frozen sites trips the check: every real dealership point
has a building within 50 m or vehicles around it. The nearest-lot path has
not occurred on a real site yet. It is covered by fixtures only
(`cascade-v11.test.ts`).

### Limitations

- The vegetation test needs the context image. A point in a field shown
  as bare soil (after harvest) passes as "not open" unless the cadastre
  publishes land use.
- A dealership on a forest clearing with its building more than 50 m from
  the point and no stock outside would be called off the site. On the
  review flag the user corrects the point or confirms the result.
- The thresholds were chosen on one reported case and checked for false
  positives on 195 sites, not tuned on a set of off-site points.

## Cascade v12 (November 2026, cadastral lines only)

`CASCADE_VERSION` 12. A user reported a Bayern lot whose outline had a
ragged bite taken out of it and matched the parcel lines nowhere along that
edge. The trace read "parcel at the point + 1 adjacent parcel(s) …; 1,017 m²
of vegetation without vehicles trimmed off".

### What happened

The neighbouring parcel (2,814 m²) is a car park on its eastern quarter and
a meadow on the rest. Eighteen lot vehicles stand on it, so it joined whole.
The vegetation trimming of v9 then removed the part of the meadow that lay
more than 8 m from any vehicle, on a 1 m raster, and vectorised the _whole_
result from that raster. Two things followed:

- the cut ran through the grass at a fixed distance from the cars, along no
  line visible on the map or the image;
- every other edge of the lot was redrawn from 1 m cells (22 points for
  12,392 m²), so the outline no longer lay on the cadastre.

The cadastre itself draws the line the trimming was guessing: the parcel map
shows the meadow and the car park of that parcel as two land-use areas.

### What changed

| Change                                                                                                                                                                                                                                                       | Where                                                                           | Effect                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **No raster trimming.** The stage 1 outline is the union of the chosen parcels with holes filled, nothing else.                                                                                                                                              | `vehicleParcelStage` (`trimVegetation`, its three limits and its tests removed) | A parcel result always lies on cadastral lines. The vegetation raster still decides _whether_ a parcel joins (`greenShare`), never its shape.                                     |
| **Open-land sections in Bayern.** Where the parcel map draws a land-use boundary inside a parcel, each patch of open land of at least 100 m² becomes a unit of its own, provided at least 100 m² of other use remains. Smaller lawns stay with their parcel. | `bavaria-parcels.service.ts` (`splitOpenSections`, `MIN_SECTION_SQM`)           | A lot takes the yard of a plot without its meadow, along the cadastre's own line.                                                                                                 |
| **Land-use lines read as ground.** The mid-grey line between two land uses (178, 178, 178) was classified as building; it now takes the use beside it.                                                                                                       | `classifyMapPixel` (`useLine`)                                                  | Building share and land-use shares of Bayern parcels are no longer skewed by these lines.                                                                                         |
| **Farmland is open land in Bayern.** The pale yellow of farmland (255, 247, 219) was "other"; it is now "open".                                                                                                                                              | `classifyMapPixel`                                                              | A field joins only when dense with vehicles, and a point in a field with no building or vehicles near it is off the site (v11) although bare soil is not vegetation on the image. |

### Measured

Frozen inputs captured live on 15 November 2026 (imagery `auto`): the
reported site, the 17 public fixtures and 36 dealers drawn at random from
the open dealer directory (three per leading postcode digit, six for 8 and
9, so Bayern is over-represented). v11 ran on the parcels its reader
produced, v12 on the new ones.

|                                       | v11                    | v12       |
| ------------------------------------- | ---------------------- | --------- |
| Sites                                 | 54                     | 54        |
| Results that change                   | —                      | 4         |
| Results with a raster-trimmed outline | 3                      | 0         |
| Results flagged for review            | 17                     | 17        |
| Mean IoU, 17 public fixtures          | 0.510                  | 0.510     |
| Winning stage                         | 51 parcels, 3 outlines | unchanged |

The four changed sites, judged by eye on the aerial image:

- The reported site (Bayern): 12,392 m² with 22 points and the bite →
  11,137 m² with 24 points on parcel and land-use lines. The car park on
  the neighbouring parcel stays in, its meadow and a strip of lawn beside a
  hall are out. 212 of 220 lot vehicles are inside; the eight outside stand
  on the meadow side of the line.
- A second Bayern site: a wooded wedge beside the yard no longer joins
  (11,201 → 10,440 m²); its trees are an open-land section now.
- Two sites outside Bayern had the same ragged cut in v11 (742 m² of lawn,
  926 m² of trees, one with a spike in the outline). They are whole parcels
  again: 7,449 → 8,174 m² and 33,699 → 34,543 m², the latter with 47 points
  on the cadastre instead of 23 from the raster.

The other 50 results are identical, including the other nine Bayern sites,
where the new sections exist but lie outside the lot.

**Not an independent result.** The rule was written for one reported site;
the other sites show what else it changes, judged by eye, with no reference
outlines beyond the 17 OSM fixtures. The frozen inputs of the earlier checks
(195 sites) were no longer available, so v12 was not replayed on them.

### Limitations of v12

- Outside Bayern a meadow, wood or garden on a chosen parcel is now part of
  the result again, as before v9: the simplified ALKIS services publish land
  use per parcel as shares, not as areas. The area is then too large; the
  vehicle count is not affected, since no vehicles stand there. Since v15
  the land-use sections (`ave:NutzungFlurstueck`) give the same cut as in
  Bayern in seven states (see "Cascade v15").
- A section is cut only where the cadastre registers open land. A lawn the
  cadastre counts as trade land stays in; a paved yard it still lists as
  farmland is a unit of its own and joins only when dense with vehicles.
- Vehicles parked on the open-land side of a land-use line are outside the
  result and are not counted for the site. With ten or more of them, and a
  quarter of the lot, the result is flagged `vehiclesOutside`.
- Sections are read from the rendered map like the parcels: good to about
  half a metre.

## Cascade v13 (November 2026, a road is not a lot)

`CASCADE_VERSION` 13. A user reported a site in Saxony whose
boundary was the main road: a strip 14 m wide and 1.5 km long, 25,464 m²,
with the trace "parcel at the point + 7 adjacent parcel(s) (2 across the
street, 1 enclosed) hold 89 of 97 lot vehicles".

### What happened

Two faults, one behind the other.

1. **The address was not read.** The site was added from the search, which
   stores the address as "Name, Street 263, 01234
   Town". `addressKeys` took everything before the first digit as the
   street name, so the key was `namestreet|263` and
   matched no parcel. The cadastre has a parcel "Street 263" 3 m
   from the point; the v9 rule that moves a point from a street to the
   address parcel never fired.
2. **A road could be the parcel at the point.** The geocoded point lay on
   the carriageway. The main road is one parcel of 22,012 m², registered
   as 100 % traffic. Roads never _join_ a lot, but nothing stopped a road
   from being the parcel the lot _starts_ from. Every car parked along the
   road stood "on the parcel at the point", so the lot was the whole street
   within reach, and the plots on both sides joined from it. Stage 4 offered
   the road parcel as "ALKIS parcel" as well.

### What changed

| Change                                                                                                                                                                                                                                                       | Where                                | Effect                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ | -------------------------------------------------------------------------------------------- |
| **Addresses are read part by part.** The text is split at commas: a part without a number (a name, a town) is skipped, a part that starts with a number continues the street before it, a postcode ends it.                                                  | `addressKeys` (`parcel-address.ts`)  | "Name, Street 12, 12345 Town" yields `street                                                 | 12`. Parcel addresses ("Kölner Straße 260, 262, 264") read as before. |
| **A road is never the parcel at the point.** A road is a parcel the cadastre lists as at least half traffic area without a house number; where no land use is published, a parcel that is narrow, longer than 150 m and not a field strip.                   | `isRoadParcel`                       | Used by the address move, stage 1, the vehicle lot of stage 2 and stage 4.                   |
| **Stage 1 starts beside the road.** For a point on a road the lot is formed without the road as its ground, and the start parcel is the plot within 40 m of the point that holds most of that lot (at least three vehicles). No such plot: stage 1 declines. | `plotBesideRoad`, `roadAnchorReachM` | The trace reads "the point lies on a road parcel; the plot beside it (16 lot vehicles) + …". |
| **Stage 4 declines a road.**                                                                                                                                                                                                                                 | `parcelStage`                        | A road parcel is not offered as the site, chosen or as an alternative.                       |

### Measured

All on frozen inputs, v12 against v13, 15 November 2026.

**The reported site** (parcels fetched live, the vehicles of the stored
analysis, no building footprints or vegetation raster):

|                               | v12                                          | v13                                                                  |
| ----------------------------- | -------------------------------------------- | -------------------------------------------------------------------- |
| Start parcel                  | the road, 22,012 m²                          | "Street 263", 661 m², 3 m from the point                             |
| Result                        | 25,464 m², road plus 7 plots, confidence 0.6 | 3,480 m², 7 plots, no road, confidence 0.75                          |
| Lot vehicles                  | 97, of which 43 on the road                  | 82, of which 76 inside                                               |
| Same site without its address | —                                            | 2,821 m², started from the plot beside the road with 16 lot vehicles |

Judged by eye on the DOP20 image: the v13 outline is the building at the
address and the two car parks behind it; the yard across the road that v12
had joined is out.

**17 public fixtures** (captured live with imagery `auto`, then replayed):
no result changes, 9 flagged for review before and after, mean IoU 0.509
before and after. The fixtures carry no address and none of their points
lies on a road, so this shows only that nothing else moved.

**Two other sites of the same portfolio** (addresses without a house
number, points on plots): identical.

**79 dealers from the open dealer directory** (ids chosen by prefix, 90
drawn, 79 in states with a vector cadastre; parcels only, no vehicle
detection, addresses in the search's format):

|                                              | v12 | v13 |
| -------------------------------------------- | --- | --- |
| Addresses that yield a street-and-number key | 1   | 78  |
| Point on a road parcel                       | 1   | 1   |
| Road parcel returned as the site (stage 4)   | 1   | 0   |
| Point moved to the address parcel            | 0   | 3   |
| Results that change                          | —   | 3   |

The three changed sites are the three moves: one from the road (4,535 m² of
"Uhlandstraße" → the 3,314 m² address plot), two from a plot with another
house number and no vehicles to the dealer's own (4,373 → 3,904 m², 22,970
→ 7,140 m²). They were not judged by eye.

**Not an independent result.** The rule was written for one reported site.
The directory run has no vehicles, so it does not show how often stage 1
changes now that addresses are read; the v9 measurement of the address
rules (105 and 73 sites) is the nearest evidence, and its frozen inputs no
longer exist. The live benchmark with addresses was not run.

### Limitations of v13

- The plot beside the road is chosen by vehicles, within 40 m. A dealership
  set back further from a road point, or with its cars hidden, falls to the
  vehicle outline (stage 2) or the circle.
- Where the search stores an address without a house number ("Autohaus …,
  01219 Dresden, Sachsen, Deutschland") there is still no key; the point
  stays where the geocoder put it.
- With addresses now read for sites from the search, the v9 address rules
  (point moves to the address parcel, same-address parcels join) apply to
  them for the first time. A result calculated before v13 can therefore
  differ after a new analysis even when the point is not on a road.

## Reference set v2 (November 2026)

On 19 November 2026 the public reference set was replaced. Nothing in the
engine changed with it; what changed is what the engine is measured against.

### What was wrong with version 1

Eight of its 17 references were not lots but **showroom roofs**:
`de-be-89721010`, `de-by-31111675`, `de-he-181059557`, `de-nw-26706097`,
`de-nw-46914586`, `de-sn-24678567`, `de-st-113379480`, `de-st-92412368`.
Between 95 and 100 % of each lies under official building footprints, and
of the 44 to 313 detected vehicles the result holds at each of these sites,
none or one stands inside the reference (vehicles on roofs are masked).

The cause is in the script that builds the set. It asked OSM for
`way["shop"="car"]["name"]` and kept the ways with the most corners. Most
`shop=car` areas in OSM are the building the dealer tag sits on, and a
showroom with its annexes has many corners. The query that excludes
`building`-tagged ways no longer returns any of the eight; the nine other
references are returned again unchanged.

### What that did to earlier numbers

- **Every mean IoU, area bias and hold-out figure in this document dated
  before 19 November 2026** was measured against a set of which nearly half
  rewarded a result the size of a roof. A correct lot of 10,000 m² scores an
  IoU of about 0.3 against a 3,000 m² roof and counts as "230 % too large".
- **Limits chosen on that set were pushed towards smaller results.** The
  80 m reach ("150 m doubled the area bias"), the 25 % cap on a lot
  continued beyond it, the vehicle counts and densities a parcel needs to
  join and the confidence priors were all compared on version 1. They have
  **not** been re-tuned here; that needs the new set and is the next step.
- **The fallback radius** was calibrated on the same set (see "Fallback
  circle"): 160 m holds 87 % of the lots of version 2, not 94 %.
- Of the four hold-out sites of version 1, two were roofs and two were
  Austrian sites without a cadastre, so "the hold-out decides" decided very
  little.

### How version 2 is built

`scripts/build-public-boundary-fixtures.mjs`, run on 19 November 2026:

| Rule       | Value                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Query      | `way["shop"="car"]["name"]` without a `building` or `building:part` tag                                                               |
| Roof test  | at most 60 % of the outline under OSM building footprints, measured on a 2 m lattice (`roofShare`, stored per sample)                 |
| Area       | 1,500–60,000 m² (was 3,000; small dealers are the weakest sites and were excluded only because a small area was almost always a roof) |
| Shape      | at least 8 corners, no sliver (unchanged)                                                                                             |
| Spacing    | references closer than 400 m share imagery and parcels; the richer one is kept                                                        |
| Per region | up to 6, richest outlines first (Austria: 2)                                                                                          |
| Regions    | all 16 German states, two to four cities each, and Vienna/Linz                                                                        |

Of 189 candidate ways in the 46 city boxes, 76 were taken; one was rejected
by the roof test. `public-fixtures.test.ts` checks on every test run that
no reference in the committed file is mostly roof and that hold-out states
do not appear among the tuning states.

|                |                                                                                                                                                                                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sites          | 76: Baden-Württemberg 6, Bayern 6, Berlin 6, Brandenburg 3, Bremen 3, Hamburg 6, Hessen 4, Mecklenburg-Vorpommern 6, Niedersachsen 6, NRW 6, Rheinland-Pfalz 3, Saarland 3, Sachsen 6, Sachsen-Anhalt 6, Schleswig-Holstein 1, Thüringen 3, Austria 2 |
| Hold-out       | 18: all of Schleswig-Holstein, Sachsen-Anhalt, Thüringen, Baden-Württemberg and Austria                                                                                                                                                               |
| Reference area | 1,545 to 57,755 m², median 10,290 m²; 8 under 3,000 m²                                                                                                                                                                                                |
| Roof share     | 0.01 to 0.58, median 0.29                                                                                                                                                                                                                             |

The benchmark runner now captures what an analysis sees: it passes the
vegetation raster of the context image to the boundary (it did not before),
and a dump holds the Bayern parcels read from the parcel map, the building
footprints and that raster. A replay of the dump gives the same scores as
the live run it was written by (mean IoU 0.667, hold-out 0.654 on this
capture).

### The engine on version 2

All 76 sites captured live on 19 November 2026 (imagery `auto`, 22
minutes), then replayed. These are the first figures against lots only.
They are those of cascade v14, described in the next section; v13 on the
same inputs is in its "Measured" table and differs in the second decimal.

|                                       | all (76)                          | hold-out (18) |
| ------------------------------------- | --------------------------------- | ------------- |
| Mean IoU                              | 0.667                             | 0.654         |
| Median IoU                            | 0.72                              | 0.75          |
| Mean missing share                    | 0.159                             | 0.227         |
| Mean excess share                     | 0.856                             | 1.818         |
| Winning stage                         | 68 parcels, 6 outlines, 2 circles |               |
| Reference vehicles inside the result  | 13,120 of 15,525 (85 %)           |               |
| Result vehicles outside the reference | 2,459 of 15,579 (16 %)            |               |
| Buildings cut by the outline          | 2 on 2 of 74 sites                |               |

The mean excess is carried by ten sites with more than 100 %; the median
excess is 0.06 and the median missing share 0.05. Per site, with 25 % as
the line for "missing" and "too much":

|                                 | Sites | neither | cut off only | too much only | both |
| ------------------------------- | ----- | ------- | ------------ | ------------- | ---- |
| All                             | 76    | 37      | 15           | 22            | 2    |
| Parcels with vehicles (stage 1) | 68    | 37      | 10           | 20            | 1    |
| Vehicle outline (stage 2)       | 6     | 0       | 5            | 0             | 1    |
| Circle (stage 5)                | 2     | 0       | 0            | 2             | 0    |
| Reference under 3,000 m²        | 8     | 2       | 1            | 5             | 0    |

Read plainly: half the sites are right to within a quarter either way; the
engine takes too much more often than it cuts off; the vehicle outline
always cuts off (median missing share 0.52); and five of the eight small
dealers get a result more than twice their lot.

**Limitations.** The references are still OSM outlines drawn by volunteers
and a proxy for the operational lot. The sites are in cities, two to four
per state, chosen by how detailed the outline is, which favours large,
well-mapped dealers. One capture on one day: imagery and service answers
differ between days. The hold-out sites were looked at in the per-site
table above, so they are no longer untouched.

## Cascade v14 (November 2026, buildings whole)

`CASCADE_VERSION` 14. Outlines ran through buildings: the user reported
buildings "cut in half, which makes no sense", and on the 17 sites of
reference set v1 the result cut the dealer's own showroom in two on both
Sachsen-Anhalt fixtures (62 % and 27 % of it inside).

### What happened

A parcel result is whole cadastral units (v12), and until v14 nothing in
stage 1 or stage 4 looked at buildings for the shape. A showroom that
stands across the line between the dealer's plot and a neighbouring one was
cut at that line whenever the neighbouring plot did not join — in the two
fixtures a plot of about 24,000 m² that the lot's vehicles do not stand on.
The parcel line under a building is a legal line; it is not the edge of the
site. Joining the neighbouring plot instead would have added 24,000 m² for
the sake of 1,500 m² of roof.

The vehicle outline (stage 2) had the same fault from the other side: it
ends about 10 m beyond the outermost vehicles, wherever that falls, and a
building joined only when the rows stand around it.

### What changed

| Change                                                                                                                                                                                                                                           | Where                                                                                         | Effect                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Buildings on the chosen parcels are whole.** A footprint of 25 to 20,000 m² with at least half its area on the chosen parcels is added along its own outline; holes the union leaves are filled. Nothing is added beyond `boundaryMaxAreaSqm`. | `withWholeBuildings`, `completeBuildings`; `wholeBuildingShare` 0.5, `wholeBuildingMinSqm` 25 | A parcel result is cadastral parcel lines plus the outlines of the buildings standing across them — both cadastral where the state publishes footprints. The neighbouring plot stays out. The trace reads "… 1 building(s) across the parcel line kept whole". |
| **The building at the point is whole** whatever its share on the parcels.                                                                                                                                                                        | same, `always`                                                                                | The point is the dealership's address or POI; its building is the showroom as a rule.                                                                                                                                                                          |
| **Stage 4 likewise.**                                                                                                                                                                                                                            | `parcelStage`                                                                                 | The parcel at the point is returned with the buildings across its line.                                                                                                                                                                                        |
| **A vehicle outline takes a building whole or not at all.** Where the outline runs through a building that did not join by the existing rule, it takes the building when it covers at least half of it and stops at its wall otherwise.          | `completeOutline`                                                                             | No outline through a roof. Buildings the outline surrounds are filled as before.                                                                                                                                                                               |

The vehicle counts do not change: vehicles on roofs are masked before the
boundary sees them. The area grows by the part of each building beyond the
parcel line.

### Measured

Frozen inputs of all 76 sites of reference set v2 (captured 19 November
2026), v13 against v14 on identical inputs:

|                                                    | v13                               | v14           |
| -------------------------------------------------- | --------------------------------- | ------------- |
| Sites                                              | 76                                | 76            |
| Results that change                                | —                                 | 11            |
| Buildings cut by the outline (circles not counted) | 11 on 10 sites                    | 2 on 2 sites  |
| Mean IoU, all / hold-out                           | 0.663 / 0.652                     | 0.667 / 0.654 |
| Mean missing share                                 | 0.165                             | 0.159         |
| Mean excess share                                  | 0.852                             | 0.856         |
| Reference vehicles inside                          | 13,120 of 15,525                  | unchanged     |
| Result vehicles outside the reference              | 2,459 of 15,579                   | unchanged     |
| Winning stage                                      | 68 parcels, 6 outlines, 2 circles | unchanged     |

The eleven changed sites: six gain under 100 m² (a corner of a building),
and five gain more. Against the references: a Bayern site whose hall stands
across the parcel line goes from 8,362 to 16,789 m² and from an IoU of 0.24
to 0.47; three sites improve by 0.02 to 0.08; one gets worse, from 0.22 to
0.20 (Rheinland-Pfalz, +4,802 m²: the result there starts from the plot
beside a road point and is not the dealer's lot in the first place, so the
buildings completed are not the dealer's either). No stage changes.

On the 17 sites of reference set v1: 5 change, cut buildings 3 → 1, both
Sachsen-Anhalt showrooms whole (19,400 → 22,510 m² and 22,364 →
25,578 m²).

**Not an independent result.** The share of one half was set before the 76
sites were captured and was not varied on them, but the rule was written
for the cut buildings these sites show, and "cut" is measured with the
same footprints the rule uses.

### Limitations of v14

- **Half is a convention.** A building with less than half its footprint on
  the chosen parcels stays cut, unless it is the building at the point. Two
  such buildings remain on the 76 sites; one of them is 47 % inside, and
  the reference cuts it too.
- **A neighbour's building can be taken.** Where a neighbour's hall stands
  mostly on a plot the lot chose, it is in the result whole. The rule has
  no evidence of whose building it is.
- **Only where footprints are known**: official ALKIS or LoD2 footprints
  (docs/official-buildings.md) and OSM buildings when cached. Elsewhere the
  outline is the parcel lines as before.
- **Footprints and parcels come from different services** and can be offset
  by a few decimetres; a building then counts as "across the line" by the
  width of that offset. Footprints with at least 98 % inside are left alone
  for this reason.
- **Bayern.** The parcels are read from a rendered map, where a building on
  a parcel line may be assigned to the neighbour's plot. Such a building is
  then mostly outside the chosen plots and is not completed.
- **On an image the line can still look wrong.** Aerial images that are not
  true orthophotos show roofs displaced from their footprints; an outline
  that follows the footprint then appears to cut the roof.
- The outline of stage 2 is a 1 m raster: the wall it stops at, or the
  building it takes, is traced to about a metre.

## Cascade v15 (November 2026, land-use sections outside Bayern)

`CASCADE_VERSION` 15. Since v12 a parcel result is whole cadastral units,
and outside Bayern a unit was a whole parcel: a meadow, wood or pond on the
dealer's plot was part of the result (see "Limitations of v12"). Bayern had
the finer cut because its parcel map draws land-use lines inside a parcel.

### Data source

The simplified ALKIS product of the AdV publishes the actual land use of
each parcel as sections with their own geometry (`ave:NutzungFlurstueck`:
`nutzart`, `bez`, `flstkennz`, a `gml:MultiSurface`). The sections tile the
parcel along the cadastre's lines. Probed live with GetFeature on
19 November 2026, on the same hosts and in the same CRS as the parcels:

| State                  | Service                                              | Licence                 |
| ---------------------- | ---------------------------------------------------- | ----------------------- |
| NRW                    | `wfs_nw_alkis_vereinfacht`                           | dl-de/zero-2-0          |
| Sachsen                | `geodienste.sachsen.de/aaa/public_alkis/vereinf/wfs` | free with attribution   |
| Niedersachsen          | `alkis_wfs_einfach` (LGLN)                           | CC BY 4.0               |
| Hamburg                | `WFS_HH_ALKIS_vereinfacht`                           | attribution LGV Hamburg |
| Hessen                 | `gds.hessen.de/.../alkis/vereinf/wfs`                | free (§ 24 HVGG)        |
| Brandenburg            | `alkis_vereinf_wfs`                                  | dl-de/by-2-0            |
| Mecklenburg-Vorpommern | `alkis_wfs_einfach`, EPSG:25833                      | as for the parcels      |

Sachsen-Anhalt and Schleswig-Holstein list the type in their capabilities
but reject the request ("not available for the WFS", "iiOperationParsing
Failed"); Thüringen, Rheinland-Pfalz, Berlin, Bremen, Saarland and
Baden-Württemberg do not publish it. Those states keep whole parcels.

### What changed

| Change                                                                                                                                                                                                                                                                                                           | Where                                                   | Effect                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sections read with the parcels.** In the seven states above `ave:NutzungFlurstueck` is fetched in the same search box, in parallel with the parcels, paged and completed near the point like them.                                                                                                             | `fetchLandUseSections`, `AlkisEndpoint.landUseSections` | One to four more requests per site to a host already used. A failed request leaves the parcels whole, keeps the answer for a day only and adds "land-use sections unavailable" to the trace. |
| **Each section belongs to the parcel holding a point inside it.** A parcel whose sections do not add up to its area within 3 % stays whole.                                                                                                                                                                      | `splitParcelsByLandUse` (`AREA_TOLERANCE`)              | A capped answer or a section from another parcel cannot reshape a parcel.                                                                                                                    |
| **Open-land sections are units of their own**, with the same rule as in Bayern: adjacent open sections form one patch, a patch of at least 100 m² is cut off when at least 100 m² of other use remains, and smaller lawns stay. The rest keeps the parcel's address; the patch has none and the land use "open". | `cutParcel`, `MIN_SECTION_SQM`                          | The open land joins only when dense with vehicles, as every open parcel. A lot takes the yard without its meadow, along the cadastre's own line.                                             |
| **No cut around an enclosed patch.** Where the rest would surround the meadow (a ring with a hole), the parcel stays whole.                                                                                                                                                                                      | `exteriorsWithoutHoles`                                 | Parcels carry no holes, and the cascade fills holes in a result anyway.                                                                                                                      |
| **Land use for Hessen and Brandenburg.** Their parcels carry no `tntxt`; the shares now come from the sections.                                                                                                                                                                                                  | `splitParcelsByLandUse` (`filled`)                      | The rules since v9 that read land use (streets by use, foreign use, open land) now apply in these two states too.                                                                            |

The cadastre cache key moved to `alkis:v6`, so cached parcels are fetched
again with their sections.

### Measured

The 76 frozen sites of reference set v2 (captured 19 November 2026) were
completed with the sections fetched live the same day, 38 sites in the seven
states (8,727 sections on 5,936 parcels). 143 parcels were cut, and 1,075
parcels in Hessen and Brandenburg took their land use from the sections. To
tell the two effects apart, the cut was also run without the land-use fill.

|                                       | v14                               | v15, land use only | v15             |
| ------------------------------------- | --------------------------------- | ------------------ | --------------- |
| Results that change                   | —                                 | 3                  | 5               |
| Mean IoU, all / hold-out              | 0.667 / 0.654                     | 0.668 / 0.654      | 0.670 / 0.654   |
| Mean missing share                    | 0.159                             | 0.158              | 0.158           |
| Mean excess share                     | 0.856                             | 0.856              | 0.863           |
| Buildings cut by the outline          | 2 on 2 sites                      | unchanged          | unchanged       |
| Reference vehicles inside             | 13,120 of 15,525                  | 13,129             | 13,129          |
| Result vehicles outside the reference | 2,459 of 15,579                   | 2,459 of 15,588    | 2,522 of 15,651 |
| Winning stage                         | 68 parcels, 6 outlines, 2 circles | unchanged          | unchanged       |

The five changed sites, each checked on the aerial image (state DOP, Esri
World Imagery for Hamburg):

- Hamburg: a pond on the dealer's plot is cut off along the land-use line
  (17,098 → 14,776 m², IoU 0.775 → 0.894); all 314 reference vehicles
  stay inside.
- Brandenburg: a car-park strip of the dealer, previously read as a
  parking strip without land use, joins (2,456 → 2,763 m², IoU 0.862 →
  0.944, 9 more reference vehicles inside).
- Brandenburg and Hessen: two parcels with land use no longer join as
  enclosed or by address (−70 m² and −155 m²; IoU unchanged).
- Mecklenburg-Vorpommern: the score gets worse (14,785 → 17,324 m², IoU
  0.211 → 0.180, 63 more vehicles outside the reference) and the result
  gets better. A plot with the dealer's address was two thirds wood and
  refused as foreign use; its paved part, a full car park beside the
  showroom, now joins by the address and the wood is cut off. The OSM
  reference there covers the showroom only (3,534 m²); the result already
  held 188 vehicles outside it before.

The other 33 sites are identical: most cut parcels are not part of a lot.

**Not an independent result.** The rule is the Bayern rule of v12 and was
not tuned on these sites, but none of the 18 hold-out sites lies in one of
the seven states, so the hold-out figures cannot move. Five changes are too
few for a figure; the judgement rests on the images.

### Limitations of v15

- Only in seven states. Sachsen-Anhalt, Schleswig-Holstein, Thüringen,
  Rheinland-Pfalz, Berlin, Bremen, Saarland and Baden-Württemberg keep
  whole parcels, with the meadow inside.
- The cut is where the cadastre registers open land, as in Bayern: a lawn
  the cadastre counts as trade land stays in; a paved yard it still lists
  as farmland or wood is a unit of its own and joins only when dense with
  vehicles.
- A meadow enclosed by the yard is not cut off (no holes in parcels).
- Each parcel needs its complete set of sections; in a dense town a capped
  answer can leave parcels far from the point whole.
- The sections are as current as the cadastre (`aktualit`), which can lag
  behind a site that was paved or extended recently.

## Site model (cascade v16, November 2026)

`CASCADE_VERSION` 16. Stage 1 no longer joins parcels by rules about the
vehicle lot; a fitted model decides parcel by parcel. This section records
why, how it was fitted and what it does and does not achieve.

### What the check found

On 19 November 2026 a hundred sites were captured as the app analyses them
(97 dealers drawn from the dealer directory in id order, three the user had
reported; 190 m image, vehicle detection, parcels, footprints, vegetation)
and every result of cascade v15 was looked at on the aerial image with the
parcels numbered:

| Verdict on cascade v15                                          | Sites |
| --------------------------------------------------------------- | ----- |
| Plausible                                                       | 80    |
| Too much (a neighbour, a garden, a plot across the street)      | 5     |
| Cut off                                                         | 3     |
| 160 m circle over a town centre (parcel at the point too small) | 3     |
| The point is not on a dealership (house, farm, pit, meadow)     | 9     |

On the 68 reference lots of `boundary-public-v2` whose point lies on the
reference, 40 were right to within a quarter either way. The errors sit with
the larger sites. Four causes were in the rules themselves:

- **Reach limits around the point.** Vehicles beyond 80 m were ignored and
  the continuation to 160 m could add at most 25 % of area. A dealer centre
  whose point lies at one end lost its other half (a reported site in
  Dresden: 28,620 m² of 58,072 m²). The limits had been tuned on reference
  set v1, half of which were showroom roofs.
- **Vehicle counts as the reason to join.** "Ten vehicles of the lot stand
  on it" is as true of the dealer next door as of the dealer's own yard: 17
  of the 68 reference sites took too much.
- **House numbers compared letter for letter.** "53", "53 b" and "53 c"
  counted as three addresses, so the plots of one property were
  "neighbours with another number".
- **A small parcel at the point was discarded** and the answer became the
  160 m circle.

A fifth finding decided the design: taking exactly the parcels that lie at
least half inside the reference gives a mean IoU of 0.86 (63 of 74 sites
above 0.8), against 0.67 for the engine. **Parcels are the right unit; the
choice of parcels was the problem.**

### The model

For a parcel `p` bordering the parcels chosen so far, `site-graph.ts`
measures the evidence and `site-model.ts` turns it into a probability with
a logistic model. Each weight is a log-odds contribution and can be read on
its own:

| Feature          | Weight | Meaning                                                                   |
| ---------------- | ------ | ------------------------------------------------------------------------- |
| `bias`           | −2.87  | A bordering parcel does not belong unless something speaks for it         |
| `borderOfParcel` | +1.25  | Share of its outline that borders the site                                |
| `openBorder`     | +0.94  | Metres of that border that are open ground on the image (saturates at 40) |
| `greenBorder`    | −1.21  | Share of that border that is vegetation: a hedge, a verge, trees          |
| `borderUnseen`   | −0.34  | The image does not show the border                                        |
| `thin`           | −0.78  | Larger than the site (×1.5) and sharing under 12 % of its outline         |
| `sharedBuilding` | +2.39  | A building stands on it and on the site                                   |
| `ownBuilding`    | −0.51  | It has a building of its own                                              |
| `firstBuilding`  | +1.71  | The site so far has no building, and it has one                           |
| `density`        | +1.71  | Vehicles per 1,000 m² of unbuilt area (saturates at 30)                   |
| `yard`           | +1.13  | Density × share of its vehicles within 25 m of the site                   |
| `lot`            | +1.22  | Vehicles on it in the rows of the lot at the point (saturates at 10)      |
| `firstLot`       | +1.92  | The site so far shows under 3 vehicles, and it shows 5 or more            |
| `unseen`         | −1.03  | Under half of it is on the image: its vehicles are unknown                |
| `addressSame`    | +0.87  | A house number of the site, letter suffixes aside                         |
| `addressOther`   | −1.28  | Only other house numbers                                                  |
| `residential`    | −1.27  | Share of housing in the cadastre's land use                               |
| `open`           | −0.40  | Share of farmland, woodland, parks                                        |
| `useUnknown`     | −0.65  | The cadastre publishes no land use here                                   |
| `sliver`         | +0.51  | Under 300 m²                                                              |

"The lot at the point" is the rows of vehicles (gaps of at most 12 m) that
stand on the parcel at the point or within 40 m of the point — the vehicle
lot of the earlier versions without its 80 m limit. Vehicle features are 0
for a parcel under half on the image, and `unseen` says so.

Growth is greedy: the most probable bordering parcel joins while one
reaches `joinAt` = 0.4, the evidence of the rest is read again against the
larger site, up to `boundaryMaxAreaSqm`. Three rules stand beside the model
because they are not a matter of weighing:

- **Roads never join** (`isRoadParcel`), nor does a parcel over 30,000 m².
- **A plot larger than a site with its own lot that merely touches it never
  joins** (`merelyTouches`): the model alone let a 14,000 m² new-car
  compound join a dealer over 30 m of fence, because its rows chained to his.
- **A plot the site encloses to 75 % joins** (the v8 rule), so the outline
  has no notch where the cadastre cuts out a transformer.

The parcel at the point is kept when it is small (the circle is no longer
drawn over a town centre for want of 300 m²) and, above 30,000 m², when it
holds at least 5 vehicles per 1,000 m² of unbuilt area (a dealer centre on
one parcel). A point on a field strip still declines stage 1 (v4).

### How the weights were fitted

`npm run benchmark:boundary:fit` (`site-model-fit.run.test.ts`, no network)
reproduces them from frozen inputs: the 68 usable reference sites, with the
vehicles of the 190 m image, and the 91 labelled directory sites. A
reference parcel is a member when half of it lies inside the reference; a
labelled site lists the parcels that surely belong and those that may
either way. The true set is grown round by round from the parcel at the
point, and every bordering parcel is one row with the evidence it shows
against the set at that time: 1,418 rows, 273 members. Logistic regression
with a ridge penalty of 1; rows of labelled sites weigh three times, as
there are fewer of them.

The labelled inputs name real businesses and stay outside the repository;
the reference inputs are public data and are written by
`BOUNDARY_BENCHMARK_DUMP`.

Tried and dropped because cross-validation showed no gain: boosted trees in
place of the logistic model, the dealer directory as evidence of a
neighbouring business (its weight came out near zero: one dealer is listed
under several names, several dealers under one address), vehicles standing
across the parcel line, shared border over the parcel's width, the area
ratio as such, vegetation share of the parcel.

### Measured

Both engines on identical frozen inputs, run as the analysis runs them
(125 m image, then 190 m when the engine asks). "Fine" is missing and
excess share both within 25 % of the lot.

|                                                  | Cascade v15   | Cascade v16   |
| ------------------------------------------------ | ------------- | ------------- |
| Reference lots fine (of 68)                      | 40            | 47            |
| … cut off / too much / both                      | 11 / 17 / 0   | 9 / 11 / 1    |
| … mean IoU                                       | 0.714         | 0.751         |
| … mean missing / excess share                    | 0.137 / 0.427 | 0.123 / 0.358 |
| Labelled directory sites fine (of 91)            | 86            | 83            |
| … cut off / too much / both                      | 2 / 3 / 0     | 5 / 2 / 1     |
| Wrong in all (of 159)                            | 33            | 29            |
| … of which not flagged for review                | 14            | 13            |
| Result or an offered alternative fine: reference | 45            | 49            |
| Result or an offered alternative fine: labelled  | 87            | 87            |
| Results flagged for review                       | 58            | 59            |
| Sites that take the 190 m image                  | 32            | 33            |

The replay of all 76 reference sites on the frozen inputs of 19 November
(`npm run benchmark:boundary:replay`, 125 m image only), against the v15
baseline on the same file:

|                                       | Cascade v15     | Cascade v16     |
| ------------------------------------- | --------------- | --------------- |
| Mean IoU, all 76                      | 0.670           | 0.723           |
| Mean missing / excess share           | 0.158 / 0.863   | 0.136 / 0.782   |
| Reference vehicles inside the result  | 13,129 (85 %)   | 13,560 (87 %)   |
| Result vehicles outside the reference | 2,522 of 15,651 | 1,843 of 15,403 |
| Buildings cut by the outline          | 2               | 0               |

The former hold-out states are among the sites the weights were fitted on,
so there is no untouched stratum left; the cross-validated figures below
stand in for it.

With weights fitted without the site's own group (state for references,
five folds for labelled sites) the whole engine scores 47 and 82. The
reported Dresden site goes from 28,620 m² to 58,072 m²; the three circles
over town centres become the parcel at the point.

Read plainly: large sites are complete where the reach limits cut them, and
the engine takes too much less often. It does **not** cut off fewer sites
than before, and on the typical small dealer it is no better than v15.

### Limitations of v16

- **A second building of the same dealer under another house number**, with
  a shared car park, gets 0.3–0.4 and is usually left out. On the reference
  set the same picture is as often the dealer next door; nothing on the
  image or in the cadastre tells the two apart. Such a result is flagged and
  the larger site is one click away, unless the parcel falls under 0.3.
- **The labels lean towards v15.** The directory sites were judged with
  v15's outline on the image, so "86 fine" for v15 is flattering and the
  weights learnt from them inherit that.
- **A parcel larger than the lot** (a retail park, a dealer's plot shared
  with another business) cannot be divided by choosing parcels; two Berlin
  and München reference sites take too much for that reason alone.
- **A car row on the neighbour's parcel** (a reported site in Bayern, where
  the user added the strip by hand) stays outside: the result is whole
  parcels.
- **A wrong point** (9 of 100 directory dealers) is not corrected; the
  off-site check and the `noLotAtPoint` flag are as before.
- The weights rest on 159 sites. They are a screening aid, not a finding
  about ownership; the result names its doubts for that reason.
- Without a vegetation raster (no image) every border counts as unseen, and
  without land use (Berlin, Bremen, Saarland) every parcel carries
  `useUnknown`: both make the model more reluctant, not more generous.

## Cascade v17 (December 2026)

`CASCADE_VERSION` 17, kept in `shared/boundary-version.ts` so the detail
view can tell an outdated result. A review of the whole site definition on
the frozen sets of 19 November (68 reference lots, 91 labelled directory
sites; the same inputs, 125 m image first and 190 m when the engine asks)
reproduced v16 exactly: 47 and 83 fine, 29 of 159 wrong, 13 of those not
flagged for review. The rendered error cases fall into four kinds:

- **The point on the wrong plot.** The geocoder puts the point on the plot
  opposite, under another house number, where a few cars stand at the kerb;
  the dealer's yard with the dealership's address lies across the road.
  v9 leaves the point where vehicles stand on its parcel, because a yard is
  often registered under the neighbouring number.
- **A neighbouring business on a parcel with the same address** (a block
  of several plots registered as one house number, a logistics hall beside
  a car compound): the model joins it at p ≥ 0.8.
- **A second building of the dealer under another number** with nothing on
  the image to tell it from the neighbour: left out at p 0.3–0.4.
- **A site that reaches beyond the image:** the result is plausible but cut
  at the edge of the 190 m image.

### What changed

- **A second start at the address** (`addressSiteElsewhere` in
  `cascade.ts`, limits `ADDRESS_SITE_LIMITS`). When the parcel at the point
  carries another house number, the parcel with the dealership's address
  lies at most 40 m away, the point's site neither contains it nor touches
  it (more than `adjacentParcelM` apart, i.e. across a road), and the site
  grown from it holds at least twice the lot vehicles, that site is the
  result. The point's site is kept as the alternative "Parcels at the
  point", and the result carries `anchorOffLot`, so a reviewer decides.
  An address next door that touches the point's site, or one farther off,
  is as often a yard under the neighbouring number or a second business of
  the owner: on the five frozen sites where a looser rule (150 m, any lot)
  applied, it fixed one and broke four.
- **Review when the site reaches beyond the image**
  (`siteBeyondImage` in `shared/boundary-review.ts`): a cascade result
  whose `quality.possiblyIncomplete` is set still after the wider image.
- **Further addresses from the editor reach the engine.** An address added
  with the editor's Address tool is stored on the location
  (`siteAddresses`), passed to every later run, and the frontier parcels
  that carry it join the site (`joinConfirmedAddresses` in
  `cascade-site.ts`), except roads and up to the area limit. They also
  count as the site's own address in the model's `address` evidence.
- **The vehicle hull reaches 120 m** (`maxReachM`, was 80 m). Measured on
  140 sites with the hull alone: fine on 55 at 80 m, 64 at 120 m, 61 at
  190 m.
- **The wider image is centred on the site** found on the first image (the
  middle of the box around the result, its doubtful neighbours and the
  point) instead of on the point; the radius stays 190 m. When the centre
  lies more than 50 m from the point, the parcels around it are read too
  and merged with the first lookup (`mergeParcels`). A frame grown to the
  site plus a 60 m margin was measured as well: it covered 1 % more of one
  reference lot, and none of the others, at up to 1.6 times the tiles on 10
  of the 23 reference sites that take the wider image, so it was dropped.
  The frozen sets were captured around the point, so the centring itself
  cannot be replayed; the tests check the frame, a live run the rest.
- **Results of an older version say so** in the detail view, with a button
  that recomputes the location. A drawn or confirmed boundary is never
  called outdated.

### Measured

|                                       | Cascade v16 | Cascade v17 |
| ------------------------------------- | ----------- | ----------- |
| Reference lots fine (of 68)           | 47          | 47          |
| Labelled directory sites fine (of 91) | 83          | 84          |
| … cut off / too much / both           | 5 / 2 / 1   | 4 / 2 / 1   |
| Wrong in all (of 159)                 | 29          | 28          |
| … of which not flagged for review     | 13          | 12          |
| Correct results flagged for review    | 43          | 47          |
| Results flagged for review            | 59          | 63          |
| Result or an offered alternative fine | 49 + 87     | 49 + 88     |

The one site the second start fixes is the Rheinland-Pfalz case above;
it is correct and flagged. `siteBeyondImage` flags one more wrong result
and three correct ones. These
are in-sample figures: every rule was set on the sets it is measured on.

### A blind check on new sites

To have figures no rule was set on, 50 further dealers were drawn at random
from the dealer directory (car dealers only, none within 300 m of the 100
sites of November, none within 300 m of each other) and captured on
14 December 2026 as the app analyses them (190 m image, detection,
parcels, footprints, vegetation). The parcels of each site were labelled
from the image with numbered parcels and vehicles only, without any
engine outline, so the labels lean towards no version. Five showed no
dealership (a house, an office campus, a road junction) and are left out.
The inputs and labels name real businesses and stay outside the
repository (`~/.dealership-risk/benchmarks/blind-2026-12-14/`).

|                                       | Cascade v16 | Cascade v17 |
| ------------------------------------- | ----------- | ----------- |
| Sites fine (of 45)                    | 36          | 36          |
| … cut off / too much / both           | 6 / 3 / 0   | 6 / 3 / 0   |
| … of which not flagged for review     | 1           | 1           |
| Correct results flagged for review    | 9           | 9           |
| Result or an offered alternative fine | 39          | 39          |

v17 changes no result there: no point lies on a plot opposite the
dealer's address in the way the second start needs, and the two sites
that reach beyond the image were flagged already. So the in-sample gain
above is the most v17 can claim, and the blind figure is the better
estimate of the engine as a whole: about 4 in 5 sites fine, and of the
wrong ones all but one flagged. Of the nine wrong, two found no lot at
the point and returned its parcel (stage 4), two miss the labelled site
entirely (once the point lies on another business's plot, once a vehicle
hull is drawn beside the site), two stage-1 sites are cut by
about half, and three take too much (two of them flagged with a fine
alternative on offer).

### Tried and dropped

Measured the same way and not kept, so they are not tried again:

- **Three more model features** — the share of the parcel registered as
  traffic area, "own building and at least 15 m of street front" (a
  business of its own), and "the site's first building on a parcel larger
  than the site". Refitted with cross-validation, the fit gave the street
  front +0.16 and traffic area −0.19 (the opposite of the intent), and the
  cross-validated engine did not improve (labelled sites: miss 0.026 →
  0.028).
- **An enclosed parcel that is mostly vegetation without vehicles stays
  out** (a strip of trees between yards): no effect on either set.
- **"Rows continue past the outline"** as a review trigger (vehicles in
  12 m chains that start inside the result and leave it): with at least 10
  such vehicles and a 25 % share it catches 5 of 16 cut-off sites but flags
  16 correct ones that were not flagged before. The `vehiclesOutside` rule
  (10 vehicles and 25 % of the lot outside) stays.
- **Confidence from the decisions** instead of the fixed stage value: the
  expected misassigned area (Σ (1 − p) · area of joined parcels plus
  Σ p · area of bordering parcels left out, over the site's area) separates
  wrong from right stage-1 results with an AUC of 0.67. As a review trigger
  at 0.2 it would catch 3 more wrong results and flag 18 more correct ones.
  The stage confidences stay; a doubtful join or a capped growth still
  lowers stage 1 to 0.6.
- **The archived images as a model feature** (share of images on which
  a bordering parcel is in use, and share in use together with the parcel
  at the point): refitted with cross-validation on the 49 sites below, the
  misassigned area grew (180,000 → 183,000–193,000 m²). The model already
  sees most of what the archive shows; only the two narrow rules below
  carry.

### Archive images

A user can have the image series of a site scanned (`docs/stock-over-time.md`):
every archived image of the lot is counted with the analysis detector.
Since v17 a new analysis of that site reads those counts for the boundary
as well (`archiveVehicles` in `imagery/stock-series/series.service.ts`,
`CascadeInput.archiveScenes`, `ARCHIVE_LIMITS` in `cascade-site.ts`).
Without a scanned series nothing changes; the series is never scanned for
the boundary alone, since it takes minutes per site.

**What is read.** Dated images of at most 0.31 m, every tile loaded, not a
repeat of another image (`markDuplicates`) and not excluded by a reviewer;
on each, the vehicles of the whole capture at its standard threshold with
roofs masked. A parcel is _in use_ on an image with at least 3 vehicles
and 4 per 1,000 m². The rules need two such images or more.

**The two rules,** applied after the model's growth and before parcels of
confirmed addresses and enclosed gaps join:

1. A joined parcel (not the one at the point) in use on fewer than 10 % of
   the images leaves the site: a hall, a neighbour's lot or a car park that
   happened to be full on today's image.
2. A bordering parcel the model left out joins when it is in use on at
   least two thirds of the images, on at least half of the images that
   show the parcel at the point in use, and the model gave it at least
   0.1: stock that happened to stand elsewhere on today's image.

Parcels cut off from the parcel at the point by a departure leave too. The
trace names how many parcels left and joined, and on how many images.

**How it was found and checked.** The archive of 56 frozen sites (all 28
wrong results of v17 and 28 drawn at random from the correct stage-1
results) was captured on 14 December 2026 as the app scans it (Esri
Wayback and the state archives, dated images of at most 0.31 m, at most 8
per site, detector and roof mask of the analysis); 49 had two or more
usable images (median 6). As a feature the archive did not help (above).
The two rules were chosen there, then applied unchanged to the 45 blind
directory sites, whose archive was captured the same way (38 with two or
more images). The whole engine, frozen inputs, with and without the
archive:

|                                         | Without archive | With archive |
| --------------------------------------- | --------------- | ------------ |
| November sites fine (of 56; in-sample)  | 28              | 31           |
| … wrong and not flagged                 | 12              | 10           |
| Blind sites fine (of 45; out-of-sample) | 36              | 38           |
| … wrong and not flagged                 | 1               | 1            |

No site went from fine to wrong in either set. On the blind set the rules
changed seven results: two wrong ones became fine (a yard joined that was
empty on today's image; a neighbouring parcel full of cars on it
left), three fine ones moved by a few parcels and stayed fine, and two
wrong ones changed size and stayed wrong (one took a further parcel, one
lost one). On the blind set the archive alone separates members from
non-members among the bordering parcels with an AUC of 0.92, the model
with 0.95.

**Limitations.** The rules rest on 87 sites, of which 38 were not used to
set them; two blind sites improved, which is too few to state a rate. The
archive shows parking, not ownership: a neighbour's lot in use with the
dealer's on every image still joins, and a showroom parcel without cars
around it leaves when the model had joined it (the parcel at the point
never leaves). Images of different years show different sites when the
site changed; the rules do not read the outlines a user drew for earlier
periods. Wayback lists one picture under several dates now and then; such
repeats are dropped, others may remain.

### Limitations of v17

- The second start rests on one fixed site and four it must leave alone;
  its limits are deliberately narrow, and a point on the wrong plot whose
  dealer is next door (not across the road) is still not corrected.
- Further addresses act only on a later automatic run: a manual outline is
  kept on re-analysis, so they matter once the outline is reset.
- The parcels around a shifted image centre are read with the same 250 m
  radius; the corners of the 190 m image beyond that stay unknown.
- Measured on 45 blind sites v17 is as good as v16, no better, unless the
  site's image series is scanned (see "Archive images"); the other gains
  are in-sample.
- Everything else in "Limitations of v16" still holds.

## Cascade v18 (December 2026)

`CASCADE_VERSION` 18. On 23 December 2026 four reviewers (an underwriter, a
critical tester, a cadastre clerk, a developer) judged 160 sites drawn at
random from the dealer directory, all states, none within 300 m of an
earlier set. v17 was fine on 111, wrong on 33 (10 of them without any
review flag) and unclear or disputed on 16. The model itself was rarely the
cause; most errors came from data that was missing without a word.

### What the check found

- **Parcels cut off silently.** Rheinland-Pfalz and Thüringen apply the
  feature limit first, drop what lies outside the box and report the rest
  as the total: "244 of 244" for a box with 619 parcels. The app took that
  for complete and drew the site from the parcels that happened to come.
- **Evidence missing in some states.** No buildings in Hamburg and Bayern
  (when the tile came late), no addresses or land use in Bremen, no land
  use in Berlin, Schleswig-Holstein and Saarland, no addresses in Saarland.
- **A point in the middle of the street** when the geocoder knew the street
  but not the house number, and nothing said so. "195;197", "195-197" and
  "12a-c" were not understood as house numbers.
- **Flags that said too little and too much:** 37 correct outlines flagged,
  10 wrong ones not, and most flagged ones without an alternative.

### What changed

- **Complete parcels** (`pageMayContinue` in `alkis-parse.ts`): 1,000
  features per request, up to 3 pages; a total is believed only when the
  page is less than 90 % full.
- **Address points and land-use areas** are read beside the parcels in
  Berlin, Bremen and Saarland as before in Baden-Württemberg
  (`parcel-attributes.ts`), and from the answer itself in
  Schleswig-Holstein. Land use inside a hole of a polygon (a block inside
  the road network) no longer counts as that polygon's use.
- **Buildings:** Hamburg's simplified ALKIS; in every state the nationwide
  tiles stand in when the state's service has none. In Bayern they
  come first, so the outline does not depend on how fast the LoD2 tile loads. "Answered, nothing
  there" is told apart from "did not answer".
- **Address before position.** House-number lists and ranges are read
  (`shared/address-parts.ts`). A geocoder hit that marks neither the house
  number nor the dealership by name is replaced by the parcel that carries
  the address within 400 m (`cadastre-address.service.ts`), if there is one
  place with it. Otherwise the point stays, the site is marked
  (`positionImprecise`), confidence is capped at 0.4 and a later analysis
  looks the address up again.
- **New review reasons:** only the street was found (`addressImprecise`);
  at least half of the outline carries other house numbers although its own
  is known (`otherAddress`); buildings are known but none stands inside
  (`noBuilding`); at least 5 and 25 % of the vehicles inside stand on a
  building footprint and are not counted (`roofVehicles`); a source did not
  answer (`sourcesMissing`). The incomplete cadastre is now reported
  whenever the parcel at the point is missing.
- **Sharper old ones:** `vehiclesOutside` needs 35 % of the lot (was 25 %);
  on small lots 4 vehicles and 50 % suffice. A doubtful parcel lowers the
  confidence only from 15 % of the outline on.
- **Alternatives to choose from:** the parcel at the point alone, and the
  site together with a yard of at least 5 vehicles within 25 m, also across
  a street (`neighbourYards`). Neither changes the result.
- **A detected count inside the fallback circle enters no sum** over sites
  (see risk-model.md).

### Measured

The 160 sites, replayed on the frozen images with the sources read again;
changed outlines were judged again from before/after images. In-sample:
the thresholds were set on these sites.

|                                | v17 | v18 |
| ------------------------------ | --- | --- |
| Fine                           | 111 | 116 |
| Wrong                          | 33  | 25  |
| … of which not flagged         | 10  | 5   |
| Unclear or disputed            | 16  | 19  |
| Fine but flagged               | 37  | 30  |
| Flagged without an alternative | 33  | 5   |

The earlier sets carry frozen data without the new sources, so they show
the rules alone. Nothing was tuned on the blind set.

|                                  | v17 | v18 |
| -------------------------------- | --- | --- |
| Reference lots fine (of 68)      | 47  | 47  |
| … result or an alternative       | 49  | 53  |
| … wrong and not flagged          | 11  | 12  |
| Labelled directory sites (of 91) | 84  | 84  |
| … fine but flagged               | 29  | 26  |
| … wrong and not flagged          | 1   | 1   |
| Blind sites fine (of 45)         | 36  | 36  |
| … result or an alternative       | 39  | 42  |
| … fine but flagged               | 9   | 9   |
| … wrong and not flagged          | 1   | 1   |

### Limitations of v18

- A second yard under another house number still does not join by itself: a
  dealer's yard and a neighbour's look the same in the open cadastre, and
  the owner is not published. It is offered as an alternative, so the count
  is too low until someone picks it.
- Bayern publishes no parcel addresses: there neither the parcel lookup nor
  `otherAddress` works (since v19 the building tiles supply them).
- `roofVehicles` could not be calibrated on the stored runs, which hold
  only the counted vehicles; its limits are assumptions.
- 5 of the 160 outlines are still wrong without a flag. The image and the
  cadastre show nothing unusual there.

## Cascade v19 (December 2026)

`CASCADE_VERSION` 19. The same day four new reviewers in the same roles,
without knowledge of the first round, judged v18 on 172 sites: 140 new ones
from the dealer directory and 32 of the first round in the four states with
the fewest dealers. Of the 172, 125 were fine, 34 wrong (7 without a review
flag) and 13 unclear or disputed. Two reviewers judged 36 sites independently
and agreed on 35.

### What the check found

- **Plots cut out of a larger parcel.** The app read only the outer ring. A
  dealer's plot inside a field or an estate was then covered by two parcels,
  and the larger one could win (one site grew from 6,555 to 13,707 m²).
  About a third of the sites have such a parcel nearby.
- **Enclosed neighbours.** Each neighbour that joined because the lot
  encloses it enclosed the next: a filling station and three neighbours.
- **An outline of kerbside cars** that lost nearly all of them again when the
  street was cut out (21 vehicles → 0).
- **Land-use names** of Rheinland-Pfalz and Nordrhein-Westfalen that were
  sorted as "other".
- **Reasons that were missing or wrong:** the cadastre not reachable, two
  places for one address, the dealership's own house number on another plot,
  and "install a model" where in truth no image had loaded.

### What changed

- **Holes are part of a parcel** (`ParcelFeature.holes`): area, point in
  parcel, vehicles on it, land use and shared borders. The smallest parcel
  over the point is the start. The outline itself still has no holes.
- **An enclosed plot with another house number** joins only up to 200 m²
  (`encloseParcels`), like enclosed housing before.
- **A vehicle outline** is declined when fewer than half of its vehicles
  remain once the streets are cut out (`hullMinKeptShare`).
- **House numbers in Bayern** come from the federal building tiles
  (`fetchBkgAddresses`), which the analysis loads anyway. The address model,
  `otherAddress` and the lookup of an address now work there as well.
- **Land-use names** from real answers (`classifyLandUse`). "Platz" stays
  "other" on purpose: as a road it cost two dealers their stock.
- **New review reasons:** `cadastreUnavailable`, `addressAmbiguous` and
  `addressElsewhere` (a parcel with the dealership's number lies outside and
  its lot holds at least 10 vehicles and twice as many). The site there is
  offered first (`alkis-site-address`); the outline does not move.
- **Every suggestion carries its vehicle count** (`vehicleCount`). A
  suggestion with at least 30 vehicles and 50 % more is mentioned, without a
  duty to review: the rule finds 6 of the 7 unflagged wrong outlines but also
  20 correct ones (`shared/boundary-suggestions.ts`).
- **Repeats are gone:** a suggestion with the area of another is left out.
- **Bayern does not wait for the LoD2 download** while the building tiles are
  complete (docs/official-buildings.md).
- **A hand count** made at a place that was only near the address stays
  behind when the next analysis finds the lot more than 30 m away.

### Measured

Outlines replayed on the frozen images with the parcels read again. The
changed outlines were judged from the image by the developer only, not again
by independent reviewers, and the rules were made on these sites.

|                        | v18 | v19 |
| ---------------------- | --- | --- |
| Fine (of 172)          | 125 | 130 |
| Wrong                  | 34  | 29  |
| … of which not flagged | 7   | 7   |
| Unclear or disputed    | 13  | 13  |

On the 160 sites of the first round 7 outlines or their flags changed; one
wrong outline became right and none became wrong.

The earlier sets carry frozen parcels without holes and new land-use names,
so they show only the rules. Nothing was tuned on the blind set.

|                                  | v18 | v19 |
| -------------------------------- | --- | --- |
| Reference lots fine (of 68)      | 47  | 47  |
| Labelled directory sites (of 91) | 84  | 84  |
| Blind sites fine (of 45)         | 36  | 36  |

So the gain is on sites with the faults named above; on an average site v19
is as good as v18.

### Limitations of v19

- A second yard under another house number is still only offered. In the
  underwriter's estimate over 100 sites this leaves about 8 % of the vehicles
  uncounted.
- 7 of the 172 outlines are still wrong without a review flag.
- The outline depends on where the point lies: moving it by 5, 10 or 20 m
  gave another outline on 4, 8 and 15 of 63 sites.
- Vehicles under canopies are not seen.
- Bayern's parcel map colours mixed use and public buildings like housing.
- Parcels are units of the land survey. They say neither who owns a plot nor
  who uses it.

## Cascade v20 (January 2027)

`CASCADE_VERSION` 20. The rules of the cascade are those of v19; what changed
is which buildings it is given, and what it says about OpenStreetMap.

### What was wrong

The same site got another outline on its second analysis. The analysis does
not wait for the public Overpass servers, so the first run has no OSM data
and a later one finds it in the cache. OSM's buildings were then added to the
official ones, for the outline and for the roof mask. On one image, site 412
of the sample portfolio went from 77 to 326 vehicles and its hail EAL from
€ 325 to € 1,375, without a word to the user.

### Measured

Frozen inputs with today's official footprints and OSM data of 1 January
2027; OSM answered for 75 of the labelled sites. "Fine" means at most 25 %
missing and 25 % too much.

| Buildings given to the cascade | Fine (68 reference lots) | Missing | Fine (7 blind sites) | Outlines changed (of 75) |
| ------------------------------ | ------------------------ | ------- | -------------------- | ------------------------ |
| Official only (v20)            | 43                       | 13.1 %  | 5                    | –                        |
| Official + OSM (v19, cached)   | 44                       | 10.1 %  | 6                    | 12                       |
| Official, each listed twice    | 42                       | 11.8 %  | 6                    | 7                        |

- With OSM four sites became fine and two stopped being so. That is too few
  to call either better. At site 412 neither outline fits the lot.
- **Part of the effect is not information.** Listing every official building
  twice moves 19 of 210 outlines: a building mapped by both sources counted
  twice in the built area of its parcel.
- In the roof mask OSM removed 7 of 13,225 vehicles inside the reference
  lots that the official footprints had left.

### What changed

- **OSM's buildings stand in only where there are no official ones**
  (`osmWithoutOfficial`), for the outline, the roof mask and the map overlay.
  In Germany the official footprints answer within the analysis.
- **New review reason `osmMissing`:** OSM had not answered, and it could have
  decided: no official building at the site, or neither parcels nor vehicles
  gave a lot, so that OSM's dealer area (stage 3) might. On the 332 directory
  sites of December 2026, analysed without OSM, the second case is at most 17.
- No waiting was added. Waiting for OSM was the alternative: a healthy server
  takes 20 to 30 seconds per site, and on the day of the measurement two of
  three refused the connection.

### Limitations of v20

- Where `osmMissing` is shown, a second analysis can still give another
  outline. It is announced, not prevented.
- A result that had OSM buildings in it changes once when it is recomputed.
- The outline still depends on the other sources: when a state's building
  service is too slow, the nationwide tiles are used instead.
- The references are OSM dealer areas, so stage 3 cannot be judged on them;
  on the 7 blind sites it changed nothing.

## Earlier engines (removed)

Version 0.2 ranked candidates from ALKIS, OSM, Nominatim and Overture; 0.2.x
also had a fusion engine (an evidence raster with region growing, about fifteen
hand-set weights, and cadastral snapping). Both are removed from the code. The
legacy results above remain the baseline; earlier sections of this document
describe what they found.

## Cadastre coverage

`alkis.service.ts` queries one open WFS per state. Each was probed with
GetCapabilities and a live GetFeature at a known point before it was added:

| States                                          | Service type                                                                         | Notes                                                                                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| NRW, Rheinland-Pfalz                            | AdV simplified `ave:Flurstueck`, EPSG:4326                                           | Address and land use per parcel.                                                                                                              |
| Thüringen                                       | AdV simplified `ave:Flurstueck`, EPSG:4326                                           | Filters only on a UTM 32 box (EPSG:25832); the search box is converted (`toUtm32`). Address and land use.                                     |
| Sachsen, Niedersachsen, Sachsen-Anhalt, Hamburg | AdV simplified `ave:Flurstueck`, EPSG:4258; INSPIRE `cp:CadastralParcel` as fallback | Address and land use. Sachsen answers EPSG:4326 with an HTML page. Hamburg always reports `numberReturned="0"`; a full page counts as capped. |
| Hessen, Brandenburg                             | AdV simplified `ave:Flurstueck`, EPSG:4258; INSPIRE as fallback                      | Address on the parcel (no `tntxt`); land use from the sections since v15.                                                                     |
| Mecklenburg-Vorpommern                          | AdV simplified `ave:Flurstueck`, EPSG:25833 (UTM 33); INSPIRE as fallback            | Address and land use. Box and geometry converted (`utm.ts`).                                                                                  |
| Schleswig-Holstein                              | AdV simplified, stored query `ave-by-bbox`, EPSG:25832; INSPIRE as fallback          | Address on the parcel, land use from the `Nutzung` areas of the same all-layer answer (v18).                                                  |
| Baden-Württemberg                               | INSPIRE `cp:CadastralParcel`, EPSG:4258, plus `nora:` address points and land use    | Address and land use attached from the separate layers (`bw-parcel-attributes.ts`).                                                           |
| Saarland                                        | INSPIRE `cp:CadastralParcel`, EPSG:4258                                              | Addresses and land use (HILUCS) from the INSPIRE layers since v18. Reports `numberReturned="0"` like Hessen.                                  |
| Bremen (city and Bremerhaven)                   | AdV `adv:AX_Flurstueck` (simple features), EPSG:4258                                 | Served by LGLN Niedersachsen. Building addresses and land use from its own layers since v18.                                                  |
| Berlin                                          | `alkis_flurstuecke:flurstuecke`, EPSG:4326                                           | Address points and land use from separate layers since v18.                                                                                   |
| Bayern                                          | Parcel map (WMS, raster), read back into polygons                                    | No vector parcels are open. Land use from the fill colour; house numbers from the federal building tiles since v19. See "Cascade v9".         |

All 16 states have parcels since v10 (Saarland's service had moved). In
**Bayern** the INSPIRE and AdV vector services answer 401/403 without a
login and parcels are charged per parcel (see "Cascade v3 → Data
sources"); since v9 the open parcel map stands in for them.

Land-use sections (`ave:NutzungFlurstueck`, v15) are read in NRW, Sachsen,
Niedersachsen, Hamburg, Hessen, Brandenburg and Mecklenburg-Vorpommern.

Paging: NRW honours `startIndex`; Niedersachsen answers every page with the
first (probed 13 November 2026), so capped answers there are completed with
the smaller fallback query.

### Points near a state border

The state of a point is picked offline from rough rectangles
(`statesForPoint`), which overlap on purpose: a point near a border has two
or three candidate services. Since 25 November 2026 `fetchParcelsNear` asks
the candidates at once (`first-answer.ts`) and applies one rule:

1. The state whose parcels contain the point answers, as soon as its
   service does. The other requests run on and fill the cache.
2. If no state's parcels contain the point, the first candidate in the
   order of `statesForPoint` that has parcels answers, once all candidates
   have answered or failed.

The result does not depend on which service is faster. Before, the
candidates were asked in turn and the first with any parcel in the box won.
That had two faults. A neighbouring state's service that was down held up
the right one for its timeouts and retries on both of its endpoints:
Petershagen (NRW) lies in the rectangle of Niedersachsen, whose two
services timed out on 25 November 2026; every new lookup there took 90 s
(2 endpoints × 3 attempts × 15 s) before NRW was asked, which answers in
about 0.5 s. And right at a border, the earlier state's parcels across the
border won over the state that holds the point.

Measured on the reported case, cold cache, Niedersachsen down: the parcels
around "Dingbreite 5, Petershagen" in 0.7 s, the lookup of the further
address "Dingbreite 6" (house coordinate plus parcels) in 1.3 s; before,
about 105 s. Of 22 cached cadastre answers of the reporting portfolio, 14
contain their point and 8 are empty (a neighbouring state's answer at four
points, both candidates' at two points in Bayern); none has parcels without
the point, the case of rule 2.

Limitations: a point in an overlap now costs one request per candidate
state even when the first would have answered, and rule 2 waits for every
candidate, also a dead one, until the circuit breaker opens. The official
house coordinate (`house-coordinates.service.ts`) asks its candidate states
the same way: the first exact match of street, number and postcode answers.

### When a state's service is down

Two rules since 25 November 2026:

1. **A cadastre request that timed out is not sent again**
   (`retryTimeouts: false` in `http.service.ts`). A timeout is the 15 s of
   this app without an answer, or the network stack giving up on the
   connection. Quick failures (a refused connection, HTTP 502 or 503) are
   still retried twice. Before, each endpoint was asked three times, so a
   dead service with a fallback endpoint cost six timeouts.
2. **"No parcels here" only when every candidate state said so.** If one
   candidate failed, or is skipped by the open circuit breaker, and the
   others are empty, the status is `transientFailure`, not `successEmpty`.
   Before, a neighbouring state's empty answer was reported as "no parcels
   here" although the point's own service had not answered; the analysis
   then lacked its note "cadastre service unreachable — re-analyse when
   online", and the boundary editor said there were no parcels.

Measured live at Stolzenau (Niedersachsen, both of its endpoints down, NRW
as the second candidate), cold cache, with Node's network stack: 77.5 s
and "no parcels" before, 25.0 s and "unavailable" after. In the app
(Chromium's network stack, where each attempt ran into the 15 s) a dead
Niedersachsen cost 6 × 15 s = 90 s, read off the cache timestamps of the
reported search; by the same count it is now 2 × 15 s, which was not
measured in the app.

Limitations: a service that is alive but needs more than 15 s for an answer
gets no second try; its fallback endpoint (geometry only, cached for a day)
or the next stage of the cascade takes over, and the result says so. The
remaining wait is one timeout per endpoint, one after the other, and a
repeated lookup pays it again until three lookups in a row have failed and
the circuit breaker skips the state for 30 s.

### Adding a country

The boundary orchestration (`boundary.service.ts`) and the cascade know no
country. They ask the **country profile** at the point
(`src/main/services/parcels/`) for its parcel sources and only ever see
parcels (`ParcelFeature`). Germany is the only profile today
(`parcels/germany.ts`); the refactor that introduced it (December 2026)
changed no result: the replay of all three frozen 76-site dumps and a
152-run check of `detectBoundary` with every source mocked from the dump
gave byte-identical output before and after.

A `CountryProfile` (`parcels/types.ts`) holds:

| Field                             | Germany                                                                                   |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| `code`, `bbox`                    | `DE`, a rough box with a margin for border sites; it picks the profile for a point        |
| `regionsAt(lat, lon)`             | federal states by rough box, smallest first (`statesForPoint`)                            |
| `parcelProviders` (ordered)       | 1. `de-alkis`: the state ALKIS services; 2. `de-by-parcel-map`: Bayern's parcel map       |
| `streetAt(lat, lon)`, optional    | Bayern's land-use map as a street test for a point without parcels                        |
| `namesOtherCountry`, `postalCode` | the foreign-country list and the German five-digit postcode rule (hail zone table lookup) |

The order of `parcelProviders` is a contract. The **first** provider is the
cadastre of record: it is asked in parallel with OSM and the footprints,
waited for (its own timeouts bound it), and its status, truncation and
complete radius are what the boundary trace reports. **Later** providers
only fill a gap: each is asked when no earlier one returned a parcel, and
only until the analysis' building deadline. A provider checks its own
coverage and returns null where it has none; it may offer `prefetch`,
which the analysis calls when it starts (`prefetchParcelSources`).

To add a country:

1. Write its providers, each returning a `ParcelLookup` with
   `ParcelFeature`s (ring in lon/lat, area, and where the source has them
   address and land use, which the cascade's address and land-use rules
   read).
2. Write its profile and add it to `COUNTRY_PROFILES` in
   `parcels/profiles.ts`. Boxes may overlap at a border; the first profile
   whose box holds the point answers, so a smaller country goes first.
3. Capture frozen inputs for sites in the country (`BOUNDARY_BENCHMARK_DUMP`)
   and check the cascade's tuned limits there before trusting the result:
   every threshold in this document was fitted on German parcels.

Not behind the profile yet: official building footprints
(`detection/roof-mask.service.ts` reads the German state and Bayern LoD2
services), the boundary editor's parcel lookup (`parcel-picker.service.ts`
chains ALKIS and Bayern's map itself), house coordinates and object heights
(state services) and the hail zone table, which is keyed by German
postcodes.

## Verified negative results

Recorded so they are not rediscovered. Both were probed live on 14 Sep 2026.

**A 16-state ALKIS endpoint table does not work.** A predecessor project
(`JanisKre/DealerShipRiskMapping`) carried direct state ALKIS WFS endpoints for
all 16 states. Probed live, **16 of 16 failed** — mostly HTTP 404, plus 400,
403, a service exception, a dead connection, and one service that answered with
no geometry. The seven INSPIRE endpoints this project uses were re-verified
through the same harness and all returned parcels, so the harness was sound.
Extending coverage to the remaining nine states needs real service discovery
via the GDI-DE / INSPIRE catalogue, not a copied table.

**`CQL_FILTER=INTERSECTS(...)` is silently ignored.** A point in the North Sea
returns the same parcels as an unfiltered request. It answers HTTP 200 with
plausible data, which makes it more dangerous than an outright rejection: any
logic built on "a direct INTERSECTS hit identifies the property" would be
quietly meaningless. BBOX is the only spatial filter these services honour, so
containment is decided client-side and reported as `containsAnchor`.

**Copernicus HRL Imperviousness WCS is not reachable** at
`land.copernicus.eu/wcs` — it returns the marketing site with HTTP 404. The
imperviousness layer remains the single most attractive addition to the
evidence raster (10 m sealed-surface percentage, Europe-wide, directly measures
what the colour heuristic only approximates), but it needs a working endpoint
first.

## Limitations

- The engine produces a **screening estimate**, not a survey. It must not be
  presented as an engineering, legal or underwriting determination of site
  extent.
- Cadastral parcels exist for all 16 German states (see "Cadastre
  coverage"; in Bayern read from a rendered map); in Austria the answer is
  the outline of the detected vehicles, a cached OSM dealer area or the
  circle.
- Parcel addresses are available in every state but Bayern, land use in all
  (since v18). A layer that does not answer is reported (`sourcesMissing`).
- Which neighbouring parcels belong to a site is an estimate from the image
  and the cadastre (see "Site model"), not a statement about ownership.
- Imagery vintage is provider-dependent and often unknown, so a recently
  rebuilt or extended site may be scored against years-old imagery.
- OSM reference polygons are mapper-dependent: an IoU of 1.0 against them
  would indicate a measurement artifact, not perfection.
