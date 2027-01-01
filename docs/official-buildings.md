# Official buildings and house coordinates (ALKIS)

Two analysis steps use the official cadastre (ALKIS) of the German states
where it is openly published, in addition to OpenStreetMap:

1. **Roof mask.** Vehicle detections whose centre lies on a building roof
   are removed (solar panels, roof vents and fixtures read as cars). The
   footprints came from OSM only; now the cadastre's footprints are added.
2. **Anchor.** An address-only record is geocoded with Nominatim. Where the
   state publishes house coordinates, an exact match of street, house number
   and postcode near Nominatim's point replaces it.

Both only refine existing steps. Neither changes the risk formula, and both
fall back silently to the previous behaviour when a service is missing,
slow or fails.

Implementation: `desktop-app/src/main/services/geodata/alkis-buildings.service.ts`,
`desktop-app/src/main/services/geodata/bkg-buildings.service.ts` (nationwide building
tiles, read with `mvt.ts`),
`desktop-app/src/main/services/imagery/detection/roof-mask.ts`,
`desktop-app/src/main/services/imagery/detection/roof-outlines.ts` and
`desktop-app/src/main/services/boundary/footprint-geometry.ts` (one outline per
building from several tiles and sources),
`desktop-app/src/main/services/search/house-coordinates.service.ts`,
`geocodeDealership` in `analyze.service.ts`. Tests:
`alkis-buildings.service.test.ts`, `bkg-buildings.service.test.ts`,
`mvt.test.ts`, `roof-mask.test.ts`, `roof-mask.service.test.ts`,
`roof-outlines.test.ts`, `footprint-geometry.test.ts`,
`house-coordinates.service.test.ts`, `analyze.service.test.ts`.

## Roof mask with official footprints

**Method.** At the start of an analysis the app asks two official sources
in parallel to imagery and detection: the nationwide building tiles (next
section) and the state's building WFS, each for the footprints within 190 m
(the half side of the wide detection image; the tiles with 10 m more). The
roof mask takes the official footprints, and OSM's only where there are none
(since boundary cascade v20; before, the union, which made a count depend on
whether OSM was cached). Rules unchanged from the OSM mask: a
detection is removed only when it lies at least 2 m inside a footprint, and
car parks are never masked.

**Car parks.** The cadastre names them by function code (Gebäudefunktion):
2460 Gebäude zum Parken, 2461 Parkhaus, 2462 Parkdeck and 2465 Tiefgarage
are left out of the mask, as are structures recorded below ground (Lage zur
Erdoberfläche 1200). Garages (2463) and vehicle halls (2464) keep their cars
inside, so their roofs are masked. INSPIRE building services carry no
function; there only the building tiles and the deck rule tell a car park.

**Provenance.** The detection's method names the sources, for example
`roof mask (BKG buildings + ALKIS buildings NRW)`, and its
limitations count the removed detections.

**Waiting.** The analysis never waits for OSM (`OSM_WAIT_MS` 0) and uses the
same deadline for the cadastre. Because the request starts with the
analysis, it is usually in by the time the mask runs after detection; a
slower answer still fills the cache (30 days) for the next analysis.

