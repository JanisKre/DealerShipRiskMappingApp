# Privacy policy

Dealership Risk Mapping is a local, single-user desktop application. It has no
backend operated by the maintainer, no user accounts, no analytics and no
telemetry. The maintainer does not receive any of your data.

## Data stored on your machine

Dealership lists, analysis results, imagery captures, the API cache and
settings are stored in the application's `userData` directory:
`dealership-risk.db` holds portfolios, chats, dashboards, settings and the
dealer directory, `dealership-risk-cache.db` the API answers and aerial
imagery tiles. API keys are encrypted with the operating system's keychain
through Electron `safeStorage`. Before a database update the app keeps a
copy of `dealership-risk.db` (the last three, without the cache). Backups
you make under **Settings → Data → Datensicherung** go where you save them
and contain the same data as the database (keys stay encrypted for this
user on this computer).

The API cache keeps geocoding answers for up to 30 days (an administrator
can set 1–30 days in the [policy file](./docs/admin-guide.md#policy-file)),
keyed by the address (and, where it was sent, the dealership name); older
answers are removed at start-up. Deleting a portfolio does not remove them;
**Settings → Data → Datensicherung → Geocoding-Cache leeren** and **Delete
all data** do.

The database itself is **not encrypted** by the app. Anyone who can read your
user account's files can read your portfolios, so keep full-disk encryption
switched on (FileVault on macOS, BitLocker or Device Encryption on Windows),
as most company devices require anyway.

A log file (`userData/logs/main.log`, rotated at 2 MB, at most two files)
records app events and errors for troubleshooting. API keys, tokens and
credentials in URLs are masked before a line is written. The log never leaves
your machine on its own: **Settings → General → App & support → Export
diagnostics** saves it, together with version numbers, your settings (without
API keys) and record counts, to a file you choose. Portfolios are not
included, but the log names the locations of analyses you ran. Review the file
before you pass it on.

**Settings → General → App & support → Delete all data** removes the
database (portfolios, chats, dashboards, settings, API keys, dealer
directory) with its backups, the cache database (API answers, imagery
tiles), cached map data, the log files and the
browser storage, then restarts the app. Only the downloaded vehicle detection
model is kept, because it contains no user data. Deleting the `userData`
directory by hand has the same effect.

## Data sent to third parties

The app contacts external services only to perform the analysis you start.
Depending on the feature, a request can contain coordinates, addresses or
dealership names, and image tiles or captured images of a location. Those
services receive your IP address and are governed by their own privacy
policies.

| Purpose                                                                                                                                                 | Services                                                                                                                                                                                                                                                                                                                        | Data sent                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Geocoding                                                                                                                                               | Nominatim (OpenStreetMap), Photon (Komoot), or your organisation's own instances set in the policy file; state address services (ALKIS)                                                                                                                                                                                         | Address or search text; with an address that finds no building or house number, also the dealership name with the address (Nominatim). Photon receives the search text while you type (from 3 characters, after a 300 ms pause, answers cached), with the approximate map position; the state address services receive street, house number and area |
| Lot boundaries and buildings                                                                                                                            | Overpass API, state cadastre (ALKIS) services (in Baden-Württemberg also its address-point and land-use layers), the building tiles of basemap.de (BKG, sgx.geodatenzentrum.de), LoD2 building tiles, the land-use map and the parcel map (WMS) of the Bayerische Vermessungsverwaltung (bayernwolke.de, geoservices.bayern.de) | Bounding box or coordinates; for the Bayern building tiles only the name of the 2 km tile, for the basemap.de building tiles only the numbers of the tiles of about 800 m                                                                                                                                                                            |
| Aerial and satellite imagery                                                                                                                            | Esri World Imagery, state orthophoto services, NASA HLS                                                                                                                                                                                                                                                                         | Tile coordinates and image requests around a location                                                                                                                                                                                                                                                                                                |
| Basemaps and parcel overlay                                                                                                                             | Esri, OpenStreetMap, OpenTopoMap, basemap.de (BKG), state cadastre (ALKIS) map services                                                                                                                                                                                                                                         | Tile coordinates or bounding boxes of the visible map                                                                                                                                                                                                                                                                                                |
| Weather and hazard inputs (can be switched off)                                                                                                         | Open-Meteo (historical forecast archive; with a key the commercial customer API)                                                                                                                                                                                                                                                | Coordinates, only for sites without a postcode hail zone or provider value; with the customer API also your key                                                                                                                                                                                                                                      |
| Hail history (context only)                                                                                                                             | Deutscher Wetterdienst open data (`opendata.dwd.de`)                                                                                                                                                                                                                                                                            | Requests for the station list and the files of the nearest stations; no coordinates or addresses                                                                                                                                                                                                                                                     |
| Historic storm days (on request)                                                                                                                        | Deutscher Wetterdienst open data (`opendata.dwd.de/climate_environment/CDC/grids_germany/5_minutes/radolan/reproc`)                                                                                                                                                                                                             | Range requests for the month archive and the chosen day; the date is in the request, no coordinates or addresses                                                                                                                                                                                                                                     |
| Radar hail cells (context only)                                                                                                                         | Deutscher Wetterdienst open data (`opendata.dwd.de/weather/radar/konrad3d`)                                                                                                                                                                                                                                                     | Requests for the Germany-wide files of the last 48 hours, in the background every 30 minutes while the app runs; no coordinates or addresses (the comparison with your locations and the hail event replay run locally)                                                                                                                              |
| Dealer directory (when downloaded; afterwards a release check at most once a day in the background)                                                     | Overture Maps (STAC catalogue, public S3 bucket)                                                                                                                                                                                                                                                                                | Range requests for the places files and the catalogue check; no search text or portfolio data                                                                                                                                                                                                                                                        |
| AI chat and memo (optional)                                                                                                                             | Anthropic, OpenAI or a custom provider URL you configure                                                                                                                                                                                                                                                                        | Portfolio figures and location details (name, postcode and town, group, sales partner); never underwriting notes; your own API key                                                                                                                                                                                                                   |
| Optional AI features (review order, change summary, chat lookups, portfolio questions, column suggestion, scenario draft, dealer questions, comparison) | The same AI provider                                                                                                                                                                                                                                                                                                            | Only what each feature lists in [docs/ai-features.md](./docs/ai-features.md); for the import only column names and type hints, never cell values; never underwriting notes                                                                                                                                                                           |
| Aerial image check and boundary opinion (optional, on request)                                                                                          | The same AI provider                                                                                                                                                                                                                                                                                                            | The aerial image of the lot with the boundary drawn on it; no name, no address                                                                                                                                                                                                                                                                       |
| Site questions (optional, on request or for all locations from the dashboard menu)                                                                      | The engine chosen in Settings → AI → "Standort-Fragen am Luftbild": OpenAI or Google Decisions API, a SystemOne server (TypeSafe Jev, or one on this computer), a local Ollama, or the AI provider above                                                                                                                        | The aerial image of the lot with the boundary drawn on it and the fixed questions; no name, no address. With Ollama or a server on this computer nothing leaves the computer                                                                                                                                                                         |
| Dealership reply (optional, on request)                                                                                                                 | The same AI provider                                                                                                                                                                                                                                                                                                            | The questions asked and the reply text you paste                                                                                                                                                                                                                                                                                                     |
| External MCP servers (only if you connect one)                                                                                                          | The server address you enter                                                                                                                                                                                                                                                                                                    | Arguments the AI derives from your chat question; a token you store for that server                                                                                                                                                                                                                                                                  |
| Access for other AI tools (off by default; operating the app is a second switch, also off)                                                              | Programs on this computer that hold the token                                                                                                                                                                                                                                                                                   | Location names, postcode and town, hail zone, vehicle counts, EAL, exposure and source details; never notes, street addresses, coordinates or lot boundaries. A connected tool may pass this on to its own AI model                                                                                                                                  |
| Detection model lookup (optional)                                                                                                                       | Hugging Face                                                                                                                                                                                                                                                                                                                    | Model search queries                                                                                                                                                                                                                                                                                                                                 |
| Update check (can be switched off), model download                                                                                                      | GitHub (`api.github.com`, `github.com`, release downloads)                                                                                                                                                                                                                                                                      | The app version in the user agent; nothing about your portfolios                                                                                                                                                                                                                                                                                     |

Address repair at import (optional, on request): for rows the geocoder did
not find and the fixed repair rules could not fix, the address text of
those rows (no name, no other column) goes to the AI provider. A model on
this computer is asked directly; a cloud provider only after a tick in the
import preview that names its host and holds for that import only. The
corrected addresses go to the geocoder like any other address.

The complete list of imagery sources is in
[docs/imagery-sources.md](./docs/imagery-sources.md). AI memos and the
optional AI features are only used when you configure a provider and request
them; nothing is sent to an AI provider otherwise, and the app works fully
without one. Every request to an AI provider is recorded locally in the AI
record book (Settings → AI), with the text that was sent; you can export,
clear or switch off that record. Packaged builds ask GitHub for a newer release at
start-up and once a day; switch this off under **Settings → General → App &
support**, or machine-wide with the policy file, if your organisation rolls
out versions itself; the detection model
is downloaded from the same release page only when you install it. Do not
import confidential customer data unless you are allowed to share it with the
services above.

Organisations that deploy the app can restrict these services machine-wide
(AI off or local only, own geocoders, Open-Meteo off, no update checks) with
a policy file; see the [administrator guide](./docs/admin-guide.md) and the
[data protection template](./docs/data-protection.md).

## Contact

Questions about this policy: open an issue at
<https://github.com/JanisKre/DealerShipRiskMappingApp/issues>. Security reports
follow [SECURITY.md](./SECURITY.md).
