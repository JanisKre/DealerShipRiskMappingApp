# Aerial imagery sources and capture dates

Vehicle counts are only as current as the image they are counted on. This
note documents which imagery the app uses, how the capture date is
determined, and how a source is chosen per location.

Implementation: `desktop-app/src/shared/imagery-sources.ts` (registry and
decision rule), `desktop-app/src/main/services/imagery/imagery-source.service.ts`
(candidates and the map's choice),
`desktop-app/src/main/services/imagery/tiles.service.ts` (capture and fallback),
`tile-load.ts` (one tile, blank or not) and `source-health.ts` (services that do
not answer), both beside it. Tests: `imagery-sources.test.ts`,
`imagery-source.service.test.ts`, `tiles.service.test.ts`,
`capture-fallback.test.ts`, `tile-load.test.ts`.

## Sources

| Source                  | Resolution                                                       | Capture date from                                                                                                                                                                                                 | Coverage                                                  |
| ----------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Esri World Imagery      | 0.3–0.5 m satellite, 0.1–0.2 m where Esri uses state orthophotos | Esri metadata layer for the zoom level (`World_Imagery/MapServer` layers 5–18, `SRC_DATE`)                                                                                                                        | worldwide                                                 |
| State orthophotos (DOP) | 0.1–0.2 m                                                        | The state's own flight-date layer where one is registered (NW `nw_dop_utm_info`, BY `by_dop20_info`, SN `sn_dop_020_info`), else the BKG flight index `sgx.geodatenzentrum.de/wms_info`, layer `dop` (`bildflug`) | 15 states with an open, keyless service (all but Hamburg) |

Esri is a mosaic: the same point can show a different scene, from a different
date, at each zoom level. In October 2026, for example, Dresden showed a
February 2025 GeoEye-1 scene at z12–19 and a 2020 Saxon orthophoto at z20,
the zoom vehicle detection runs at. Dates are therefore always resolved for a
specific point _and_ zoom.

Sachsen-Anhalt has been served since November 2026
(`ST_LVermGeo_DOP_WMS_OpenData`, layer `lsa_lvermgeo_dop20_2`, dl-de/by-2-0,
dated by the BKG index). Hamburg stays on Esri: its open time series
(`wms_dop_zeitreihe_unbelaubt`) also carries Maxar imagery under a closed
licence according to its capabilities, and it answers no GetFeatureInfo, so
no date per tile. The nationwide BKG orthophoto service (`wms_dop`) needs a
licence and is not used.

Baden-Württemberg has two official endpoints of the same product (DOP20,
0.2 m). Measured on 2026-12-29 at the 65 sample dealerships in the state
(`datasets/`), the WMS answered plain white tiles with HTTP 200 at 60 of
them. The WMTS (`WMTS_LGL-BW_ATKIS_DOP_20_C`) had a real image at z20 for 62,
but mostly white tiles at z18 and z19, and at some sites white blocks at z20
as well (54 of 81 tiles at 48.5769625, 7.8202486). It is registered as
`alternate` and asked where the WMS has no image. The two can hold different
flights (seen in Freiburg), so one capture never mixes them. Up to version
0.8.2 a white tile counted as imagery: the detector found no vehicles and the
hail loss became 0. Berlin's service answers white in the same way beyond the
state border (2 of 20 sample addresses, both in Brandenburg by coordinates;
the BKG index names Brandenburg there, whose service has the image).

Bayern's WMTS answers HTTP 400 at z20; captures and the map use z19 there
(`maxZoom`), the map upscales it.

Sachsen's tiles come from its WMTS (`wmts_geosn_dop-rgb`, matrix set
`grid_3857`), not from its WMS: in December 2026 the WMS took 6–30 s per
256 px tile and the WMTS about 0.1 s. The WMTS grid has Web Mercator's
resolutions but its own origin (matrix `00` is z5), so each XYZ tile is drawn
from the up to four WMTS tiles it overlaps (`wmtsTileParts`, offsets rounded
to whole pixels, under 8 cm at z20). The map draws them on a canvas, the
capture composes them with sharp, both at the same offsets. Checked against
the WMS tile by tile: the same flight, aligned (a one-pixel shift makes the
difference larger), nearly identical at z20 and slightly lighter at z18.
The server keeps levels up to z18 pre-rendered; z19 and z20 are rendered on
request (2–12 s per tile), so the map first shows the z18 tile upscaled and
sharpens it when the deeper tiles arrive. The WMS stays for the flight-date
layer.

## Decision rule (`selectImagery`)

1. Candidates are Esri at z20 (only where Esri publishes z20 metadata, since
   Esri otherwise serves "Map data not yet available" placeholders), Esri at
   z19, and the state orthophoto.
2. Only dated sources with a resolution of 0.5 m or finer compete.
3. Among sources less than 183 days older than the newest one, the sharpest
   wins. Equal resolution goes to the newer source.
4. Without such a source, a state orthophoto that is sharp enough but has no
   known date is used (`undated-state`): a sharp image of unknown age shows
   more vehicles than a dated coarse one.
5. Else Esri is used and the selection reason is `no-dated-source` or
   `no-sharp-source`.