| State | Service                                                                             | Feature type                    | Function |
| ----- | ----------------------------------------------------------------------------------- | ------------------------------- | -------- |
| NW    | `wfs.nrw.de/geobasis/wfs_nw_alkis_vereinfacht`                                      | `ave:GebaeudeBauwerk`           | yes      |
| TH    | `geoproxy.geoportal-th.de/…/adv_alkis_wfs` (UTM 32N box)                            | `ave:GebaeudeBauwerk`           | yes      |
| RP    | `geo5.service24.rlp.de/wfs/alkis_rp.fcgi`                                           | `ave:GebaeudeBauwerk`           | yes      |
| NI    | LGLN `alkis_wfs_sf`                                                                 | `adv:AX_Gebaeude`               | yes      |
| HB    | LGLN `alkishb_wfs_sf`                                                               | `adv:AX_Gebaeude`               | yes      |
| HE    | `gds.hessen.de/wfs2/aaa-suite/cgi-bin/alkis/nas/wfs`                                | `adv:AX_Gebaeude`               | yes      |
| BE    | `gdi.berlin.de/services/wfs/alkis_gebaeude`                                         | `alkis_gebaeude:gebaeude`       | partly   |
| SN    | `geodienste.sachsen.de/aaa/public_alkis/vereinf/wfs`                                | `ave:GebaeudeBauwerk`           | yes      |
| MV    | INSPIRE `inspire_bu_core2d_alkis_download`                                          | `bu-core2d:Building`            | no       |
| SH    | INSPIRE `SH_INSPIREDOWNLOAD_AIII_BU`                                                | `bu-core2d:Building`            | no       |
| ST    | `ST_LVermGeo_ALKIS_WFS_OpenData/guest`                                              | `ave:GebaeudeBauwerk`           | yes      |
| BB    | `isk.geobasis-bb.de/ows/alkis_vereinf_wfs`                                          | `ave:GebaeudeBauwerk`           | yes      |
| SL    | INSPIRE `inspirewfs_2D_Gebaeude_ALKIS`                                              | `bu-core2d:Building`            | no       |
| BW    | INSPIRE `WFS_INSP_BW_Gebaeude_ALKIS`                                                | `bu-core2d:Building`            | no       |
| BY    | LoD2 CityGML tiles `download1/2.bayernwolke.de/a/lod2/citygml/{e}_{n}.gml` (no WFS) | `bldg:Building` ground surfaces | yes      |

Verified live on 11 November 2026 with a 190 m request over a city centre
(between 44 and 401 footprints per state, car parks recognised in NW, NI,
HB and HE). Sachsen, Sachsen-Anhalt and Brandenburg moved to their
simplified ALKIS services on 19 November 2026 (with the building function
and inner courtyards); Saarland's INSPIRE building service was added the same
day. Hamburg was added on 23 December 2026 from its simplified ALKIS WFS
(`WFS_HH_ALKIS_vereinfacht`, `ave:GebaeudeBauwerk`); its INSPIRE building
WFS answers every BBOX request with a mixed-SRID server error.

**Bayern (since November 2026).** Bayern publishes no open building or
parcel WFS. Its open data contains the LoD2 building model (CC BY 4.0,
"Bayerische Vermessungsverwaltung – www.geodaten.bayern.de") as CityGML
tiles of 2 × 2 km in UTM 32, named by the south-west corner in kilometres.
`bavaria-lod2.service.ts` picks the tiles the 190 m box touches, streams
them, keeps only the ground surfaces and the building function (car parks
2460–2462 and 2465 as above) and caches them per tile for 180 days, so other
sites in the same tile need no download. A tile is 1–160 MB (Munich centre
around 60 MB, rural tiles mostly under 15 MB). Because the analysis waits at
most `OFFICIAL_BUILDINGS_WAIT_MS` after detection, a large tile may arrive
too late for the first analysis of a site and helps from the next one.
Since boundary cascade v19 it is asked only when a nationwide building tile is
missing: both show the outlines of the same cadastre, and the count no longer
depends on whether the download was in (3 of 41 analyses in December 2026). The
request names only the tile, not the site's coordinates. Points in
neighbouring states inside Bayern's rough outline are answered by their own
state's service first. Schleswig-Holstein answered in 14–20 s and Brandenburg
in about 6 s, so there the footprints usually help only from the second
analysis of a site.

## Nationwide building tiles

Since 23 November 2026 the roof mask also reads the building layer
(`Gebaeudeflaeche`) of the vector tiles of basemap.de Web Vektor, published
by the BKG from the states' cadastre.

**Why.** A test of the roof mask on that day showed how often it ran without
footprints. All four public Overpass mirrors answered 502 or timed out, for
the heavy evidence query and for a buildings-only query alike, and the
analysis never waits for OSM anyway. Of two stored sites one had been counted
with the state footprints only and one with no mask at all, because
Baden-Württemberg's service took 3.9 s. The tiles close that gap:

|                               | State WFS / LoD2                                                         | Building tiles                                                        |
| ----------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Answer time                   | 0.3 s (Sachsen) to 20 s (Schleswig-Holstein); Bayern a 1–160 MB download | 0.04–0.4 s per tile, measured in all 16 states                        |
| Coverage                      | every state (Bayern LoD2); ±190 m per request                            | every state; any area, by tile                                        |
| Building function             | missing in the INSPIRE states (MV, SH, SL, BW)                           | everywhere (`klasse`)                                                 |
| Canopies and other structures | in the simplified ALKIS states                                           | not included                                                          |
| Currency                      | the state's own                                                          | archive rebuilt monthly, buildings updated by the states twice a year |

