# Data protection template

> **Template, not legal advice.** This page helps an organisation that
> deploys Dealership Risk Mapping to write its own record of processing
> activities and data protection impact assessment. It describes what the
> software does as of December 2026. It does not say whether a particular
> use is lawful. Check every entry against your own deployment, your
> contracts with the service providers and the providers' current terms,
> and have it reviewed by your data protection officer or counsel.

Terms: GDPR = EU General Data Protection Regulation (Regulation (EU)
2016/679); FADP = Swiss Federal Act on Data Protection (revised, in force
since 1 September 2023, with the Data Protection Ordinance, DPO). Where the
two use different words, both are given (GDPR / FADP).

## Roles

- **Controller** (GDPR) / **controller** (FADP, "Verantwortlicher"): the
  organisation that deploys the app and decides what portfolios are
  imported and which services are used.
- **The maintainer** of the open-source project operates no service, receives
  no data and is not a processor. There is no telemetry, no account and no
  server.
- **External services** (geocoders, imagery, AI providers, …) receive
  requests directly from the user's machine. Whether a service is a
  processor, a separate controller or simply a public data source depends on
  your contract with it. Public open-data services used without a contract
  (Nominatim, Photon, Overpass, state geoportals, DWD) have no data
  processing agreement; prefer own instances where personal data is sent
  (policy keys `geocoding.nominatimUrl`, `geocoding.photonUrl`,
  [admin guide](admin-guide.md#policy-file)).

## Record of processing activities (template)

Art. 30 GDPR / Art. 12 FADP. Fill in the bracketed parts.

| Field                                                  | Entry                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name of the processing                                 | Hail-risk screening of car dealership portfolios with Dealership Risk Mapping                                                                                                                                                                                                                                                                                                                   |
| Controller, contact, DPO                               | [organisation, address, contact, data protection officer / FADP advisor]                                                                                                                                                                                                                                                                                                                        |
| Purposes                                               | Screening estimate of hail exposure and expected annual loss of dealership locations for [underwriting preparation / portfolio review]; the results are screening estimates, not underwriting, pricing, engineering or legal decisions                                                                                                                                                          |
| Data subjects                                          | Mostly legal entities (dealerships). Natural persons where a dealership is a sole trader or a name contains a person's name; contact persons and sales partners if they are imported; employees who use the app (user account on the machine, AI record book)                                                                                                                                   |
| Categories of personal data                            | Business name and address of the dealership (can identify a sole trader); location coordinates; aerial images of the lot (may show vehicles and, rarely, people, at 10–60 cm resolution); optional fields of the import (group, sales partner, notes, contract values); e-mail address and replies of the dealership, if entered; chat texts and AI prompts; app log (names analysed locations) |
| Special categories (Art. 9 GDPR / sensitive data FADP) | None intended. Do not import them. Free-text notes are a risk: instruct users                                                                                                                                                                                                                                                                                                                   |
| Recipients                                             | See [recipients per service](#recipients-per-service). No recipient at the maintainer                                                                                                                                                                                                                                                                                                           |
| Third-country transfers                                | See [third-country transfers](#third-country-transfers)                                                                                                                                                                                                                                                                                                                                         |
| Retention                                              | See [retention per store](#retention-per-store)                                                                                                                                                                                                                                                                                                                                                 |
| Technical and organisational measures                  | See [technical measures](#technical-and-organisational-measures)                                                                                                                                                                                                                                                                                                                                |
| Legal basis (GDPR)                                     | [e.g. Art. 6(1)(f) legitimate interest in risk assessment of (prospective) policyholders; Art. 6(1)(b) where pre-contractual]                                                                                                                                                                                                                                                                   |

## Recipients per service

From [PRIVACY.md](../PRIVACY.md#data-sent-to-third-parties); hosts as used by
the code. "On request" means only when the user starts that feature. The
operator's seat is given where it is generally known; **verify it** and the
current terms before relying on it.

| Service (host)                                                                                                                                                                                                                         | When                                                                                                                                             | Data sent                                                                                                                                                       | Operator, seat (verify)                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Nominatim (`nominatim.openstreetmap.org`, or own instance)                                                                                                                                                                             | Analysis, geocoding                                                                                                                              | Address; for addresses without a house-level hit also the dealership name                                                                                       | OpenStreetMap Foundation, UK                              |
| Photon (`photon.komoot.io`, or own instance)                                                                                                                                                                                           | Search while typing (after 3 characters, 300 ms pause)                                                                                           | Search text, approximate map position                                                                                                                           | komoot GmbH, Germany                                      |
| State address and cadastre services (ALKIS, e.g. `owsproxy.lgl-bw.de`, `geoservices.bayern.de`)                                                                                                                                        | Analysis                                                                                                                                         | Street, house number, area; bounding boxes                                                                                                                      | German state surveying offices                            |
| Overpass API (`overpass-api.de`, `overpass.kumi.systems`, `overpass.private.coffee`, own server)                                                                                                                                       | Analysis                                                                                                                                         | Bounding box or coordinates                                                                                                                                     | Various operators, Germany/EU                             |
| BKG basemap.de (`sgx.geodatenzentrum.de`)                                                                                                                                                                                              | Analysis, map                                                                                                                                    | Tile numbers                                                                                                                                                    | Federal Agency for Cartography and Geodesy, Germany       |
| Esri World Imagery and Wayback (`server.arcgisonline.com`, `services.arcgisonline.com`, `wayback.maptiles.arcgis.com`, `metadata.maptiles.arcgis.com`; the version list from `s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/`) | Map, analysis, image history                                                                                                                     | Tile coordinates around the location; the version list without a location                                                                                       | Esri Inc., USA                                            |
| State orthophoto services, in Nordrhein-Westfalen and Bayern also the archive of earlier flights                                                                                                                                       | Map, analysis, image series                                                                                                                      | Tile coordinates                                                                                                                                                | German state surveying offices                            |
| State height-model services (Nordrhein-Westfalen, Hessen, Berlin and Brandenburg)                                                                                                                                                      | Analysis (canopies in the roof mask)                                                                                                             | Bounding box around the lot                                                                                                                                     | German state surveying offices                            |
| OpenStreetMap and OpenTopoMap tiles                                                                                                                                                                                                    | Map                                                                                                                                              | Tile coordinates of the visible map                                                                                                                             | OSMF (UK); OpenTopoMap (Germany)                          |
| Open-Meteo (`historical-forecast-api.open-meteo.com`, customer API `customer-historical-forecast-api.open-meteo.com`)                                                                                                                  | Analysis of sites without a postcode hail zone, unless switched off                                                                              | Coordinates; with the customer API the API key                                                                                                                  | Open-Meteo [verify seat and terms]                        |
| Licensed hail provider (the HTTPS address the user enters)                                                                                                                                                                             | Analysis, only if set up as the hail source                                                                                                      | Coordinates; the key for that address                                                                                                                           | The contracted provider or the organisation's own service |
| Deutscher Wetterdienst (`opendata.dwd.de`)                                                                                                                                                                                             | Hail history, radar cells (background)                                                                                                           | File requests; no coordinates or addresses                                                                                                                      | DWD, Germany                                              |
| Overture Maps (`stac.overturemaps.org`, AWS S3 `us-west-2`)                                                                                                                                                                            | Dealer directory download, daily release check                                                                                                   | Range requests; no search text or portfolio data                                                                                                                | Overture Maps Foundation; AWS, USA                        |
| AI provider (`api.openai.com`, `api.anthropic.com`, `generativelanguage.googleapis.com`, a custom URL, or a local runtime)                                                                                                             | Optional AI features, on request                                                                                                                 | Portfolio figures and location details (name, postcode and town, group, sales partner), chat text, for some features the aerial image; never underwriting notes | OpenAI (USA), Anthropic (USA), or your provider           |
| Decision engines (`generativelanguage.googleapis.com`, `api.typesafe.ai`, local Ollama)                                                                                                                                                | Site questions, on request                                                                                                                       | Aerial image of the lot with the boundary; no name or address                                                                                                   | Google (USA); TypeSafe [verify]; local: none              |
| External MCP servers                                                                                                                                                                                                                   | If the user connects one                                                                                                                         | Arguments derived from chat questions; a token                                                                                                                  | Whoever runs the server                                   |
| Hugging Face (`huggingface.co`)                                                                                                                                                                                                        | Model search, on request                                                                                                                         | Search terms                                                                                                                                                    | Hugging Face Inc., USA/France                             |
| GitHub (`api.github.com`, `github.com`)                                                                                                                                                                                                | Update check (can be switched off), model download, postcode outlines for the hail zone layer (once, from the release of `yetzt/postleitzahlen`) | App version in the user agent                                                                                                                                   | GitHub Inc. (Microsoft), USA                              |

Every service also receives the machine's (or the proxy's) IP address and
the user agent `DealershipRiskMapping-Desktop/<version>`.

## Third-country transfers

Services in the USA (Esri, GitHub, AWS for Overture and for Esri's version list, OpenAI,
Anthropic, Google, Hugging Face) receive at least IP addresses and, for the
AI providers, portfolio content. For each:

- GDPR: is the recipient certified under the EU–US Data Privacy Framework,
  or are Standard Contractual Clauses with a transfer impact assessment in
  place? Public tile services used without a contract usually have neither;
  assess whether the data sent (tile coordinates around a business address)
  is personal data in your case.
- FADP: the USA is on the Federal Council's list of countries with adequate
  protection only for companies certified under the Swiss–US Data Privacy
  Framework; otherwise contractual safeguards are needed (Art. 16 FADP).
- The UK (OpenStreetMap Foundation) has an EU adequacy decision and is on
  the Swiss list of adequate countries.

Options that avoid transfers: switch AI off or restrict it to a local
runtime or an EU endpoint (`ai.mode`), use own geocoder instances, switch
Open-Meteo off, switch update checks off (`updateChecks: false`), and use
state orthophotos instead of Esri where they cover the area.

## Retention per store

| Store                                            | Content                                                                                                             | Retention                                                                                        | Deletion                                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `dealership-risk.db`: portfolios                 | Imported rows, analysis results, notes; e-mail address and pasted replies of dealerships; runs and proposed changes | Until the user deletes the portfolio                                                             | Delete the portfolio; "Delete all data"                                                                  |
| `dealership-risk.db`: chats, dashboards          | Chat texts, AI answers                                                                                              | Until deleted                                                                                    | Delete in the app; "Delete all data"                                                                     |
| `dealership-risk.db`: AI record book             | Every prompt sent to an AI provider and the answer; tool calls (MCP)                                                | Newest 5 000 entries (adjustable, optional maximum age) or until cleared; can be switched off    | Settings → AI → clear; "Delete all data"                                                                 |
| `dealership-risk.db`: settings, encrypted keys   | Settings, API keys (OS keychain encryption)                                                                         | Until changed                                                                                    | Remove the key; "Delete all data"                                                                        |
| `dealership-risk.db.backup-*`                    | Copies before schema updates and restores                                                                           | Newest three; a restore copy rotates with them                                                   | "Delete all data"; manual                                                                                |
| `dealership-risk-cache.db`: geocoding            | Addresses, dealership names and geocoder answers                                                                    | 30 days, or `geocoding.cacheDays` (1–30); empty answers 1 day; older entries removed at start-up | Settings → Data → "Geocoding-Cache leeren"; "Delete all data". Deleting a portfolio does not remove them |
| `dealership-risk-cache.db`: other answers, tiles | Cadastre, OSM, weather answers; imagery tiles                                                                       | Hours to 30 days per source; tiles pruned by age and size                                        | "Delete all data"; delete the file while the app is closed                                               |
| `site-question-examples/`                        | Aerial images chosen as examples, with name and position of the location                                            | Until removed or replaced                                                                        | Settings → AI → site questions; "Delete all data"                                                        |
| `logs/main.log`, `main.1.log`                    | App events; names of analysed locations; keys masked                                                                | Rotated at 2 MB, two files                                                                       | "Delete all data"                                                                                        |
| User-made backups and exports                    | Whatever the user saved                                                                                             | Outside the app's control                                                                        | Your file retention rules                                                                                |
| External services                                | Requests as listed above                                                                                            | Per the provider's terms                                                                         | Per the provider                                                                                         |

**Delete all data** (Settings → General → App & support) removes everything
above in the data folder except the downloaded detection model, at the next
start.

## Data subject rights

The app has no export per data subject. To answer an access or erasure
request, search the portfolios for the dealership or person, export or
delete the rows, clear the geocoding cache, and, if the
AI record book is on, review or clear it. Requests already sent to external
services must be addressed to those services.

## Technical and organisational measures

What the software provides:

- Local processing only; no maintainer backend, no telemetry. The bundled
  ONNX Runtime has its own telemetry to Microsoft, on by default; the app
  starts it with `ORT_DISABLE_TELEMETRY=1`. Version 0.7.0 did not yet do so
  and connects to `*.events.data.microsoft.com` when the model loads.
- Electron security baseline: sandboxed renderer, context isolation, no
  Node integration, validated IPC, restricted navigation, CSP; release
  checksums, SBOM and build-provenance attestations (builds are not
  code-signed yet).
- API keys encrypted with the OS keychain (Electron `safeStorage`); on Linux
  without a keyring keys are refused rather than stored weakly.
- Data files readable by the owner only (macOS, Linux).
- Log masking of keys, tokens and URL credentials.
- Every AI request recorded locally (can be switched off); AI optional, the
  app works fully without it.
- Machine-wide policy to restrict AI, gateway, environment keys, update
  checks, geocoders, Open-Meteo and the geocoding retention
  ([admin guide](admin-guide.md#policy-file)).
- In-app backup and restore; delete-all function.

What the organisation must add:

- Full-disk encryption (BitLocker, FileVault): the database itself is not
  encrypted by the app.
- Access control to the machine and the user account; screen lock.
- A policy file that fits your risk assessment, with admin-only write access.
- Contracts (DPA, SCC) with the AI provider and any paid service.
- Rules for what may be imported (no special categories, no unnecessary
  personal data in notes) and for handling exports and backups.

## What a DPIA should cover

Art. 35 GDPR / Art. 22 FADP. A DPIA is likely needed if AI features are
used with portfolio data or if many sole traders are screened. Cover at
least:

1. Description: purposes, data categories, data flow per service (table
   above), the policy in force.
2. Necessity and proportionality: which services are needed; whether names
   must go to geocoders and AI providers; retention settings.
3. Risks for data subjects: disclosure through third-country services,
   profiling of sole traders, aerial images, inaccurate screening results
   being treated as decisions, a lost or stolen laptop, backups on shares.
4. Measures: the policy keys, own geocoders, AI off or local, full-disk
   encryption, user instructions, the screening disclaimer
   ([risk model](risk-model.md)).
5. Residual risk and sign-off by the DPO / data protection advisor;
   consultation of the supervisory authority (GDPR) or the FDPIC (FADP)
   where high risk remains.