**When the flight index does not answer (2026-12-30).** The BKG index says
which state's orthophoto covers a point and when it was flown. A lookup without
an answer (time-out, server error, an error report instead of a record list)
is not the same as "no record". It is repeated once (at most 6 s per attempt),
written to the log, and for a minute after a failure the index is asked only
once, for 3 s. Until then the state orthophoto was dropped without a word: in a
test run six sites in a row were counted on coarse Esri scenes (35 instead of
99 vehicles at one of them). Now the state is derived from the rough
state boxes of the cadastre services (`possibleStates`), near a border several
of them, the smallest first. Their orthophotos are candidates with the note
"flight index did not answer; state derived from the location". The state's own
flight-date layer (NW, BY, SN) dates them where it answers; else the date is
unknown, and the detection says so among its limitations. A wrong neighbour's service
answers blank, and the next source is tried. In the map all possible states are
checked at once. Berlin and Bremen then serve their newest flight.

Vehicle detection applies a stricter limit: only sources of 0.25 m or finer
compete (`DETECTION_MAX_RESOLUTION_M`). The dealership detector is trained on
0.10–0.20 m state orthophotos; on 0.3–0.5 m satellite scenes cars stay small
and blurry after resampling and are under-counted. The trade-off is
deliberate: a sharper but older image wins over a newer coarse one, so the
count may describe an older stock picture (the capture date is always stored
with the result). If no source is sharp enough, Esri is still used, the
selection reason is `no-sharp-source`, and the detection result carries a
limitation that the count is likely too low. The same limitation is added
whenever the published resolution of the chosen source, or the tile zoom
after a fallback to a lower zoom, is coarser than 0.25 m.

The 183-day tolerance (`IMAGERY_TOLERANCE_DAYS`) prefers a 10–20 cm
orthophoto from spring over a 30–50 cm satellite scene from summer, but not
over one from a later year. Detection captures at the chosen candidate's
zoom, so it never mixes Esri's z19 and z20 scenes.

From z15 the map follows the choice detection makes at the map centre
(`selectImageryForView` calls `selectImageryForDetection`), including the
0.25 m limit: "Automatic" shows the source a fresh analysis counts on, not a
newer scene too coarse to count cars on. Otherwise the vehicle dots would sit
on an image they were not counted from. When that choice is Esri, the map
draws Esri at the current map zoom, which can be another scene than the z19
or z20 one detection used. Below z15 the map shows Esri's overview mosaic.
Newer, coarser Esri scenes remain available in the Wayback list. "Vehicle
count image" and "Automatic" therefore only differ for an analysis that is
older than the newest sharp image; re-analysing brings them together.

A state orthophoto covers only its own state, so below z15 the map uses
Esri's national mosaic, including when a site is selected whose vehicles were
counted on a state orthophoto: that image is shown again once zoomed in to z15
or more. The switch happens immediately on zooming, without waiting for the
next lookup. A service can start later than z15 (`minZoom`): Hessen's WMS
answers with blank white tiles up to z15, so it is drawn from z16
(`stateImageryDrawableAt`).

When the source changes, the previous layer stays underneath until the new
one has loaded (at most 8 seconds), so the map does not turn blank while a
slow WMS answers. Where a source has no tile at the map zoom (archived Esri
versions often end at z18, the map goes to z19), the map draws the upscaled
tile from up to three levels above instead of a hole.

The map, the legend ("Satellite image (map centre)") and the "Imagery version"
list always describe the same image. The list shows what is really drawn: a
pinned Wayback version, else the image a selected site's vehicles were counted
on ("Vehicle count image", only while that site is near the map centre), else
"Automatic" with the source and capture date it currently resolves to. While a
lookup for a new view is running, the legend and the list show a loading state
instead of the previous place's capture date.

The settings offer "Automatic" (default), "Esri World Imagery" (Esri only;
still picks the newer of Esri z19/z20) and "Own source", a custom WMS/XYZ
tile service. The settings list the sources the app knows (Esri, the state
orthophotos with resolution and licence, the own source) and which of them
the chosen mode uses.

## Where the chosen source has no image (2026-12-29)

**Blank tiles.** A tile that is one flat extreme colour (every channel with a
spread below 1 and a mean of at least 254, or at most 1) or fully transparent
is no image, whatever source it comes from. It is drawn grey, does not count
as a loaded tile and is never cached; a white tile cached by an earlier
version is dropped and asked for again. HTTP 404 counts the same. A refused tile (4xx;
Baden-Württemberg's WMTS answers 400 where it has none) is missing as well. "No image
here" is remembered for 10 minutes, in memory. Overexposed roofs and snow
carry noise and stay images; a stray false hit costs one tile. A tile drawn
from several WMTS tiles is blank when one of them is.

**Coverage.** The share of real imagery in a capture is the smaller of two
shares: over the tiles of the requested area, and over the tiles within 60 m
of its centre, because the lot is in the middle.

**Order.** The sources are tried in this order: the one `selectImagery`
chose, its second endpoint directly after a state source, then what
`selectImagery` picks from the rest, and so on (`rankImagery`). "Esri World
Imagery" as a setting only tries Esri's two scenes.

1. The first source with at least 95 % coverage is used. A source whose five
   tiles around the centre are all blank or failed is given up at once.
2. If none reaches 95 %, the best expected yield wins: coverage × a weight for
   the source's resolution (0.25 m or finer: 1, 0.32 m: 0.45, 0.50 m: 0.25,
   interpolated; beyond 0.50 m the last slope goes on, not below 0.1; an
   unstated resolution counts as 0.50 m). The earlier source wins a tie. A
   source that could not win even with a complete image is not asked. A source
   that shows less than half of the place never wins against one that shows
   more.