**Method.** `fetchBkgBuildings` loads the z15 tiles (about 800 m) that touch
the box, at most nine, and caches each for 30 days, so neighbouring sites
share them. `mvt.ts` reads the polygons; it is written for this purpose and
checks every length against the buffer, since a tile is remote content. A
missing tile (404, abroad or at sea) is an empty answer kept for a day; a
failed request or a damaged tile is never cached.

**Buildings at a tile edge.** Every tile also shows a rim of about 6 m of
its neighbours (the buffer), so a building near an edge appears in two
tiles. Two rules make one footprint of it (changed on 25 November 2026):

- A polygon that lies in a tile's buffer only is left out. It is the rim of
  a building of the neighbouring tile, which has that building whole.
- Pieces of the same function from different tiles are united
  (`joinTileBuildings`) when they share at least 1 m² and, where both tiles
  look, at least half of what either shows. Courtyards are kept.

Before, a rim in the buffer stayed as a footprint of its own on top of the
building, and two pieces were joined when a corner of one lay in or on the
other, which also joined neighbours that only share a wall. Measured on the
tiles of twelve stored sites (15,956 footprints): 439 polygons lay in a
buffer only; of 243 pairs of pieces whose boxes overlap, 65 shared under
1 m² (0.95 at most), 175 were halves of one building (7.4 m² at least) and
3 were neighbours sharing 1.1–3.3 m², 3–6 % of what both tiles show. A
building with a courtyard that crossed an edge used to stay as two
overlapping halves.

**Car parks.** `klasse` Gebäude zum Parken, Parkhaus, Parkdeck and Tiefgarage
and anything with `lage` "Unter der Erdoberfläche" are not masked, the same
functions as above. "Nach Quellenlage nicht zu spezifizieren" counts as
function unknown and is masked unless the deck rule keeps it. Because the tiles carry the function in every state, a car park in
an INSPIRE state is now recognised without OSM.

**Merging with the state service.** `mergeOfficialBuildings` keeps every
tile footprint and adds a state footprint when it shows roof the tiles do
not (`addsRoof` in `roof-outlines.ts`): a building of its own, or a part
beyond the tiles' footprints of at least 10 m² and 2 m width (an extension,
a canopy, a building in a courtyard). A second outline of a building the
tiles have adds nothing, and neither does a state outline lying at least
half on a car park the tiles name. So the mask keeps the canopies of the
simplified ALKIS services and buildings newer than the tile archive. A
capped state answer is reported only while the tiles are incomplete.

Until 25 November 2026 the two were compared by the buildings' centres (the
centre of either inside the other). The centre of an L- or U-shaped
building lies outside it, so its state footprint was added on top of the
tiles' one; a building standing in another one's courtyard was taken for
the same and dropped, and so was a state footprint with an extension the
tiles lack. At the twelve stored sites (eleven with a state answer) the
comparison by area drops 11 state footprints that only repeated a tile
footprint (up to 3,145 m²) and adds 3 that the centre test had dropped: a
1,891 m² hall in Petershagen of which the tiles show 86 %, and buildings of
202 m² and 222 m² in Altenkirchen and Zwickau. No stored detection lies on
a roof the mask has now.

**Effect on counts.** More roofs are masked than before wherever the state
service was late or absent, so a new count of such a site can be lower. The
stored counts do not change by themselves; the map overlay says how many
stored detections lie on a roof it draws.

**Licence.** CC BY 4.0 (terms of 1 July 2025), source note
"© GeoBasis-DE / BKG (year) CC BY 4.0", shown on the map with the footprints.
OSM vector tiles were considered as a second way to OSM buildings and
rejected: OpenFreeMap's terms forbid automated collection, and the
OpenStreetMap Foundation's tile policy does not cover reading features out
of its tiles.

## Map overlay

The layer panel's overlay **Buildings (roof mask)** draws the footprints the
roof mask uses around the selected location, so an underwriter can see why
detections on a roof were removed. It is a display aid: it changes no count
and no risk figure.

**What it shows.** Each footprint has one of three roles, decided by the same
rules as the mask (`roofOverlay` in `detection/roof-mask.ts`):

