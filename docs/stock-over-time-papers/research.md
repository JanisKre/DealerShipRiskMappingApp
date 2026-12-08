# Research position: vehicle stock over archived images

Marks: **[V]** verified at a source in this session (source number in brackets), **[M]** measured by me on 8 Dec 2026 against Esri's public Wayback endpoints (read-only, 5 German points), **[I]** my inference, **[K]** textbook knowledge, not re-read at a source.

## 1. Archives

**Findings**

- A Wayback release is a publication date of the whole basemap; one release mixes many capture dates. Capture date, resolution, accuracy and provider come per point from the release's metadata layer (`SRC_DATE`, `SRC_RES`, `SRC_ACC`, `NICE_NAME`, `NICE_DESC`). [V: 1, 2]
- 199 releases since 2014-02-20. Releases with a locally changed centre tile: z20 0, 1, 1, 3, 6; z19 8, 9, 10, 10, 15. [M] The app stops at 8 per zoom (`WAYBACK_TIMELINE_LIMIT`, `VEHICLE_TIMELINE_MAX_DATES`), so "all images" is not reached today on 4 of 5 points.
- Distinct captures can be far fewer than changed tiles. Cologne z19: 15 changed releases, 13 resolved, 7 capture dates (2016-03, 2016-04, 2018-07, 2019-06, 2021-05, 2023-03, 2024-10). Leipzig z19: 10 releases, 9 resolved, 9 capture dates, two of them the same "Sachsen2018" flight. [M]
- The app's scene key `date|collection|resolution` does not de-duplicate everything: Cologne 2018-07-03 appears as "Vivid" (accuracy 5 m) and as "Metro" (10.3 m), the same satellite pass in two products. [M] Conversely "Sachsen2018" carries 2018-01-15 and 2018-06-15; NRW dates such as 2023-03-01 look nominal. [M; "nominal" is I]
- Of these capture dates, 5 of 7 (Cologne) but only 2 of 9 (Leipzig, one flight) pass the 0.25 m limit; satellite scenes are 0.31–0.5 m. [M] The app's own table gives −3 % at 0.30 m, −10 % at 0.40 m, −23 % at 0.50 m. [V: `docs/imagery-sources.md`]
- Stated horizontal accuracy: state orthophotos 0.03–0.3 m, satellite scenes 5–10.3 m. [M]
- Licence. World Imagery is under Esri's Master License Agreement and "not intended to be used to export tiles for offline"; the permitted-uses sheet grants tracing and validating vector data, all else falls under the MLA. [V: 3, 4] Per search summaries of an Esri blog I could not open (HTTP 403), automated extraction needs an ArcGIS account, tile packages within ArcGIS, and non-commercial derivatives: unverified. [5]
- Open state archives exist per flight year: NRW `wms_nw_hist_dop`, 75 layers 1951–2024, dl-de/zero-2-0 from 1970, 10 cm from 2014, flown every 2 years now; Bavaria `histdop`, 2003–2025, CC BY 4.0, 20 cm from 2006, every 2 years from 2017. [V: 6, 7] Other states: catalogue snippets only. [8]

**Confidence**: high on mechanics and measured counts; low on "typical" (five points). Licence: medium.

**Recommendation**

1. Walk the whole history at z20 and z19 without the limit of 8 and cache it: releases never change.
2. De-duplicate by capture date and provider family, confirmed by a pixel comparison of the captures (near-identical image → one observation).
3. Add the state archives as a second dated source where a state has one (NRW and Bavaria first). Open, 10–20 cm, nadir, well registered. Realistic: the app already has `vintages` for Berlin and Bremen. Dates are flight years unless the `_info` layer gives a day.
4. Count scenes of 0.25–0.31 m as well, flagged "coarse"; leave 0.4–0.5 m out of statistics but show them in the layer panel.

## 2. Consistent counts across images

**Findings**

- Detectors degrade under changes of resolution, lighting and viewing angle; adaptation needs target-domain data. [V, abstract: 9] Off-nadir views generalise poorly to angles not trained on (buildings, SpaceNet MVOI). [V, abstract: 10] Vivid mosaics allow up to 30° off-nadir, and "15 cm HD" is processed 30 cm imagery, so `SRC_RES` can overstate detail. [search summaries: 11, 12]
- Retail-traffic studies (RS Metrics, Orbital Insight) never read a single image: 4.8 million images of 67,000 stores, 2011–2017 [V, summary: 13], about 10 per store and year [I]; counts are normalised by lot capacity (fill rate), compared year over year and aggregated over stores. [V, summary: 13, 14] Our series is about 20 times sparser.
- The benchmark has no number for Esri or Wayback imagery. [V: `docs/detection-benchmark.md`]

**Confidence**: high that cross-sensor counts are biased; size unknown here.

**Recommendation**

1. A deterministic quality record per image: resolution class, source type, stated accuracy, tile completeness, sharpness (Laplacian variance), share of dark pixels (shadow), share of bright unsaturated pixels (snow, glare), month.
2. Uncertainty per count from the existing sweep: counts at threshold ±0.10 as a band. [I]
3. Bias correction per resolution class from the measured table, shown as a second, labelled value, never silently.
4. Co-register each image to the reference image by phase correlation on the lot; store the shift. With 5–10 m stated error the boundary filter moves cars across the lot edge. [I] Until then, buffer the boundary by the stated accuracy.
5. Measure before tuning: label 10–15 sites on 3 Wayback dates each (orthophoto and satellite) and report MAE per source class. Test-time augmentation only if this shows a gain.