3. Only if no source reaches 50 % does the capture step down to lower zooms
   (to z18, about 0.4 m per pixel; until December 2026 to z15, where no car
   can be told), and takes the first level at which a source reaches 50 %.
4. If none reaches 50 % at any level, the result is "no image": not seen,
   never a count of 0. The few tiles there are (a service that dropped in the
   middle of a capture) are not counted on, by any reader of the image:
   detection, report picture, site check, archived images. `coverage` keeps
   the share that was found.

**The resolution weight.** Until 2026-12-30 it came from shrunk orthophotos
(next section: 0.77 at 0.50 m), which is far too kind to real satellite scenes:
sites with 60 to 82 % of a sharp image went to Esri and lost most of their
vehicles. It is now measured on 23 sites in Baden-Württemberg, each counted by
the shipped detector on the 0.20 m orthophoto and on Esri:

| Esri resolution | Sites | Vehicles on Esri / orthophoto | Share | Median site |
| --------------- | ----- | ----------------------------- | ----- | ----------- |
| 0.31–0.34 m     | 13    | 469 / 1,035                   | 45 %  | 36 %        |
| 0.46–0.50 m     | 10    | 155 / 593                     | 26 %  | 23 %        |

Limits: 23 sites in one state; the two images show different days, so part of
the difference is stock; the reference is the detector's own count on the
orthophoto, not a hand count. The weight only ranks images. No count is ever
corrected with it.

**The wider second capture.** A site at the edge of the first image is captured
once more with a 190 m radius. That result is only used when its image is not
from another, coarser source and is not empty; else the first image and its
count stay (`isWorseImage`).

**A count of 0 beside a hole.** Between 50 and 95 % coverage the count is made,
and is a lower bound: its limitations name the missing share and say that the
count is likely too low where the image is missing. Vehicles that were found
stay a count. A count of 0 is only stored when at least 95 % of the middle of the
capture (60 m around its centre) was seen; otherwise it becomes "no image",
because the missing part may be the lot. A gap further out leaves the 0
standing. The lot of a site that reaches beyond the middle can still have
unseen parts; the limitation says how many tiles are missing.

**Services that do not answer.** Only no answer, a server error (5xx) or a
rate limit (429) is a failure of the service. A tile request that runs into
its 15 s time-out is not repeated at once; single missing tiles are asked for
once more at the end, and 12 failures in a row end the capture from that
source. A source that failed at two different places (on a grid of about 1 km) is
passed over for two minutes, so a batch does not wait for it at every site.
Before a coarser image is used instead, the passed-over source gets one more
request of at most 4 seconds. If it still does not answer and the count is made
on an image coarser than 0.25 m, the dashboard and the location's detail offer a
new analysis (`isOutageCount`).
One place never condemns a service elsewhere, and a failure is only
remembered when the network works: another source answered meanwhile, or,
when the others came from the tile cache, one coarse Esri tile does (3 s, one
attempt). With the network down, only one of several states derived from the
location is asked. After a network outage every source is therefore asked again at
once. In an outage the capture ends without an
image after a handful of requests; it does not step down.