- _Roof_ (filled): detections at least 2 m inside are removed.
- _Car park_ (dashed): a car park by cadastral function or OSM tag, never
  masked.
- _Deck_ (dashed): a roof the mask would cover, kept because the stored
  detections on it meet the deck rule (at least 15, at most 60 m² each).
  The stored detections are the masked ones, so a masked roof holds none
  and a kept deck holds all of its own.

Beside them, where the state publishes height models, _canopies_ (dashed,
lightly filled): roof beyond a footprint found in height data, drawn only;
the mask does not use them ("Canopies from height data" below).

**One outline per roof.** The sources overlap: the same building comes
from the tiles, the state service and OSM, and the cadastre records building
parts on top of their building. `dissolveOutlines` draws each roof once,
taking the sources in the order tiles, state service, OSM (since cascade v20
OSM is drawn only where there are no official footprints, like in the mask):

- A footprint that shares less than 1 m² with the outlines so far is drawn
  as it is.
- A second outline of a building already drawn is not drawn. It counts as
  a deck when any of its outlines was read as one.
- Where the second outline shows the same building (at least half of the
  smaller one shared) and reaches further, by a part of at least 10 m² and
  a minimum width, the drawn outline is widened by that part: an extension
  one source lacks becomes part of the same roof.
- Any other part a footprint adds beside the outlines so far is drawn as a
  roof of its own, from the same size and width on.

The minimum width is 2 m between official sources and 5 m for OSM, whose
outlines are traced from imagery: of 1,126 buildings OSM and the tiles both
had at ten sites, the centres of the two outlines lay 0.3 m apart in the
median, 2.4 m at the 95th percentile and under 6 m for 99 %. An outline that
misses about as much of the drawn roof as it adds (at least half) is a
shifted copy, not an extension, and adds nothing.

Before 25 November 2026 footprints were compared by their centres, as in
the merge above. At the twelve stored sites the overlay then drew 54 pairs
of overlapping roofs (9,854 m² drawn twice) without OSM, and as many
(11,971 m²) at the ten sites where OSM answered; now it draws one pair that
overlaps by 1 m². The outlines for 822 official and 397 OSM footprints
(Frankfurt, the densest site) take 65 ms.

The mask itself still tests a detection against every footprint.
A car park under a masking outline (at least half of it) is drawn as a
roof, because the mask removes the detections there all the same.
The tooltip names the building function where the tiles have it. The area
covers the whole lot: the farthest boundary corner or counted vehicle plus
60 m, at least 250 m and at most 600 m to each side.

**The legend** gives the number of footprints and their sources, names a
source that is still loading or did not answer, the number of detections the
selected site's count removed, and how many stored detections lie on a roof
drawn now. The last number is above zero when the count was made without
that footprint; a new count removes those detections.

**Sources and waiting.** `buildings:overlay` asks the tiles, the state
service and OSM for the selected site. A lookup answers as soon as a source
the caller does not have yet has answered, with everything that is in at
that moment; the layer asks again until every source has answered or 60 s
have passed. So the footprints of the fastest source are drawn at once and
the others join as they arrive. Measured in the built app on 23 November
2026: 0.02 s for a site whose tiles are cached, 0.06–0.34 s for new sites,
the state service 0.2–13 s later, with Overpass down throughout. The first
version of this overlay waited for every source and took 60 s. It never
throws: a source that does not answer is named in the legend. The state
footprints carry the survey office's attribution from the parcel map
(`cadastre-sources.ts`); Bayern names the LoD2 model, Saarland its source.

**Limits.** The outlines are footprints: the line of the outer walls as the
cadastre records it. A roof seen from above is wider. Roof overhangs (a
metre or so) and canopies on posts lie outside the footprint, and no
footprint source maps them; at the Petershagen site the canopies along the
showroom, several metres deep, are in neither the tiles, the NRW service nor
OSM. Where the state publishes its height models as a coverage service, they
are added from height data (next section); elsewhere the legend says that
the outlines are footprints. The footprints are fetched now. A count made
earlier, or on an archived image, may have used other footprints. Only the
selected location is drawn. Buildings newer than both official sources
do not appear.

## Canopies from height data

**Question.** The owner reported that the overlay "does not cover the whole
roof". The strips it leaves are canopies and roof overhangs: roof that
reaches beyond the outer walls. Can they be added reliably?

