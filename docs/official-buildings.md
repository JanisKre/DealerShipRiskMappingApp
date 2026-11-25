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

Implementation: `desktop-app/src/main/services/alkis-buildings.service.ts`,
`desktop-app/src/main/services/bkg-buildings.service.ts` (nationwide building
tiles, read with `mvt.ts`),
`desktop-app/src/main/services/detection/roof-mask.ts`,
`desktop-app/src/main/services/house-coordinates.service.ts`,
`geocodeDealership` in `analyze.service.ts`. Tests:
`alkis-buildings.service.test.ts`, `bkg-buildings.service.test.ts`,
`mvt.test.ts`, `roof-mask.test.ts`, `roof-mask.service.test.ts`,
`house-coordinates.service.test.ts`, `analyze.service.test.ts`.

## Roof mask with official footprints

**Method.** At the start of an analysis the app asks two official sources
in parallel to imagery and detection: the nationwide building tiles (next
section) and the state's building WFS, each for the footprints within 190 m
(the half side of the wide detection image; the tiles with 10 m more). The
roof mask then takes the union of the OSM footprints and the official ones. Rules unchanged from the OSM mask: a
detection is removed only when it lies at least 2 m inside a footprint, and
car parks are never masked.

**Car parks.** The cadastre names them by function code (Gebäudefunktion):
2460 Gebäude zum Parken, 2461 Parkhaus, 2462 Parkdeck and 2465 Tiefgarage
are left out of the mask, as are structures recorded below ground (Lage zur
Erdoberfläche 1200). Garages (2463) and vehicle halls (2464) keep their cars
inside, so their roofs are masked. INSPIRE building services carry no
function, so there an official footprint overlapping an OSM car park
(`building=parking`, `parking=multi-storey|rooftop`) is left out too.

**Provenance.** The detection's method names the sources, for example
`roof mask (OSM buildings + BKG buildings + ALKIS buildings NRW)`, and its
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
day. Not covered: Hamburg (its INSPIRE building WFS answers every BBOX
request with a mixed-SRID server error; its simplified ALKIS is published as
OGC API Features, which the app does not read).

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
too late for the first analysis of a site and helps from the next one. The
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
| Coverage                      | no service for Hamburg; ±190 m per request                               | every state; any area, by tile                                        |
| Building function             | missing in the INSPIRE states (MV, SH, SL, BW)                           | everywhere (`klasse`)                                                 |
| Canopies and other structures | in the simplified ALKIS states                                           | not included                                                          |
| Currency                      | the state's own                                                          | archive rebuilt monthly, buildings updated by the states twice a year |

**Method.** `fetchBkgBuildings` loads the z15 tiles (about 800 m) that touch
the box, at most nine, and caches each for 30 days, so neighbouring sites
share them. `mvt.ts` reads the polygons; it is written for this purpose and
checks every length against the buffer, since a tile is remote content. A
building cut at a tile edge lies in both tiles, each half reaching about 6 m
into the other; overlapping halves of the same function are united
(`joinTileBuildings`). A missing tile (404, abroad or at sea) is an empty
answer kept for a day; a failed request or a damaged tile is never cached.

**Car parks.** `klasse` Gebäude zum Parken, Parkhaus, Parkdeck and Tiefgarage
and anything with `lage` "Unter der Erdoberfläche" are not masked, the same
functions as above. "Nach Quellenlage nicht zu spezifizieren" counts as
function unknown, so such a footprint overlapping an OSM car park is left
out too. Because the tiles carry the function in every state, a car park in
an INSPIRE state is now recognised without OSM.

**Merging with the state service.** `mergeOfficialBuildings` keeps every
tile footprint and adds a state footprint only when the tiles do not show
that building (the centre of either inside the other). So the mask never has
fewer footprints than before, keeps the canopies of the simplified ALKIS
services and buildings newer than the tile archive, and one building is not
judged twice by the deck rule. In the test the state service added 3
footprints to 129 in Dresden, 11 to 222 in Mannheim, 3 to 103 in München and
14 to 282 in Saarbrücken. A capped state answer is reported only while the
tiles are incomplete.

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

A building mapped by both OSM and the cadastre (the centre of either inside
the other) is drawn once, with the official outline, and counts as a deck
when either outline was read as one. A car park under a masking outline is
drawn as a roof, because the mask removes the detections there all the same.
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

**Limits.** The footprints are fetched now. A count made earlier, or on an
archived image, may have used other footprints. Only the selected location
is drawn. Buildings newer than both official sources, and canopies outside
the simplified ALKIS states, appear only when OSM has them and answers.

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
- Where only INSPIRE footprints exist, a car park that OSM does not tag as
  one is masked: vehicles on its roof are then removed. This was already
  the behaviour with untagged OSM footprints.
- A wrong postcode or street spelling in the import prevents the house
  coordinate match; the Nominatim anchor is used then.
- Services change URLs without notice. A failing service is skipped and
  retried on the next analysis; failures are never cached.
- The building tiles lag the cadastre by up to half a year and hold no
  canopies. Where the state service is slow or missing, a canopy or a new
  building is masked only if OSM has it and answers.
