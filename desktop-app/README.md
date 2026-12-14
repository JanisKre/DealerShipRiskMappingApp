# Dealership Risk Mapping — Desktop

Standalone Electron desktop app for hail-risk screening of dealership
portfolios. A rebuild of the web platform as a single-user desktop app.

Test data: the [German car dealership dataset](../datasets/README.md)
(OpenStreetMap, ODbL 1.0) has CSV and Excel files with 10, 50, 100, 250 and
500 real locations that import as they are.

## Stack

Electron 45 · electron-vite · React 19 · TypeScript · shadcn/ui + Tailwind CSS 4
· Zustand · better-sqlite3 · onnxruntime-node · sharp · Leaflet · recharts ·
@tanstack/react-table · Zod (IPC validation)

## ONNX Model (required)

The vehicle detection model `dealer_vehicles.onnx` (YOLO11s-OBB fine-tuned on
dealership orthophotos with `training/`, ~39 MB, AGPL-3.0 weights) is **not**
in the repo. `src/shared/model-release.json` pins the GitHub release it comes
from and the SHA-256 of the model and its manifest.

- Release builds run `npm run fetch:model` before packaging, so installers
  ship with the model in `resources/models/`.
- Development builds show the installation wizard, which downloads the same
  pinned files into the user-data directory (kept across app updates). Or run
  `npm run fetch:model` once.
- A model you train yourself (`training/export.py --install`) goes into the
  user-data directory and takes precedence.

Until a model is installed, the app falls back to the `StubVehicleDetector`
(an area-based heuristic): it still runs, but does not count vehicles.
`npm run benchmark:detection` measures a model through the app's own
inference on the training validation tiles (docs/detection-benchmark.md).

## Development

```bash
npm ci
npm run rebuild   # rebuild native modules (better-sqlite3, onnxruntime-node, sharp) against the Electron ABI
npm run dev       # starts Main + Preload + Renderer with HMR
```

## Scripts

| Script                  | Purpose                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `npm run dev`           | Development mode with HMR                                                                  |
| `npm run build`         | Production build (out/)                                                                    |
| `npm run typecheck`     | TypeScript check (node + web)                                                              |
| `npm run test`          | Unit tests (Vitest)                                                                        |
| `npm run test:coverage` | Unit tests with V8 coverage report                                                         |
| `npm run smoke`         | Smoke-test the built Electron app                                                          |
| `npm run test:e2e`      | Playwright UI tests on the build                                                           |
| `npm run pack`          | Build unpacked app (release/)                                                              |
| `npm run dist`          | Build installers for the current OS (macOS: dmg, pkg; Windows: nsis, msi; Linux: AppImage) |

Locally, `npm run test:e2e` runs the app without a visible window (no Dock icon on
macOS, no focus change), so other work on the machine goes on undisturbed.
`DRM_E2E_SHOW=1 npm run test:e2e` shows the window to watch or debug a run.

External provider requests use bounded timeouts and retries for safe
idempotent calls. Cached provider data can be used while offline when a fresh
request fails. SQLite schema changes are applied transactionally and create a
standalone backup before migrating an existing database.

## Architecture (short form)

3-process model with strict separation:

- **main/** — "backend": IPC handlers, services (boundary, detection, risk,
  weather, llm, export), SQLite DB + persistent API cache, ONNX inference in
  a `utilityProcess`
- **preload/** — `contextBridge` → typed, whitelisted `window.api`
- **renderer/** — React UI (shadcn/Tailwind), Zustand, Leaflet map, dashboard,
  AI analysis
- **shared/** — Zod schemas + types + IPC channels (shared by main & renderer)

Security baseline: `contextIsolation: true`, `sandbox: true`,
`nodeIntegration: false`. The renderer reaches Node only through the preload
API.

## Boundary quality and Germany-wide coverage

Lot boundaries come from a **source cascade** (`src/main/services/boundary/cascade.ts`,
cascade v17). The outline consists of cadastral lines; the detected
vehicles and a fitted site model decide which parcels belong to the site:

1. the cadastral parcel at the point (moved to the parcel with the
   dealership's address where the point lies on a street), then, one at a
   time, the bordering parcel the site model gives the highest probability
   (shared border, buildings, vehicles, house number, land use); roads
   never join,
2. else the outline of the vehicle lot,
3. else an OSM dealer area, only when OSM is already cached (the analysis
   never waits for Overpass),
4. else the same parcels without a vehicle lot,
5. else a circle or marker around the point, always flagged for review.

Every result carries its stage, a `confidence`, `reviewRequired` with named
review reasons and the other computed `candidates`, so a reviewer can
switch with one click or correct the outline on the map: tap parcels in or
out, add a further address, or drag corner points
([docs/boundary-editing.md](../docs/boundary-editing.md)). Official building
footprints and OSM buildings mask roofs before vehicles are counted.

Method, measurements and limitations: [docs/boundary-model.md](../docs/boundary-model.md).
`npm run benchmark:boundary` measures the cascade against reference
polygons; `npm run benchmark:boundary:replay` replays frozen inputs offline.

## Feature Scope

- CSV/TSV/Excel import with preview, manual entry, geocoding (Nominatim,
  Photon, official house coordinates in 8 states)
- Lot boundaries from the source cascade (cadastral parcels + detected
  vehicles) with confidence, review reasons and manual correction
- Hail risk scoring (own postcode hail zones, Open-Meteo CAPE proxy, optional licensed
  provider) with hail EAL breakdown, utilisation, exposure, PML, cluster
  heatmap
- YOLO11s-OBB ONNX vehicle detection (state orthophotos or Esri aerial
  imagery, sliding window, hard NMS, roof mask) with stub fallback and
  installation wizard
- Leaflet map: satellite toggle, boundary/detection/cluster layers, hailstorm
  scenario corridor
- Dashboard: KPIs, charts (recharts), sortable/filterable table, detail
  dialog, portfolio comparison
- AI analysis (Ollama/LM Studio/llama.cpp, OpenAI, Claude, custom endpoint):
  memo with checked figures, portfolio chat, portfolio questions as a
  checked filter and AI dashboards (A2UI) — with streaming
- Hail history: observed hail days at nearby DWD stations (context only)
- Export: PDF, Excel, CSV, read-only view; portfolio file export/import (.drm)
- Session persistence (SQLite), i18n (de/en/fr)