**Not from the aerial image.** A prototype looked for a band along each
wall (969 walls of at least 10 m at twelve stored sites, Esri imagery at
zoom 19): an even strip with a straight edge parallel to the wall. It
flagged 289 walls; of 40 checked by eye about 7 were a canopy or overhang,
the rest building shadows, pavement, road, planting or a neighbouring roof.
From above a canopy and a paved walkway look alike. A stricter rule (a lit
strip followed by a cast shadow) was right for about 22 of 33, but works
only on the shadow side of sunny images and found 2 of the 4 canopy sides
at Petershagen. A wrong strip would matter: 428 of the 1,976 stored
detections outside the outlines (22 %) lie within 4 m of a wall.

**From height data.** The states' surface model (DOM1, airborne laser scan)
minus their terrain model (DGM1) gives the height of every object above
ground on a 1 m grid. A canopy is a raised, level surface joined to its
roof; a parked car is 1.5 m high, a paved walkway 0 m.

| State                | Surface / terrain service (WCS 2.0.1)                                                         | Licence        |
| -------------------- | --------------------------------------------------------------------------------------------- | -------------- |
| NRW                  | `https://www.wcs.nrw.de/geobasis/wcs_nw_dom`, `…/wcs_nw_dgm` (terrain asked for uncompressed) | dl-de/zero-2-0 |
| Hessen               | `https://inspire-hessen.de/raster/dom1/ows`, `…/raster/dgm1/ows`                              | dl-de/zero-2-0 |
| Berlin / Brandenburg | `https://inspire.brandenburg.de/services/el_dom1_wcs`, `…/el_dgm1_wcs` (UTM 33)               | dl-de/by-2-0   |