## 3. Statistics for 5–30 irregular counts

- The sample maximum only grows with more images and is the value most exposed to a false-positive burst; with n < 10 a high quantile is the maximum anyway. [K: 15] Show "highest count seen" with date and quality, and a robust peak: the highest count among good-quality images with a narrow sweep band. From about 10 good images add the 90 % quantile.
- State "maximum of n images", never "maximum stock". With n independent images the chance that all of them miss the top 10 % of days is 0.9ⁿ: 59 % at n = 5, 35 % at n = 10. [K]
- Outliers: more than 3 scaled MADs from the median; flag, never delete.
- Trend: Theil–Sen slope with Mann–Kendall, shown only from 8 images spanning 5 years, worded as "rising/falling/no clear direction". Mann–Kendall runs from n = 4 but has little power on short series. [V, summary: 16]
- Seasonality: not estimable. State flights cluster in spring [I, consistent with M], so month and source are confounded. Show month as a label only.
- Not to conclude: a turnover rate, a year-to-year change from one image per year, a stock on any date without an image, or a difference between an orthophoto count and a satellite count.

## 4. Positions over time

- Per-slot occupancy from aerial images is established at 5–20 cm with good registration; unmarked spaces defeat slot detection. [V, summary: 17, 18] Dealers park display cars in unmarked, changing rows. [I]
- Recommendation: no slot model. A grid of 2.5 m cells in the lot: per cell, images with a vehicle centre ÷ images covering it. Outputs: "ever used" footprint, heat map, capacity proxy (used area ÷ area per car). Orthophotos first; satellite scenes after co-registration. Robust at 10–20 cm, not with 5–10 m shifts. [I]
- "Capacity ever used" is a steadier upper bound than a single maximum count, and persistence separates display rows from customer parking. [I]

## Open questions

- **Underwriter**: Which figure enters the EAL: robust peak, median, or footprint capacity? Is a flight-year date enough?
- **Detection engineer**: Cost of 15–25 images per site (CPU minutes, tile cache)? Can phase correlation and the pixel comparison run in the worker with `sharp`? Is a small Wayback label set feasible?
- **UI expert**: How to show band, quality class and source type per point without new components; "n images, m usable"; the heat map as a map layer.
- **Owner**: Esri's terms for automated counting on World Imagery need a decision or a written answer from Esri; the state archives carry no such doubt.

## Sources

1. Esri, Wayback with World Imagery metadata (search summary; page 403): https://www.esri.com/arcgis-blog/products/arcgis-living-atlas/imagery/wayback-with-world-imagery-metadata
2. Esri Community, Wayback imagery and metadata (search summary): https://community.esri.com/discussion/1696060/wayback-imagery-and-wayback-metadata-do-not-tally-any-explanation
3. World Imagery item, licence text (read via REST): https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9
4. Esri World Imagery Uses Permitted (PDF, read): https://www.arcgis.com/home/item.html?id=8e90a00a0a6845a49262e0b756f57a10
5. Esri, Learn to use AI to extract information from World Imagery (search summary; page 403): https://www.esri.com/arcgis-blog/products/arcgis-living-atlas/imagery/learn-to-use-ai-to-extract-information-from-world-imagery
6. NRW historical DOP, GetCapabilities (read): https://www.wms.nrw.de/geobasis/wms_nw_hist_dop?SERVICE=WMS&REQUEST=GetCapabilities
7. Bavaria historical DOP, GetCapabilities (read): https://geoservices.bayern.de/od/wms/histdop/v1/histdop?SERVICE=WMS&REQUEST=GetCapabilities
8. MV historical DOP description: https://www.laiv-mv.de/static/LAIV/Geoinformation/Dateien/Geobasisdaten/Kurzbeschreibung_WMS_DOP_Historisch.pdf
9. Adapting Vehicle Detectors for Aerial Imagery: https://arxiv.org/abs/2507.20976
10. SpaceNet MVOI: https://arxiv.org/abs/1903.12239
11. Maxar imagery basemaps: https://maxar.com/products/imagery-basemaps
12. Maxar, native versus synthetic resolution: https://blog.maxar.com/earth-intelligence/2020/satellite-imagery-native-resolution-compared-to-synthetic-resolution
13. Berkeley Haas on Katona, Painter, Patatoukas, Zeng: https://newsroom.haas.berkeley.edu/how-hedge-funds-use-satellite-images-to-beat-wall-street-and-main-street/
14. Katona et al., JFQA 60(2), 2025: https://www.cambridge.org/core/journals/journal-of-financial-and-quantitative-analysis/article/on-the-capital-market-consequences-of-big-data-evidence-from-outer-space/2F5F99D68D1F8940F61578F198D6C005
15. Hyndman and Fan, Sample quantiles in statistical packages, 1996: https://doi.org/10.2307/2684934
16. PNNL Visual Sample Plan, Mann–Kendall: https://vsp.pnnl.gov/help/vsample/design_trend_mann_kendall.htm
17. DLR KI4PA, parking from aerial images: https://www.dlr.de/en/ki/research-transfer/projects/ki4pa
18. ISPRS Archives 2025, parking occupancy from drone orthophotos: https://isprs-archives.copernicus.org/articles/XLVIII-G-2025/731/2025/isprs-archives-XLVIII-G-2025-731-2025.pdf
