# Main-process services

Everything that touches the network, the file system, the database or a
native module lives here and runs in the main process only. The renderer
reaches a service through one IPC channel (`src/main/ipc/handlers/<domain>.ts`,
validated by `src/main/ipc/handle.ts`), never directly.

Each domain has its own folder; the map below lists what is in it. Paths in
the tables are relative to that folder. Tests sit next to the file they test
(`*.test.ts`).

## `analysis/` — site analysis and risk

| File                                                               | What it does                                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `analyze.service.ts`                                               | One site end to end: geocode, boundary, vehicle count, risk.                   |
| `risk.service.ts`, `risk/`                                         | Risk pipeline: exposure, hail EAL, financial loss, evidence and limitations.   |
| `recompute.service.ts`                                             | Recomputes stored sites after a parameter change (`shared/recompute-site.ts`). |
| `natcat.service.ts`, `hazard-api.service.ts`, `hazard-provider.ts` | Licensed NatCat sources through the app's hazard API contract.                 |
| `analysis-queue.service.ts`, `analysis-jobs.ts`, `job-signal.ts`   | The background batch analysis queue and its abort signal.                      |

## `search/` — finding a site

| File                                                      | What it does                                                   |
| --------------------------------------------------------- | -------------------------------------------------------------- |
| `geocoding.service.ts`                                    | Nominatim geocoding with a local cache.                        |
| `places.service.ts`, `place-query.ts`, `place-ranking.ts` | Address and dealership autocomplete and its ranking.           |
| `portfolio-index.service.ts`                              | Which saved portfolio sites a search hit already is.           |
| `house-coordinates.service.ts`                            | Official house coordinates to refine a geocoded point.         |
| `osmDetails.service.ts`                                   | Website, phone, opening hours etc. from OpenStreetMap tags.    |
| `dealer-directory.service.ts`, `dealer-directory/`        | Local directory of German car dealers (Overture Maps places).  |
| `first-answer.ts`                                         | Asks several services at once and takes the first good answer. |

## `boundary/` and `parcels/` — lot boundary and parcels

| File                                                                              | What it does                                                       |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `boundary/boundary.service.ts`, the rest of `boundary/`                           | Boundary detection: source cascade, OSM evidence, Overpass client. |
| `parcels/parcel-picker.service.ts`, `parcels/parcel-sections.ts`, `parcels/`      | Parcels for the boundary editor and sub-parcel land use.           |
| `boundary/boundary-geometry.ts`, `footprint-geometry.ts`, `geo-math.ts`, `utm.ts` | Geometry helpers: projection, areas, overlaps, UTM.                |
| `boundary/boundary-benchmark.ts`                                                  | Boundary quality benchmark (developer tool).                       |

## `geodata/` — official geodata (Germany)

| File                                                                                  | What it does                                                   |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `alkis-endpoints.ts`, `alkis-parse.ts`, `alkis.service.ts`                            | State cadastre services (WFS) and their answers.               |
| `alkis-buildings.service.ts`, `bkg-buildings.service.ts`, `bavaria-lod2.service.ts`   | Official building footprints.                                  |
| `bavaria-parcels.service.ts`, `bavaria-landuse.service.ts`, `bw-parcel-attributes.ts` | State-specific parcels, land use and parcel attributes.        |
| `object-heights.service.ts`, `float-tiff.ts`, `mvt.ts`                                | Object heights (nDOM) and the GeoTIFF and vector-tile readers. |

## `imagery/` — imagery and vehicle detection

| File                                                                           | What it does                                               |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| `tiles.service.ts`, `imagery-source.service.ts`, `imagery-metadata.service.ts` | Tile fetching, per-site imagery choice and capture dates.  |
| `wayback.service.ts`                                                           | Dated Esri Wayback image history.                          |
| `custom-imagery.service.ts`, `custom-tile-fetch.ts`                            | The user's own tile source.                                |
| `detection.service.ts`, `detection/`                                           | ONNX vehicle detector and the roof mask.                   |
| `model.service.ts`, `detection-benchmark.ts`                                   | Detector model download; count benchmark (developer tool). |
| `vehicle-timeline.service.ts`, `stock-series/`                                 | Vehicle counts on archived images: stock over time.        |

## `hail/` — hail data

| File                 | What it does                                                      |
| -------------------- | ----------------------------------------------------------------- |
| `hail-history/`      | DWD station hail days, radar hail events, historic days, "as if". |
| `hail-zone-overlay/` | The postcode hail zone map overlay.                               |
| `hail-model/`        | The installed hail model: events per location, storm simulation.  |
| `weather.service.ts` | Open-Meteo weather data (hail proxy for sites without a zone).    |

## `io/` — import and export

| File                                                                                 | What it does                                         |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `csv.service.ts`, `xlsx-import.service.ts`, `xlsx-normalize.ts`, `zip.ts`            | Portfolio file parsing (Excel in its own process).   |
| `export.service.ts`, `export-content.ts`, `workflow-export-labels.ts`, `pdf-text.ts` | Reports, Excel/CSV, read-only view, portfolio file.  |
| `location-report.service.ts`                                                         | One-page PDF per site.                               |
| `exported-files.ts`                                                                  | Files written this run ("show in folder" allowlist). |

## `ai/` — optional AI layer

Every feature works without AI (docs/ai-features.md); these add to it.

| File                                                                        | What it does                                                     |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `llm-client.ts`, `llm.service.ts`, `llm-agents.service.ts`, `llm-cancel.ts` | Provider-agnostic client, chat, agents and request cancel.       |
| `ai-body.ts`                                                                | Reads AI answers up to a size limit.                             |
| `ai-log.service.ts`, `ai-log-export.service.ts`                             | The local AI record book and its export.                         |
| `address-repair.service.ts`, `site-check.service.ts`, `decision.service.ts` | AI address repair, image check and site-question engines.        |
| `huggingface.service.ts`, `ollama.service.ts`                               | Local model discovery and install.                               |
| `mcp-client.service.ts`, `agent-gateway/`                                   | External MCP servers; the local agent gateway (MCP, A2A, AG-UI). |
| `ai-eval/`                                                                  | Evaluation cases for the AI features (developer tool).           |

## `core/` — app infrastructure

| File                                                    | What it does                                            |
| ------------------------------------------------------- | ------------------------------------------------------- |
| `settings.service.ts`                                   | Settings and the encrypted key store.                   |
| `policy.service.ts`, `proxy-auth.service.ts`            | Machine-wide policy; proxy credential prompt.           |
| `proxy-signin.service.ts`                               | Proxy sign-in for the app's own requests.               |
| `http.service.ts`, `cache.service.ts`, `log.service.ts` | Bounded HTTP, the persistent cache, the local log file. |
| `egress.ts`                                             | Which hosts a request may go to.                        |
| `backup.service.ts`, `data-reset.service.ts`            | Database backup/restore and "delete all data".          |
| `diagnostics.service.ts`, `diagnostics-report.ts`       | Diagnostics report for support.                         |
| `update.service.ts`, `update-release.ts`                | Update check against the GitHub releases.               |
| `update-signature.ts`, `update-keys.json`               | The maintainer's signature a release needs.             |

## Test helpers

`geodata/float-tiff.fixture.ts` and `geodata/mvt.fixture.ts` write test
inputs; they are not used by the app.