Verified live on 26 November 2026: GetCapabilities and a GetCoverage at a
site in each state returned uncompressed 32-bit float GeoTIFFs. Other states
publish their models only as tile downloads of 1 km² (Niedersachsen,
Baden-Württemberg, Sachsen, Bayern's image-based DOM20) or as a map image
(Sachsen's WMS); Sachsen-Anhalt's listed WCS answered with an error. There
nothing is added and nothing is reported missing.

**Method** (`object-heights.service.ts`, `detection/roof-extension.ts`).
Heights are read within 200 m of the site in blocks of 400 m on the
service's UTM grid, cached for 90 days under the imagery tile cache's
prefix and bound. Fill values (-9999, or 0 in both models outside NRW) and
a 404 beyond Hessen's coverage are "no data". Each drawn roof (role roof or
deck) of at least 200 m² within 200 m of the site is grown from the raised
cells inside its footprint into cells that

- are at least 2.5 m above ground,
- lie at most 8 m from the footprint,
- are flat: heights within 1 m over their 3 × 3 neighbourhood, judged from
  the second cell out (the model draws a wall up to a cell outward at roof
  height, so the first cell may stand above a canopy fixed lower down),
- are not above the roof (at most 0.5 m over the 90th percentile of its
  footprint's cells), which stops at trees beside low buildings,
- lie in no other footprint, car parks included.

Houses are left out because the same rules find their balconies,
conservatories and garages. A roof whose footprint cells are less than half
raised (a building newer than the survey flight, or missed by it) is not
extended. An opening (3 × 3) removes strips narrower than two cells, the
rim the model draws around every wall. Each remaining piece must be level
and clear of the ground, judged beyond the first cell: heights spread at
most 1.5 m (10th to 90th percentile; the ramp up to a parking deck climbs
more) and a median of at least 3.5 m (hedges, small trees and sheds stand
lower, a high-roof van about 3 m). The rest is traced, simplified (1.2 m),
and the footprint is taken out again, so the canopy meets the wall where
the footprint draws it; pieces narrower than 2 m or under 10 m² are
dropped.

**Display only.** Canopies are drawn dashed with a light fill (role
`canopy`, source `heights`), and the legend says that vehicles beneath them
still count. The roof mask keeps to the footprints, so no count and no risk
figure changes. The height services are asked as a fourth source of the
overlay and reported pending or missing like the others.

**Measured** on four stored sites with height data, inputs captured within
about 100 m of the site: Petershagen (NRW) 206 m² in two canopies along the
showroom's long sides, at roof height (4.8 m); Mercedes-Benz Spandau
(Berlin) 582 m² where the image shows the roof far wider than the
footprint; Hakvoort (NRW) one piece of 38 m²; BMW Euler (Hessen) one corner
of 18 m² after the ramp beside the parking deck was dropped (2.5 to 7.8 m
along the wall). Without the flatness test a row of trees beside the deck
grew in (494 m² at Euler).

Live, within 200 m of five sites (NRW, Hessen, Berlin), the services
answered in 0.6 to 1.7 s, the cache in under 10 ms, and the extension took
80 to 150 ms. Without the house and height limits it drew 77 pieces, most
of them 10 to 40 m² at houses; with the house limit 28, of which 9 were
trees or hedges by eye, all of them under 4 m. With the limits it draws 18: by eye
about 14 are roof beyond the footprint (canopies, overhangs, annexes the
cadastre lacks), 3 are unclear and 1 is probably a tree. None of the 897
stored detections of these sites lies on a canopy drawn.

**Limits.** The models show the survey flight, which can be several years
old (NRW flies every five years): later canopies are missing, removed ones
are still drawn, and a van or truck taller than 2.5 m that stood level
against a wall during the flight could be read as one. A canopy lower than
2.5 m is not found. Edges follow a 1 m grid. Only the selected site's
surroundings within 200 m are read.

## House coordinates for the anchor

**Method.** After Nominatim's hit is chosen (`pickGeocodeHit`), the address
is split into street, number, suffix and postcode. The state's address WFS
is asked with a FES filter: within 400 m of the hit and house number equal
to the requested one. INSPIRE addresses link their street; the names of the
linked streets are fetched by feature id (ten per request). A candidate
matches when number with suffix, normalised street name ("Str." = "Straße",
umlauts folded) and, where both sides have one, postcode agree. If matches
lie more than 30 m apart, nothing is chosen. Where the rough rectangles of
two states overlap, both address services are asked at once and the first
match answers (`first-answer.ts`); asked in turn, a neighbour's service that
was down delayed every address by its 15 s timeout.

The dealership's own POI (a vehicle-trade POI carrying its name) is kept
even when a house coordinate exists: it marks the lot, the house coordinate
marks the address building. The boundary's provenance records the source,
for example `anchor: official house coordinate (ALKIS Sachsen)`.

| State | Service                                                                                 |
| ----- | --------------------------------------------------------------------------------------- |
| NI    | INSPIRE `alkis-dls-ad`                                                                  |
| SN    | INSPIRE `alkis/ad/dls/wfs`                                                              |
| SH    | INSPIRE `SH_INSPIREDOWNLOAD_AI_AD`                                                      |
| BB    | INSPIRE `ad_alkis_wfs`                                                                  |
| MV    | INSPIRE `inspire_ad_alkis_download`                                                     |
| BW    | INSPIRE `WFS_INSP_BW_Adr_Hauskoord_ALKIS`                                               |
| SL    | INSPIRE `inspirewfs_Adressen_Hauskoordinaten`                                           |
| BE    | `gdi.berlin.de/services/wfs/adressen_berlin` (street inline)                            |
| NW    | INSPIRE `wfs_nw_inspire-adressen_gebref` (dl-de/zero-2-0; RESOURCEID without typeNames) |

Verified live on 11 November 2026 with one real address per state; all
eight matched, moving the test anchor 25–344 m onto the address building.
NRW was added on 19 November 2026 (Köln test address matched on its
building). Not covered: Hamburg (same server error as its building service),
Hessen (house coordinates carry only a street key), Thüringen,
Rheinland-Pfalz, Sachsen-Anhalt, Bremen and Bayern.

## Limitations

- The official data is screening input like OSM, not a survey. Footprints
  and imagery are not perfectly registered; the 2 m inset absorbs most of
  that.
- New buildings appear in the cadastre with a delay of weeks to months;
  demolished ones may linger.
- Where only INSPIRE footprints exist, a car park too sparsely filled for the
  deck rule is masked: vehicles on its roof are then removed.
- A wrong postcode or street spelling in the import prevents the house
  coordinate match; the Nominatim anchor is used then.
- Services change URLs without notice. A failing service is skipped and
  retried on the next analysis; failures are never cached.
- The building tiles lag the cadastre by up to half a year and hold no
  canopies. Where the state service is slow or missing, a canopy or a new
  building is not masked. OSM is no longer asked for them: it removed 7 of
  13,225 vehicles in the check of January 2027, and only on a later run.
