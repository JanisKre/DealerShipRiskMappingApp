# DealerShipRiskMapping Desktop — Architecture

Architecture of the standalone **Electron desktop app** (single-user, local).
For feature scope, see the [README](./README.md#what-it-does).

## Tech Stack

| Area               | Choice                                                   |
| ------------------ | ---------------------------------------------------------|
| Runtime/Shell      | Electron 45                                              |
| Build/Bundler      | electron-vite 6 + Vite 8                                 |
| Language           | TypeScript 6 (strict), separate tsconfigs (node/web)      |
| UI framework       | React 19                                                  |
| UI components      | **shadcn/ui + Tailwind CSS 4** (Radix primitives)         |
| State              | Zustand 5                                                 |
| DB (local)         | better-sqlite3, two files in `userData`: data and cache   |
| Maps               | Leaflet + own React bindings + Geoman (polygon editing)   |
| ML inference       | onnxruntime-node (YOLO-OBB) in a `utilityProcess`          |
| LLM                | provider-agnostic (Ollama/LM Studio/llama.cpp, OpenAI, Claude, custom endpoint) |
| i18n               | i18next + react-i18next (de/en/fr)                        |
| IPC validation     | Zod at the IPC boundary                                   |
| Toolchain          | ESLint (incl. jsx-a11y) + Prettier                        |
| Tests              | Vitest (unit, fast-check) + Playwright (E2E, axe-core)    |
| Packaging          | electron-builder (mac/win)                                |
| Logging            | rotating local log file; no error-tracking service        |

## 3-Process Model

Core principle: strict separation of **Main / Preload / Renderer**. The
renderer runs sandboxed with no Node access; every bit of communication is
typed and Zod-validated over IPC.

```
┌─────────────────────────────────────────────────────────┐
│  RENDERER (sandboxed, no Node)                             │
│  React 19 + shadcn/ui + Tailwind + Zustand + Leaflet       │
│  ├─ components/  (map, dashboard, upload, ai, settings)    │
│  ├─ components/  (map, dashboard, upload, chat, settings…) │
│  ├─ store/       (Zustand stores)                          │
│  └─ lib/         (formatting, analytics, chat helpers)     │
└───────────────────────────▲──────────────────────────────┘
                             │  window.api.* (contextBridge)
┌────────────────────────────┴─────────────────────────────┐
│  PRELOAD (contextIsolation: true)                         │
│  Exposes only typed, whitelisted IPC channels             │
└───────────────────────────▲──────────────────────────────┘
                             │  ipcMain.handle  (Zod-validated)
┌───────────────────────────┴──────────────────────────────┐
│  MAIN (Node — "backend", replaces the Express server)     │
│  ├─ ipc/        (index.ts: handlers, sender checks)        │
│  ├─ services/   business logic:                           │
│  │   ├─ boundary.service   (source cascade: parcels+cars)  │
│  │   ├─ detection.service  (YOLO-OBB ONNX inference)        │
│  │   ├─ risk.service       (hail score + hail EAL)         │
│  │   ├─ weather.service    (Open-Meteo CAPE + cache)       │
│  │   ├─ hail-history/      (DWD hail days, context only)   │
│  │   ├─ llm.service        (chat, NL query, A2UI)          │
│  │   └─ export.service     (CSV/PDF/Excel/.drm)            │
│  ├─ db/         (better-sqlite3: migrations, repos, cache) │
│  └─ workers/    (ONNX inference, Overture dealer download) │
└──────────────┬────────────────────────────────────────────┘
               │ direct HTTP calls (no CORS in Main!)
        External APIs: Overpass, Nominatim, Photon, state cadastre
        (ALKIS), orthophotos, Overture Maps (STAC + S3), Open-Meteo,
        DWD, LLM providers, Hugging Face Hub, GitHub releases;
        local: Ollama / LM Studio / llama.cpp (loopback only)
```

## `src/shared/` — the bridge

Importable from both Main **and** Renderer, providing type safety across the
IPC boundary:

- `ipc-channels.ts` — channel names as constants (no magic strings)
- `ipc-schema.ts` — Zod schemas per IPC payload → type-safe + runtime validation;
  the `ipcRequest`/`ipcResponse` channel maps live here, the other schemas in
  `ipc-schema/` by topic (re-exported by `ipc-schema.ts`)
- `types.ts` — shared domain types (Dealership, BoundaryResult, RiskScore, …),
  defined per domain in `types/` and re-exported by `types.ts`

## Risk pipeline and provenance

Risk calculations follow an explicit `hazard → exposure → vulnerability →
loss` pipeline. The orchestration entry point is `main/services/analysis/risk.service.ts`;
the individual layers live under `main/services/analysis/risk/`. Hazard and boundary
sources are adapter-shaped so additional providers can be added without
changing the renderer contract. Boundary results additionally carry a geometry
role, validation diagnostics, source agreement, ranking margin and review
status. Results carry a model version, confidence, source evidence, fallback
flags, and limitations. See
[docs/risk-model.md](./docs/risk-model.md).

## Improvements over the web stack (deliberately carried over)

The move from web to desktop enables four concrete simplifications:

1. **One boundary cascade instead of a chain of building sources** — the web
   stack merged ALKIS, OSM, Overture and MS Building Footprints. The desktop
   app runs a vehicle-led source cascade: the cadastral parcel at the point
   plus adjacent parcels on which detected vehicles stand, else the outline
   of the vehicle lot, a cached OSM dealer area, the bare parcel or a
   fallback octagon (see [docs/boundary-model.md](./docs/boundary-model.md)).
   Overture is used only for the offline dealer directory.
2. **Persistent local API cache** — a SQLite cache with a per-source TTL
   (Overpass 1 h, Buildings 7 d, weather 12 h, geocoding 30 d, empty
   geocoding answers 1 d, cadastre 30 d or 1 d when incomplete, live Esri
   tiles 7 d, other tiles 30 d within a 1.5 GB bound). Survives app restarts
   (the nginx cache was ephemeral) and enables partial offline operation.
   Replaces the Express proxies. It lives in its own file,
   `dealership-risk-cache.db` (`db/cache-database.ts`): answers as JSON,
   tiles as bytes, incremental vacuum after pruning. An unreadable cache or
   one of another schema version is rebuilt, never migrated, and the
   portfolio database and its migration backups stay small.

## Portfolio storage

`dealership-risk.db` (`db/database.ts`) holds one row per portfolio in
`sessions` (name, parameters, queue, the order of its locations, a
`revision` counter) and one row per location in `session_sites`. The
renderer remembers the revision and the location objects of its last save
and then sends only the locations that changed (`sessions:saveChanges`);
the main process refuses changes built on another revision or not adding
up to the order, and the renderer saves the whole portfolio instead. A
location whose JSON did not change is not rewritten. Migrations run in a
transaction each, after a backup of the file; the last three backups are
kept.
3. **Swappable detector interface** — a `VehicleDetector` abstraction. The
   first model (YOLOv26 trained on VisDrone) was replaced by an oriented-box
   model (YOLO11s-OBB) with sliding-window tiling without changing the
   calling code.
4. **File export instead of share tokens** — export/import the portfolio as
   a `.drm` file (JSON) via the native file dialog. No token, no expiry, no
   server; the user shares the file themselves.

## Aerial imagery source for vehicle counting

The **Main process fetches orthophotos itself** (WMS/tile provider based on
the boundary bbox) and hands them to the ONNX worker. No renderer detour
through a pixel buffer, and it's cacheable offline via the same API cache.
Interface: `tiles.service.ts` → `aerialImageForBbox(bbox) → RGBA`.
Earlier versions of the Esri image (World Imagery Wayback) are listed per
location by `wayback.service.ts` (IPC `imagery:timeline`) and can be pinned
as the map's satellite basemap; see docs/imagery-sources.md.

## Translation: DRM server → Electron

| DRM (Express server)              | Electron equivalent                          |
| ---------------------------------- | --------------------------------------------- |
| REST routes (`server/routes/*`)   | IPC handlers (`src/main/ipc/handlers/*`)      |
| `server/lib/*` business logic      | `src/main/services/*` (largely 1:1)           |
| Express proxy (CORS/caching)       | Resilient HTTP client in Main + local cache    |
| oauth2-proxy / nginx / rate limit  | dropped entirely                              |
| worker_threads inference           | Electron `utilityProcess` (ONNX)              |
| API keys as server env vars        | `safeStorage` (OS-keychain-encrypted)         |

## Folder Structure

```
dealership-risk-desktop/
├─ electron.vite.config.ts
├─ electron-builder.json
├─ electron-builder.config.cjs # adds the Electron checksums
├─ src/
│  ├─ main/
│  │  ├─ index.ts              # app lifecycle, BrowserWindow
│  │  ├─ ipc/                  # handle.ts: validated wrapper; handlers/: per domain
│  │  ├─ services/             # boundary, detection, risk, … (map: services/README.md)
│  │  ├─ db/                   # database.ts, versioned migrations, *.repo.ts
│  │  └─ workers/              # onnx-inference, overture-dealers, hail-engine (utilityProcess)
│  ├─ preload/
│  │  ├─ index.ts              # contextBridge → window.api
│  │  └─ index.d.ts
│  ├─ renderer/
│  │  ├─ index.html
│  │  └─ src/
│  │     ├─ components/        # + ui/ for shadcn
│  │     ├─ hooks/  store/  lib/  locales/  styles/
│  │     └─ App.tsx
│  └─ shared/
│     ├─ ipc-channels.ts
│     ├─ ipc-schema.ts         # Zod channel maps; ipc-schema/: other schemas
│     └─ types.ts              # barrel; types/: domain types per module
```

## Security Baseline

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`
- The renderer reaches Node **only** through channels exposed by the preload
- IPC payloads are validated at the boundary with Zod
- API keys via `safeStorage` (OS-keychain-encrypted), never in plain text
- ONNX inference runs in a `utilityProcess` — keeps the heavy detection workload
  off the app/IPC event loop (equivalent to DRM's worker_threads)
- Outgoing HTTP goes through `fetchWithResilience` (`http.service.ts`), whose
  transport is Electron's `net.fetch` in the main and utility processes:
  system proxy and OS certificate store, HTTP(S) only, no cookies. It
  sends only to this computer, the built-in services
  (`src/shared/egress-hosts.ts`) and addresses from the settings or the
  policy; anything else is refused before it leaves (`EGRESS_BLOCKED`).
  Only public built-in services may redirect (`REDIRECT_REFUSED`), and
  every answer is read with a size limit (`readBodyLimited` and relatives)
- Foreign content goes through one place each: text for AI prompts
  `shared/prompt-fence.ts`, AI answers `ai/ai-body.ts`, allowances of MCP
  tools `toolFingerprint` (`shared/mcp-client.ts`), XML of the state
  services `geodata/xml-elements.ts`, downloaded images
  `imagery/network-image.ts`, ZIP archives `io/zip.ts`, CSV cells
  `io/csv-cell.ts`, tile server addresses `shared/tile-address.ts`.
  Workers get their heap limit from `core/worker-heap.ts`
- The window gets no browser permission (`main/permissions.ts`)
- The renderer is served from its own `app://bundle/` scheme
  (`app-protocol.ts`), never `file://`: only files below `out/renderer` can
  be read through it, and every answer carries the Content Security Policy
  as a header (`frame-ancestors`, `form-action`), `nosniff` and COOP
- A crashed renderer is reported with "Reload" or "Quit" instead of an empty
  window
- Electron fuses (`electron-builder.json`): no `RunAsNode`, `NODE_OPTIONS` or
  `--inspect`; `app.asar` only, with integrity validation; no extra
  privileges for `file://`
- Updates (`update.service.ts`): GitHub "latest release" check; Windows
  downloads and installs through electron-updater, checked against the
  maintainer's signature (`update-signature.ts`); not code-signed
  macOS builds download the release's disk image and check its size and
  SHA-256 from the same signature (`update-download.ts`), then copy
  the new app out of it and swap their own bundle for it on restart
  (`update-mac-install.ts`), or open the image for the user where the app
  cannot replace itself; Linux links to the release page
- Support (`log.service.ts`, `diagnostics.service.ts`,
  `data-reset.service.ts`): rotating log file with secret masking, a
  diagnostics export without portfolios, and "delete all data", which
  removes the app's files on the next start before anything opens them