**Map: which source.** From z15 a state source is looked at in five places of
the view before it is drawn: the centre and four points 330 by 230 pixels from
it (one attempt, 5 s; "image" is remembered for 24 hours, "blank" for one hour,
an HTTP error for 5 minutes, no answer for 30 seconds). Until 2026-12-30 it was
the centre tile alone, and 25 to 60 % of the map stayed white around it. The
endpoint with an image at the most points is drawn, the first one on a tie, and
of its levels the one with the most (`drawZoom` where that is a deeper one, at
most two levels below the map's). Under 40 % the map shows Esri.

**Map: tile by tile.** The map loads state orthophotos through the main process,
from `app://bundle/state-tile/<state>/<endpoint>/<year>/<archive>/<drawZoom>/{z}/{x}/{y}`
(`state-tile-route.ts`, `state-tiles.service.ts`). The address names a service
the app knows and never a URL, and anything else is refused. A tile without an
image is answered with 404, so the Esri layer below stays visible instead of a
white block. Along a state's border a tile can be partly white: white that
reaches in from the edge over at least a tenth of the tile becomes transparent.
Only the map does this; a count takes the tile as it is.

- Tiles go through the loader and the cache of the captures: an analysed site
  is drawn from the tiles it was counted on, and the other way round.
- Where the second endpoint has no tile at the map's level, it is put together
  from its z20 tiles, 4 at z19 and 16 at z18. All of them are needed. With
  `drawZoom` they go first, because one endpoint can hold different flights at
  different levels and the count used that one. At z17 and below this would be
  64 tiles or more: only the level asked for is tried.
- At most six requests run at once, those of the newest view first. Electron
  does not report images the page dropped, so beyond 250 open tiles the oldest
  are given up. After four failures in a row a service is left alone for 15
  seconds.
- Sachsen is not served this way. Its deep levels are rendered on request, and
  the map draws a preview for them on a canvas, which one finished picture per
  tile could not do. White tiles there still show as white.

Checked over the network on 2026-12-30 through the same code, a view of 1024 by
768 pixels around the site, nothing cached. "Check" is the choice of the source; the tiles it
looked at are not asked for again:

| Site, zoom | Drawn from         | Share | Check | First tile | Whole view | Requests |
| ---------- | ------------------ | ----- | ----- | ---------- | ---------- | -------- |
| 181, z17   | BW WMTS            | 100 % | 1.1 s | at once    | 0.7 s      | 15       |
| 181, z19   | BW WMTS, z20 tiles | 100 % | 0.9 s | 0.3 s      | 2.8 s      | 75       |
| 175, z18   | BW WMTS            | 100 % | 0.8 s | at once    | 0.6 s      | 15       |
| 180, z18   | BW WMTS, z20 tiles | 100 % | 1.0 s | 0.7 s      | 13 s       | 315      |
| 223, z18   | BW WMTS, z20 tiles | 100 % | 1.6 s | 0.9 s      | 17 s       | 315      |
| 214, z18   | BW WMTS, z20 tiles | 89 %  | 1.3 s | 0.7 s      | 10 s       | 292      |
| NRW, z18   | NRW WMS            | 100 % | 1.0 s | at once    | 0.5 s      | 15       |

From the cache each view took under 0.02 s. At 180 and 223 the WMTS had not a
single tile at z18, so 16 z20 tiles are needed for each; the view fills tile by
tile over Esri's image. Tiles an analysis already loaded are not asked for
again.

**Archived images** (Wayback, state archives) are never replaced by another
source. One without a single real tile is stored as failed in the image
series, not as a count of 0, and so is one that shows less than half of the
place. With more than that but not all of it, its count is shown only and
stays out of the figures, as before. Images counted before this change keep their
counts.

Checked over the network on 2026-12-30, context capture of 125 m, nothing
cached:

| Place                          | Image used                 | Coverage | Tried first                         |
| ------------------------------ | -------------------------- | -------- | ----------------------------------- |
| 48.5769625, 7.8202486 (BW)     | Esri z19, 0.31 m           | 100 %    | WMS blank, WMTS incomplete          |
| 48.4974718, 9.1524614 (BW)     | Esri z19                   | 100 %    | WMS blank, WMTS blank at the centre |
| 48.7758, 9.1829 (Stuttgart)    | Baden-Württemberg WMTS z20 | 100 %    | WMS blank                           |
| 52.5141306, 13.6498635 (BE/BB) | Brandenburg z20            | 100 %    | nothing                             |
| 50.694309, 7.1423648 (NW)      | Nordrhein-Westfalen z20    | 100 %    | nothing                             |

## Resolution and the vehicle count (2026-11-25)

Underwriters asked what "Automatic" buys over "Esri World Imagery". Two
measurements answer it; the settings ⓘ and the website page
`docs/imagery/` quote them.

**What Esri serves in Germany.** Esri's metadata layers were queried at the
200 public dealership coordinates in `training/data/sites.csv` at z20 and
z19 (the two zooms detection considers). 100 sites have a z20 source:
state orthophotos inside Esri at 0.10–0.20 m (one 0.25 m), mostly captured
2020–2021 (64 of 100), 15 in 2026. The other 100 have only z19 sources at
0.30–0.50 m, 51 of them at 0.50 m, mostly captured 2024–2025: satellite
scenes (Vantor 91, Airbus 1) and coarse state imagery (Bayern 5, RP 3). The satellite-only sites are in
BW (18), BY (19), RP (14), SH (15), MV (9), SN (12), SL (6), HB (3), HE (3)
and NI (1). With "Esri World Imagery" about half of the sites are counted
on 0.30–0.50 m imagery; "Automatic" uses the state orthophoto there.

**What coarser imagery costs.** The 360 validation tiles (20 sites,
0.10 m/px, 2,813 vehicles after joining seam vehicles) were shrunk to the
target resolution (lanczos3) and brought back to 0.10 m/px with the app's
upsampling kernel (cubic), then counted by `npm run benchmark:detection`
(`detection-sweep.run.test.ts`, mosaic pipeline) with `dealer_vehicles`
2026-11-19-round-02 at its default confidence 0.30. Labels unchanged.

| Resolution | Vehicles counted vs. 0.10 m | Bias vs. labels | Count MAE (90 % interval) | Sites within 10 % |
| ---------- | --------------------------- | --------------- | ------------------------- | ----------------- |
| 0.10 m     | —                           | +3.4 %          | 7.7 (5.5–9.9)             | 90 %              |
| 0.20 m     | +0.4 %                      | +3.8 %          | 8.4 (6.7–10.2)            | 95 %              |
| 0.25 m     | −2.1 %                      | +1.2 %          | 7.3 (5.3–9.4)             | 85 %              |
| 0.30 m     | −3.4 %                      | −0.1 %          | 9.1 (6.7–11.8)            | 75 %              |
| 0.40 m     | −10.5 %                     | −7.5 %          | 13.7 (9.1–19.2)           | 60 %              |
| 0.50 m     | −22.9 %                     | −20.3 %         | 29.6 (20.4–39.6)          | 45 %              |

The tile pipeline (each 640 px tile on its own) shows the same trend from a
lower start (bias −2.0 % at 0.10 m, −7.0 % at 0.30 m, −16.5 % at 0.40 m, −31.6 % at 0.50 m).

**Limitations.** Degrading a 0.10 m orthophoto is not a satellite scene:
real scenes are also off-nadir, compressed differently and captured on
another day, so they likely cost more than the table shows. 20 sites, 9 of
them seen in training. The mosaic pipeline over-counts slightly at 0.10 m
because it skips the boundary clip and roof mask; the relative column is
the one to quote. The Esri sample queries one point per site.

## Own source (custom WMS/XYZ)

A tile service the app does not know is connected in the settings with an
HTTPS template: XYZ with `{z}/{x}/{y}`, or a WMS GetMap URL with
`{bbox-epsg-3857}`; `{time}` is optional and stays empty for the current
image. The template is validated when it is saved (`shared/tile-template.ts`)
and is the only custom URL the main process fetches.

- **Used where it has an image, automatic elsewhere.** Before the own
  source is used at a place, one tile of it is fetched there
  (`customImageryCoverage`): for vehicle detection the zoom-18 tile that
  contains the site, for the map the tile at the map centre at the map zoom
  (at most 18), so an overview asks for the area in view. If the tile is an
  image, the own source is used (`fixed-provider`), and it alone. If not,
  the automatic choice above is made instead (Esri or state orthophoto,
  same rule and limits), and the selection records it: `fallbackFrom` names
  the own source and why it has no image (`blank`: one flat colour, which
  is what services answer outside their coverage; `unreachable`;
  `http-error`; `not-an-image`), the own source stays in `candidates` with
  that note, and the one-line summary in `evidence.limitations` ends with
  it. The legend and the site detail say the same. The own source still
  does not compete in "Automatic".
- **What the check cannot see.** One tile stands for the place. A site at
  the edge of the coverage can pass the check and still have missing tiles
  in its capture (reported as missing tiles, as for any source). If the
  capture shows less than half of the place down to z18, or one flat colour
  around the centre, the automatic choice is made after all, and the record
  names the own source; a tile of
  one flat colour that is a real image (open water, a uniform roof at a
  high zoom) reads as "no image". A source that is down when a site is
  analysed leaves that count on the automatic choice, with the reason
  recorded; re-analysing later uses the own source again. "Image" and
  "flat colour" answers are cached for 24 hours per tile, errors for
  5 minutes.
- **Stated, not measured.** A tile service publishes neither a capture date
  nor a resolution. Name, attribution and resolution (m per pixel) are what
  the user enters (`Settings.customImagery`); they go into the selection
  stored with every detection. The capture date stays unknown.
- **Resolution and the count.** A stated resolution coarser than 0.25 m adds
  the same "count is likely too low" limitation as for any coarse source.
  Without a stated resolution every count carries the limitation that the
  resolution is not stated.
- **Attribution.** The map shows the stated attribution, else the stated
  name, never Esri's line. Entering the line the source's licence asks for
  is the user's responsibility.
- **Test connection.** Fetches one tile of the saved template at zoom 18, at
  the first location of the open portfolio (Berlin without one), and shows
  it. It reports an HTTP error, an answer that is not an image (WMS errors
  arrive as XML with HTTP 200), and a tile of one flat colour, which is what
  services answer outside their coverage.
- **Access keys.** A key inside the template is stored with the other
  settings, unencrypted, unlike the hail and AI keys in the OS keychain.
  Credentials in the URL's user part are rejected.

## Provenance

Every detection stores the full selection (`DetectionResult.imagery`): the
chosen source, capture date and date source, resolution, zoom, attribution,
selection reason and every alternative considered. `unavailable` lists the
sources tried before the one used, with the reason (blank, not reachable, HTTP
error, not an image, incomplete), and `coverage` the share of real imagery.
Counts stored by versions up to 0.8.2 have no `coverage`: a zero among them can
be a count on a white image. A one-line summary is added to
`evidence.limitations`, so reports and memos carry the capture date and what
was tried first. An image from a second endpoint carries the limitation that
its date comes from the flight index and can differ from the image shown.
In the summary line a state service without an image has "blank tiles": the
place can lie well inside its area.
Analyses from before this change have no record. The detail dialog says so
and recommends re-analysing.

## Limitations

- The BKG date is the flight date of the version delivered to the BKG. A
  state service can serve a newer or an older flight: in November 2026 the
  BKG index listed 2023-03-01 in Köln where NRW's own layer gives
  2025-05-11, and 2022-08-14 in München against Bayern's 2024-08-24. NW, BY
  and SN are therefore dated from their own flight-date layers (text/plain
  GetFeatureInfo; Sachsen lists several days, the latest is used); the
  other states from BKG. Bayern's date comes from the WMS `dop20` info
  layer while the image comes from the WMTS `by_dop`; that both serve the
  same flight is assumed, not checked.
- Services published per flight year (Berlin `truedop_2024` and
  `dop_2025_fruehjahr`, Bremen `dop10_2021/2023/2025_HB` with Bremerhaven's
  `_BHV`) serve the year the BKG lists at the point and are dated with it.
  Without a matching year the newest is used undated, behind every dated
  source that is sharp enough.
- Near state borders, a capture can extend past the coverage of the chosen
  state service. The selection is made for the centre of the capture. What
  lies beyond is missing, and the coverage says how much; a tile that is only
  partly white counts as an image.
- The fallback replaces a sharp image by a coarser one where the state
  service has gaps. On Esri's 0.3–0.5 m scenes the count is likely too low
  and says so.
- A service can drop or restore areas at any time; the figures for
  Baden-Württemberg describe 2026-12-29.
- Mecklenburg-Vorpommern stamps a copyright mark into its tiles.
- Even the newest open source is usually 1–3 years old for orthophotos and
  months old for satellite scenes. This is a screening estimate, not a
  current stock count. Weeks-old imagery needs commercial tasking.
- State services are third-party endpoints. Their URLs, layers and licences
  were verified in October 2026 and can change.

## Imagery history (Esri World Imagery Wayback)

Esri archives every published version of World Imagery (about 200 since
February 2014, keyless). The app lists the versions in which the image at a
location actually changed, so an older and sometimes sharper image can be
viewed on the map. These versions do **not** change the automatic selection
or the risk model: `selectImagery` never sees Wayback candidates.

Implementation: `desktop-app/src/shared/imagery-wayback.ts` (URLs, parsing),
`desktop-app/src/main/services/imagery/wayback.service.ts` (lookup), IPC
`imagery:timeline`. Tests: `imagery-wayback.test.ts`,
`wayback.service.test.ts`.

- **Versions**: `waybackconfig.json` (release number, publication date,
  metadata service per version), cached for 24 hours.
- **Local changes**: the tilemap service
  (`World_Imagery/MapServer/tilemap/{release}/{z}/{y}/{x}`) names the release
  that holds the tile a version shows. The lookup starts at the newest
  version and continues just below each holder, so there is one request per
  change rather than one per version. It stops after 8 changes and flags
  the timeline as truncated. Where the newest version has no imagery at the
  requested zoom (z20 is missing in large parts of Germany), it drops one
  zoom level once.
- **Capture date**: the holder's own metadata service, queried like the
  live one (`SRC_DATE`, `SRC_RES`, `NICE_NAME`). Wayback metadata services
  number their layers 0–13 (1.9 cm to 150 m) instead of the live service's
  5–18, so the layer is `clamp(23 − zoom, 0, 13)`. Versions that show the same
  scene (same date, collection and resolution) are listed once.
- **Slow metadata**: Esri's metadata service at times takes half a minute
  per version. The image history in the location detail therefore asks for
  a quick timeline first (`quick` on `imagery:timeline`): the versions are
  returned 1.5 s after the tilemap walk with whatever metadata has arrived,
  the rest are named in `pendingIds` and shown as placeholders. The full
  lookup that follows waits for the same requests; none is sent twice.
  Analyses (vehicle counts over time, site check) always use the full
  lookup.
- **Display**: a pinned version replaces the satellite basemap until the
  user returns to "Automatic" or selects another site (a version picked for
  one place shows an unrelated, often much older image at the next). It is
  not persisted across restarts. The legend and the layer panel describe
  the pinned version's own image at the map centre and zoom
  (`waybackVersionImage`, IPC `imagery:waybackImage`: the tilemap's holder
  release, then its metadata), so a version beyond the listed changes (one
  picked in the image history) is still described with its capture date.
- **List**: the layer panel lists the versions at the map centre newest
  capture first. Esri's order is by publication, and a later version can
  re-publish an older orthophoto (Dresden: a 2017 state aerial published
  after a 2019 satellite scene). An undated version sorts by its
  publication date. After a move to another place (about a kilometre or a
  zoom level), the previous list is shown greyed out and cannot be picked
  from until the new one arrives. Where the counted and the automatic image
  are the same, there is one entry for both.
- **Site history**: the image history in the location detail merges the
  history at z20 and z19 (`waybackSiteHistory`). Where Esri serves a state
  orthophoto at z20, its satellite scenes end at z19 (Dresden, November
  2026: the 2020 city aerial at z20; the 2023–2026 scenes only at z19), so
  z20 alone missed the newest images the map offers. The same image found
  at both zooms is listed once, at the finer zoom.
- **Vehicle dots**: dots belong to the image they were counted on. While
  the map shows another image (a pinned version, or a newer automatic one
  than the selected site's counted image), they are drawn at 30 % opacity
  and the layer panel says from which image they are.
- **Security**: tile, tilemap and metadata URLs are built from constants
  and validated integers. Metadata URLs from the configuration are only
  used on `https://metadata.maptiles.arcgis.com/arcgis/rest/services/<name>/MapServer`.

Limitations: Wayback holds Esri's mosaic only. State orthophotos are not
included unless Esri itself used them. Early versions (2014) have no
metadata service, so their dates are unknown. Most German locations show
a handful of distinct images, at intervals of one to several years.
Licence and attribution are the same as for Esri World Imagery.

## Vehicle stock across image dates

One image is a snapshot of a stock that turns over within weeks. Since
December 2026 a site's detail page counts **every** archived image of the
lot ("Scan all images") and keeps what the detector found per image: the
image series. Methodology, comparability classes and figures:
[stock-over-time.md](stock-over-time.md). Until then the dialog counted up
to eight images (four until 25 November 2026) and the dashboard could start
a batch for 20 sites; both are gone, a scan is started per site.

Implementation: `desktop-app/src/main/services/imagery/stock-series/`,
`desktop-app/src/shared/stock-series.ts`, IPC `stockSeries:*`, tables
`stock_series` and `stock_scenes` (migration 7). The capture helpers are
still in `vehicle-timeline.service.ts` (`completeCapture`,
`timelineRadiusM`). Tests: `scan.service.test.ts`, `derive.test.ts`,
`stock-series.test.ts`, `vehicle-timeline.service.test.ts`, and for the
sweep `yolo.test.ts` ("sweeps every threshold in one pass") and
`detection.service.test.ts` ("OnnxYoloDetector.detectSweep"), which compare
it with a detector run per threshold.

- **Images**: the full site history (z20 and z19 merged, up to 200
  versions, `WAYBACK_FULL_LIMIT`) and, in NRW and Bayern, the flights of
  the state's orthophoto archive since 2000 (stock-over-time.md, "State
  archives"; not in the stock range), one image per captured scene: Esri
  versions and zooms that show the same capture (capture date and provider
  family) are counted once, on the sharpest copy. Each image is taken from
  its own Wayback version and counted like the analysis counts on the
  current image: the same context capture around the geocoded point
  (125 m radius, more when an outline reaches beyond it), the same model,
  and the outline as a filter afterwards. Without a model the app refuses,
  because the area heuristic would repeat one estimate.
- **Historical outlines**: an image is counted inside the outline that
  applied when it was taken (`boundaryPeriods`, earlier outlines with an
  end date); without them, today's outline.
- **Same conditions per run**: the building footprints for the roof mask
  (OSM and ALKIS) are fetched once per scan and mask every image alike.
  They are asked with the analysis's deadlines (OSM only where cached
  unless an own Overpass server is set, the official footprints for 5 s).
  Measured on 25 November 2026 for the former eight-image count: a site
  with six images took 12 s with its tiles cached, a large lot with eight
  images 184 s with none cached, of which about 18 s per image were the
  400 tiles of the capture. An image whose tiles partly failed, or whose
  capture fell back to a coarser zoom, is captured once more (the loaded
  tiles come from the cache). Each image records whether the roof mask
  applied, the share of tiles that loaded and the capture zoom; these set
  its comparability class.
- **Every threshold from one run**: the detector runs once per image and
  yields the vehicles at each base confidence threshold from 0.10 to 0.80
  in steps of 0.01, plus the analysis's own threshold where it lies off
  that grid (`sweepThresholds`). The windows are decoded at the lowest
  threshold and every candidate keeps the set of thresholds it survives
  at, through the NMS of its window and the NMS across windows (`nmsSweep`
  in `detection/yolo.ts`). At each threshold the result equals a separate
  detector run at that threshold. Filtering one low-threshold result by
  score would not: with per-class offsets a large-vehicle candidate can
  suppress a lower-scoring car candidate and then fail its own stricter
  threshold, which loses the car. The series stores these vehicles with
  their roof; the outline filter and the roof mask are applied when the
  series is read, per threshold, because the roof mask keeps a roof whose
  detections are packed like a parking deck, and how many there are
  depends on the threshold.
- **Chart**: the image history draws one bar per year
  (`StockSeriesChart.tsx`, `stockByYear`): up to the year's highest
  comparable count, labelled with the number; the year of the highest
  count full, the others lighter, a year with only coarse or shown-only
  images pale, a year without an image empty; the typical stock as a
  dashed line. A bar selects its image, which can be opened on the map.
  The uncertainty band and the classes stay in the image list ("All
  images"). The threshold slider recounts table, chart and
  figures from the stored vehicles, without the detector. It is the
  session's stock view threshold (`stockViewThreshold` in the map store,
  not persisted), shared with the map's threshold preview and the
  dashboard's stock trend.
- **Series on the map**: with a site selected, the layer panel lists each
  archived version with its stored count, steps older and newer through
  the site's images, draws the stored vehicles of a counted image without
  the detector, counts a missing image in a few seconds, and blinks
  between two images (stock-over-time.md, "On the map").
- **Threshold preview on the map**: under the image version in the layer
  panel, "Check threshold" counts the image the map shows
  (a pinned archived version, the counted image or the automatic choice) at
  every threshold in one detector run (`sweepVehiclesOnImage` in
  `analyze.service.ts`, IPC `detect:vehiclesSweep`). Capture, roof mask and
  boundary are those of "Recount vehicles", so at the standard
  threshold the preview counts what that recount would store
  (`threshold-preview.test.ts`). Every box comes with the set of thresholds
  it is counted at; the slider then shows and hides the selected site's
  vehicles without another run, in place of its stored ones. The preview is
  not stored and is dropped when the image or the boundary changes. A
  counted state orthophoto other than the automatic choice cannot be asked
  for by version, so it gets no preview.
- **Portfolio stock over time** (dashboard tile "Stock over time",
  `portfolioStockTrend`): sites are imaged in different years, so a sum of
  counts per year would mostly show which sites were imaged that year.
  Each site's median or mean count in a period is divided by the site's
  own median over all its images, and the period takes the median or mean
  of these indices over the sites imaged in it (100 % = as usual at those
  sites). The tile reads the stock range of each scanned site (below) and
  does not start scans.
- **Stock range for the risk model**: when a scan ends,
  `DetectionResult.timeline` is rebuilt from the series by the rules it was
  always made with (`stockRangeTimeline`): the eight newest dated Esri
  images of 0.25 m or finer (state archive flights are left out) (`VEHICLE_TIMELINE_MAX_DATES`), today's outline, roof
  mask on what is inside, the analysis's own threshold. It holds every
  count with its capture date, resolution and Wayback version, plus median,
  minimum and maximum. A one-line summary goes into
  `evidence.limitations`, so reports and memos carry it. Exposure and the
  point EAL use the current count; the hail EAL detail carries the EAL at
  the lowest, median and highest of these counts (docs/risk-model.md,
  "Stock range").

Limitations: the images are typically one to several years apart and are
often taken in different seasons. A difference between images shows stock
variability, but also differences in boundary fit, shadows, image quality
and site changes (new buildings, re-paved lots). Like the analysis itself,
the count only sees the context capture: parts of a very large lot beyond
it are missing from every count. Counts on 0.2 m orthophotos that Esri took
over from the states are comparable to the main count; satellite scenes are
coarse or shown only and stay out of the figures. This is a screening
estimate, not a stock audit.

## Counting on the image the map shows

When the map shows another image of the selected site than the one its
vehicles were counted on (a pinned Wayback version, or a newer automatic
choice), the layer panel offers "Recount vehicles" under the
image version. The count replaces the stored one and the risk is
recalculated; a manual count and the counts across image dates are kept.
The site's imagery note then names the image with the reason "manually
chosen Wayback version", and a later recount after a boundary edit stays on
that image.

Implementation: `recountVehicles` in `analyze.service.ts` with the optional
`wayback` of `detect:vehicles` (release, publication date and the zoom it is
seen at, never a URL); `waybackContextCapture` in
`vehicle-timeline.service.ts`; the button in `LayerPanel.tsx`.

- **Zoom**: one Wayback version can show different images per zoom. In
  Dresden (November 2026) the 2026 version shows a 2026 satellite scene up to
  z19 and still the 2020 city aerial at z20, and Esri files the same scene
  under different releases per zoom. The image seen is therefore matched by
  capture date and resolution, and the count is made at the finest zoom (up
  to z20) that shows that image. A version older than the listed history is
  counted at the zoom it is seen at, without a capture date.
- **Confirmation and undo**: an image more than half a year older than the
  counted one, coarser than 0.25 m or undated is confirmed first, with the
  reasons. The notice after the count gives the counts, the hail EAL before
  and after, how many detections the roof mask removed (it uses today's
  buildings, which on an older image can drop real vehicles; in Frankfurt
  38 of 38 detections on a 2016 image) and an "Undo" that restores the
  previous detection and risk unless the boundary changed since. A count
  of 0 shows "0 vehicles" in the lists, not "no vehicle count". The count
  and its undo each go into the site's change history (old → new count,
  date of the image counted on, short name), so a switch of image that
  moves the exposure stays traceable in the history sheet and dialog.
- **Resolution**: unlike the counts across image dates, a chosen image is
  counted even when it is coarser than 0.25 m. The count then carries the
  detector's limitation ("likely too low"), and the notice says so: on the
  0.31 m scene in Dresden the model found 392 vehicles against 891 on the
  0.2 m orthophoto.

## Licences and attribution

Each registry entry carries the attribution required by the provider, with the
retrieval year inserted at runtime. The attribution is shown in the map and
in the legend. Every state service is under dl-de/by-2-0, dl-de/zero-2-0 or
CC BY 4.0, as stated in the provider's metadata (see `STATE_DOP_SERVICES`).

The historical archives used for the image series (`STATE_DOP_ARCHIVES` in
`shared/state-dop-archive.ts`) are NRW's `wms_nw_hist_dop` (flights from
1970 under dl-de/zero-2-0; 1951–1969 under dl-de/by-2-0, not used: only
flights from 2000 are scanned) and Bayern's `histdop` (CC BY 4.0, free of
charge). Their attribution goes with each flight
(stock-over-time.md, "State archives").
