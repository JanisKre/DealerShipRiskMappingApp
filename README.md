# Dealership Risk Mapping

Desktop app for screening the hail risk of car dealership portfolios. It runs
locally for a single user and is open source (AGPL-3.0).

[![Release](https://img.shields.io/github/v/release/JanisKre/DealerShipRiskMappingApp?label=release&color=2563eb)](https://github.com/JanisKre/DealerShipRiskMappingApp/releases/latest)
[![License](https://img.shields.io/badge/license-AGPL--3.0-2563eb)](./LICENSE)

[Homepage](https://janiskre.github.io/DealerShipRiskMappingApp/) |
[Docs](https://janiskre.github.io/DealerShipRiskMappingApp/docs/) |
[Releases](https://github.com/JanisKre/DealerShipRiskMappingApp/releases)

## Download

- [macOS, Apple Silicon](https://github.com/JanisKre/DealerShipRiskMappingApp/releases/latest/download/dealership-risk-desktop-mac-arm64.dmg)
- [Windows x64](https://github.com/JanisKre/DealerShipRiskMappingApp/releases/latest/download/dealership-risk-desktop-win-x64.exe)

Intel Macs are not supported. The `mac-x64` files of v0.8.0 and v0.8.1 lack
native modules for Intel and most likely do not start; later releases have none.

The builds are not code-signed yet, so check the file before you open it. This
compares it with the checksum in the release and must print `OK`:

```bash
cd ~/Downloads
curl -fLO https://github.com/JanisKre/DealerShipRiskMappingApp/releases/latest/download/SHA256SUMS-macos-latest.txt
shasum -a 256 -c SHA256SUMS-macos-latest.txt --ignore-missing
```

On Windows, compare the output of
`Get-FileHash dealership-risk-desktop-win-x64.exe` (PowerShell) with
[SHA256SUMS-windows-2022.txt](https://github.com/JanisKre/DealerShipRiskMappingApp/releases/latest/download/SHA256SUMS-windows-2022.txt).
With the GitHub CLI you can also check that this repository's release workflow
built the file: `gh attestation verify <file> --repo JanisKre/DealerShipRiskMappingApp`.
If a check fails, do not open the file.

On macOS the app is reported as damaged. Move it to Applications and, only
after the check, clear the quarantine flag:

```bash
xattr -cr "/Applications/Dealership Risk Mapping.app"
```

On Windows, SmartScreen warns about an unknown publisher. Click "More info",
then "Run anyway". For Linux, build an AppImage from source with `npm run dist`.

For managed rollouts there are per-machine installers: a Windows MSI
(`dealership-risk-desktop-win-x64.msi`) and a macOS package
(`dealership-risk-desktop-mac-arm64.pkg`, Apple Silicon only) on the
[releases page](https://github.com/JanisKre/DealerShipRiskMappingApp/releases),
from the first release after December 2026. The
[administrator guide](./docs/admin-guide.md) covers silent installation,
in-house signing, the machine-wide policy file (AI, update checks,
geocoders, Open-Meteo), proxies, backup, rollback and data locations; the
[data protection template](./docs/data-protection.md) helps with the record
of processing and a DPIA.

## What it does

You import a list of dealership addresses. The app finds each lot, counts the
vehicles on aerial imagery and scores the hail exposure.

- Import CSV, TSV or Excel files, or single addresses. Geocoding uses
  Nominatim, Photon and official house coordinates where a state publishes
  them.
- Lot boundaries come from cadastral parcels (ALKIS), the outline of the
  detected vehicles, OpenStreetMap or a fallback shape. Each boundary has a
  confidence and review reasons and can be corrected by hand: tap parcels
  in or out, add a further address of the site, or drag the corner points
  ([docs/boundary-editing.md](docs/boundary-editing.md)).
- Vehicles are counted with a YOLO model on aerial tiles.
- The hail score is based on the app's own postcode hail zones, a licensed
  provider or an Open-Meteo CAPE proxy. The app also estimates the expected annual loss and
  shows observed hail days from DWD.
- Hail simulation: generate storms over Germany or aimed at the portfolio
  and change their strength, direction, speed and duration on the map,
  search for the least favorable straight track, draw a track, or replay
  historic storm days since 2001 (DWD radar climatology) and the live radar
  archive; the map shows which dealerships each storm reaches, for a stress
  test.
- A dashboard with KPIs, charts, a location table and portfolio comparison.
- Optional AI memos and portfolio chat via Ollama, LM Studio, llama.cpp,
  OpenAI, Claude, Gemini or a custom endpoint.
- Data stays in a local SQLite database. Export to PDF, Excel, CSV or a `.drm`
  portfolio file, which a colleague can open or merge into their own
  portfolio. The UI is available in German, English and French.

The results are screening estimates, not an engineering, legal or insurance
assessment. Sources and limitations are described in the
[risk model](./docs/risk-model.md).

## Sample data

The [German car dealership dataset](./datasets/README.md) in `datasets/`
contains 500 dealership locations from OpenStreetMap, with subsets of 250,
100, 50 and 10. The CSV files ship with the app: with an empty portfolio,
"No portfolio at hand?" in the location list imports one of them. They
also import like any other file; for a first test use
[`car_dealerships_germany_10.csv`](./datasets/data/car_dealerships_germany_10.csv).
They contain no insurance terms such as insured value or deductible.
Data: OpenStreetMap contributors, ODbL 1.0.

## Development

Requires Node.js 22 or newer. Run from `desktop-app/`:

```bash
npm ci
npm run rebuild   # rebuild native modules for Electron
npm run dev
```

Other scripts: `typecheck`, `lint`, `test`, `test:coverage`, `build`,
`smoke`, `test:e2e`, `pack` and `dist`.

To run the latest `main` locally, `npm run update:local` (or
`scripts/update-local-app.sh` from any worktree) fast-forwards the main
checkout, reinstalls dependencies only when `package-lock.json` changed, and
builds. `npm run update:local -- --start` also launches the built app,
`-- --restart` quits a running one first. It stops without changing anything
when the main checkout has uncommitted changes or is not on `main`.

The vehicle detection model (`dealer_vehicles`, YOLO11s-OBB fine-tuned on
dealership orthophotos, about 39 MB, AGPL-3.0 weights) is not part of the
repository. It is published on
[Hugging Face](https://huggingface.co/JanisKre/dealer-vehicles-obb) and as a
GitHub release. Release installers bundle it; in a development build the
setup wizard downloads the same file and checks its SHA-256. The wizard also
offers YOLO26s-OBB, a general aerial model, as an alternative. An own model
(ONNX file with its manifest) can be loaded in Settings → Vehicle detection;
its counts are marked as not verified. Without a model the app estimates
vehicle counts from the lot area. See
[docs/detection-benchmark.md](./docs/detection-benchmark.md#shipped-model-december-2026)
and [training/](./training/README.md) for how the model is trained.

The app is built with Electron, React, TypeScript, SQLite (better-sqlite3), Leaflet and onnxruntime-node. See [ARCHITECTURE.md](./ARCHITECTURE.md)
for the structure and the security model.

## Security

The renderer runs with context isolation and sandboxing and reaches the main
process only through typed IPC channels that are validated with Zod. API keys
are stored encrypted in the OS keychain. Network requests use the system proxy
and certificate store. To report a vulnerability, see [SECURITY.md](./SECURITY.md).

## Code signing policy

Windows releases are being set up for signing with a certificate issued to the
SignPath Foundation. Until that is approved, Windows builds are unsigned. Free
code signing provided by [SignPath.io](https://signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

- Only binaries built from this repository by the tag-driven
  [release workflow](./.github/workflows/release.yml) on GitHub-hosted runners
  are submitted for signing.
- The maintainer, [JanisKre](https://github.com/JanisKre), is
  committer, reviewer and approver. Signing requests are approved manually.
- Every account that can trigger or approve a signing request uses
  multi-factor authentication.
- Releases include SHA-256 checksums, a CycloneDX SBOM and build provenance
  attestations.
- macOS builds are not signed or notarized yet.

## Privacy

There is no telemetry and the maintainer receives no data. The app contacts
map, imagery, weather and AI services only for analyses you start. The local
database is not encrypted by the app, so keep full-disk encryption on. Details
in [PRIVACY.md](./PRIVACY.md).

## More documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md)
- [Administrator guide](./docs/admin-guide.md)
- [Data protection template](./docs/data-protection.md)
- [CONTRIBUTING.md](./CONTRIBUTING.md)
- [CHANGELOG.md](./CHANGELOG.md)
- [desktop-app/README.md](./desktop-app/README.md)
- [Accessibility](./docs/accessibility.md)
- [Support](./.github/SUPPORT.md)
- [Code of conduct](./CODE_OF_CONDUCT.md)

## License

Copyright (C) 2026 JanisKre.

Dealership Risk Mapping is free software: you can redistribute it and/or
modify it under the terms of the
[GNU Affero General Public License, version 3](./LICENSE) (AGPL-3.0-only), as
published by the Free Software Foundation. It is distributed in the hope that
it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty
of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. If you pass on the app
or a changed version, pass on its source under the same licence.

Third-party components keep their own licences:

- npm dependencies: `npm run build` writes their licence texts to
  `desktop-app/out/licenses/THIRD_PARTY_NOTICES.txt`, and packaged builds ship
  them in `resources/licenses/`. The attribution of the data behind the bundled
  vehicle model is in `VEHICLE_MODEL_NOTICE.txt` in the same folder.
- Vehicle detection model: the weights are AGPL-3.0 and not part of this
  repository. The data behind them differs by model version (for example DOTA and,
  up to 2026-11-19, DLR 3K Munich) and is partly released for research only;
  check its terms before bundling the model or using it
  commercially. See [training/README.md](./training/README.md#licences).
- Sample datasets: the files in `datasets/data/` are OpenStreetMap data under
  ODbL 1.0, not AGPL; see [datasets/LICENSE](./datasets/LICENSE).
- Data: OpenStreetMap (ODbL 1.0), Overture Maps (CDLA Permissive 2.0,
  Foursquare places Apache 2.0) and the state orthophoto services
  (dl-de/by-2-0, dl-de/zero-2-0, CC BY 4.0). The app shows the required
  attribution; see [imagery sources](./docs/imagery-sources.md) and
  [dealer directory](./docs/dealer-directory.md).
