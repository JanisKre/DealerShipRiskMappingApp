# Web demo

The project website has click demos of the app: each shows one part of the
unchanged renderer (`src/renderer`), on three sample sites of the public
sample portfolio (`datasets/data/car_dealerships_germany_10`), with the
preload bridge (`window.api`) answered from a recording instead of the main
process. Nothing leaves the page. A scene shows only what works in it: a
control that would need the installed app is left out, not refused.

| Scene (`?scene=`) | On the website        | What it shows                                                           |
| ----------------- | --------------------- | ----------------------------------------------------------------------- |
| `map`             | Homepage, top         | Locations list and map, with each site's card on the map                |
| `boundary`        | "Find the lot"        | The lot outline on the aerial image and its confidence; confirm it      |
| `vehicles`        | "Count the vehicles"  | The counted vehicles on the image, the count and its source; correct it |
| `hail`            | "See the calculation" | Expected hail loss with its formula, sources and weakest assumptions    |

## How it works

- `main.ts` installs the bridge, then renders the scene (`scenes.tsx`):
  the real components without the app's shell (no sidebar, settings,
  dashboard or assistant). The map scene is the list of sites (left out
  below 640 px), the map, its zoom buttons and each site's card; legend,
  layers, menus and the card's buttons are hidden (`MapSceneStyle`). It opens on the
  first site, its lot filling the frame. The
  outline scene leaves out editing on the map and other suggestions, which
  need a new vehicle count.
- Embedded in the homepage, a scene tells the page when it shows its sites
  (`drm-demo-ready`, a message to the same origin), and the page swaps its
  screenshot for it. The other scenes report their height
  (`drm-demo-size`), and their frame follows it. A scroll over the map
  scrolls the page until the map is clicked (or with Ctrl/⌘); on a touch
  screen one finger scrolls the page and two move the map. The map's attribution names basemap.de
  wherever its tiles stand in for Esri or OpenStreetMap.
- `replay.ts` answers each call with the recorded answer to the same call,
  or to the closest one (map views differ by a few metres). The portfolio
  lives in memory, so a confirmed outline or a corrected count holds until
  the page is reloaded. Scoring is not recorded: a changed count or a
  confirmed outline is scored on the page by the app's own model
  (`assessRisk`, `src/main/services/analysis/risk/assess.ts`). What needs the computer or a network service is
  refused with a short note.
- `images.ts` points every map tile at its recorded copy. Esri imagery and
  the OpenStreetMap tile servers were never recorded; their tiles come from
  basemap.de at the same position. A tile that was not recorded is not
  fetched; a missing basemap tile is drawn from the closest recorded one
  above it, enlarged. The recording starts at zoom 6, the map's lowest
  zoom in the demo.
- The page's Content Security Policy allows its own files only
  (`connect-src 'self'`, `img-src 'self' data: blob:`), so a call that slips
  past the recording fails instead of reaching a service.

## Data and licences

`public/` holds what the demo ships (about 7 MB), written by
`scripts/pack-demo.mjs`:

| File             | Content                                                            |
| ---------------- | ------------------------------------------------------------------ |
| `recording.json` | Recorded bridge answers; large ones point to `answers/`            |
| `answers/*.json` | Large answers (hail zone outlines near the sites, building shapes) |
| `tiles.json`     | Index of the shipped tiles                                         |
| `tiles/*.webp`   | Map tiles the scenes use, re-encoded as WebP                       |

Sources: the sample dealerships are OpenStreetMap data (ODbL 1.0). Aerial
images, parcels and building outlines come from the German states' open
services (dl-de/zero-2-0, dl-de/by-2-0 or CC BY 4.0; each tile layer keeps
its attribution on the map), the overview map from basemap.de
(© GeoBasis-DE / BKG, CC BY 4.0), the postcode outlines from OpenStreetMap
(ODbL 1.0). Hail figures are screening estimates with uncalibrated values,
as in the app.

## Recording again

After a change to the interface that needs new answers, or to refresh the
data:

1. Build the app (`npm run build`) and start it on an empty profile with the
   detection model, Esri unreachable (so every site is counted on the open
   state orthophoto) and a debugging port:

   ```bash
   DRM_E2E_USER_DATA=<profile> DRM_E2E_HIDDEN=1 \
     node_modules/.bin/electron out/main/index.cjs --remote-debugging-port=9431 \
     "--host-resolver-rules=MAP *.arcgisonline.com ~NOTFOUND, MAP *.arcgis.com ~NOTFOUND"
   ```

   Import the sample with ten sites as existing business and let the
   analysis finish. Add no AI key.

2. Start the demo's dev server (`npm run demo:dev`) and the recorder
   (`npm run demo:record`; `DRM_DEMO_CHANNEL=chrome` uses an installed
   Chrome). The recorder opens the whole app in recording mode
   (`?record=1`), forwards every bridge call to the app and stores answers
   and tiles in `src/demo/data/` (ignored by git).

3. Drive the recording page (debugging port 9432) through the views the
   scenes need: each sample site on the map, and each site's detail dialog
   with every tab. Do not edit files in `src/demo/` meanwhile: the dev
   server would reload the page.

4. `node scripts/record-demo-overview.mjs` adds the overview map
   (basemap.de for Germany at zoom 5–9, and zoom 10–15 around each site,
   where the app would still show Esri imagery).

5. List what the scenes use: `rm -f src/demo/data/keep.json`,
   `npm run demo:pack`, then, with the dev server running,
   `node scripts/collect-demo.mjs`. It opens every scene, selects each
   site by its marker and by its row, and writes
   `src/demo/data/keep.json`.

6. `npm run demo:pack` writes `public/` with only those files;
   `npm run build:demo` builds the demo into `website/public/demo/`, where
   the site build picks it up. With the site built and served,
   `website/scripts/capture-screenshots.cjs` re-shoots the pictures shown
   while a scene loads. The sample sites are named in
   `scripts/pack-demo.mjs` (`SITES`).
