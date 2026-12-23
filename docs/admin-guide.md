# Administrator guide

For IT teams that roll Dealership Risk Mapping out to several machines. The
app is a local, single-user desktop program: there is no server, no account
and no telemetry. Everything below happens on the user's machine.

Related: [PRIVACY.md](../PRIVACY.md) (what goes where),
[data protection template](data-protection.md),
[SECURITY.md](../SECURITY.md) (security model, reporting).

## Installation

Release files are on the
[releases page](https://github.com/JanisKre/DealerShipRiskMappingApp/releases).
Each release carries `SHA256SUMS-<platform>.txt`, a CycloneDX SBOM and a
GitHub build-provenance attestation. Check a file before you deploy it:

```bash
shasum -a 256 -c SHA256SUMS-windows-2022.txt --ignore-missing
gh attestation verify dealership-risk-desktop-win-x64.msi \
  --repo JanisKre/DealerShipRiskMappingApp \
  --signer-workflow JanisKre/DealerShipRiskMappingApp/.github/workflows/release.yml \
  --source-ref refs/tags/v0.8.2 \
  --deny-self-hosted-runners
gh release verify-asset v0.8.2 dealership-risk-desktop-win-x64.msi \
  --repo JanisKre/DealerShipRiskMappingApp
```

Use the tag of the release you downloaded in both commands. The first shows
which workflow and tag the installer was built from, the second that it is
one of the files locked in that release. Release tags can only be created by
the maintainer and never moved.

| Platform | File                                         | Scope                         | Use for                                        |
| -------- | -------------------------------------------- | ----------------------------- | ---------------------------------------------- |
| Windows  | `dealership-risk-desktop-win-x64.msi`        | per machine                   | Software distribution (Intune, SCCM/MECM, GPO) |
| Windows  | `dealership-risk-desktop-win-x64.exe` (NSIS) | per user                      | Single installs; updates itself                |
| macOS    | `dealership-risk-desktop-mac-<arch>.pkg`     | per machine (`/Applications`) | MDM (Jamf, Intune, Kandji)                     |
| macOS    | `dealership-risk-desktop-mac-<arch>.dmg`     | drag and drop                 | Single installs                                |
| Linux    | AppImage, built from source (`npm run dist`) | per user                      | Not published as a release file                |

`<arch>` is `arm64` (Apple silicon); Intel Macs are not supported. Do not deploy
the `x64` files of v0.8.0 and v0.8.1: they lack native modules for Intel and
most likely do not start. The MSI and PKG targets were added in December 2026; check that the
release you deploy carries them.

### Windows (MSI)

The MSI installs for all users into `C:\Program Files\Dealership Risk
Mapping` without a dialog (electron-builder `msi` target, `perMachine`,
`oneClick`) and adds a Start-menu entry. Silent install and removal:

```powershell
msiexec /i dealership-risk-desktop-win-x64.msi /qn /norestart /l*v install.log
msiexec /x dealership-risk-desktop-win-x64.msi /qn
```

The upgrade code is derived from the app id
(`io.github.janiskre.dealership-risk-mapping`) and stays the same across
versions, so a newer MSI replaces the older one.

Roll new versions out as MSI. The in-app updater only has the per-user
installer (NSIS), so an app under `C:\Program Files` shows a new version with a
link to the release page and does not install it. **Up to v0.8.2 it does
install it**, as a second copy next to the MSI: set `"updateChecks": false` in
the policy there. With that policy no version asks GitHub at all.

### macOS (PKG)

```bash
sudo installer -pkg dealership-risk-desktop-mac-arm64.pkg -target /
```

An app installed from the PKG belongs to root, so it does not replace
itself: the app offers to download the disk image (DMG) of the new
version, checks it and opens it, and the user drags the app into the
Applications folder, which needs administrator rights. For managed Macs,
set `"updateChecks": false` in the policy and roll updates out through the
MDM. An app the user dragged in from the DMG belongs to that user and
updates itself, see [Updates and rollback](#updates-and-rollback).

### Unsigned builds

Release builds are **not code-signed** yet (Windows signing through the
SignPath Foundation is being set up, macOS builds are neither signed nor
notarised). Effects:

- Windows: SmartScreen warns about an unknown publisher; AppLocker or WDAC
  rules by publisher do not match. Use hash rules, or sign in-house.
- macOS: a DMG download is reported as damaged until the quarantine flag
  is cleared (`xattr -cr "/Applications/Dealership Risk Mapping.app"`).
  Packages installed by `installer` or an MDM carry no quarantine flag.
  Some MDMs (for example Intune for macOS line-of-business apps) accept
  only signed packages.
- Updates inside the app carry the maintainer's own signature instead of a
  code signature: the app installs only a file whose size and SHA-256 the
  maintainer signed. v0.8.2 and older check only that the file is the one in
  the GitHub release.

### Signing in-house

Verify the checksum and attestation first, then sign with your own
certificate.

Windows (MSI; sign the EXE the same way):

```powershell
signtool sign /fd sha256 /tr http://timestamp.example /td sha256 `
  /f company.pfx /p <password> dealership-risk-desktop-win-x64.msi
```

The in-app updater installs only the maintainer's files, so an update would
replace your signed version with the unsigned one. Switch the update check
off by policy (`updateChecks: false`) and roll out new versions yourself.

macOS (app, then package, then notarisation):

```bash
codesign --deep --force --options runtime --timestamp \
  --sign "Developer ID Application: Company (TEAMID)" \
  "/path/to/Dealership Risk Mapping.app"
productsign --sign "Developer ID Installer: Company (TEAMID)" \
  dealership-risk-desktop-mac-arm64.pkg signed.pkg
xcrun notarytool submit signed.pkg --keychain-profile <profile> --wait
xcrun stapler staple signed.pkg
```

Re-signing the app inside an existing PKG means unpacking it
(`pkgutil --expand-full`) and rebuilding it with `pkgbuild`/`productbuild`;
building from the tag with `CSC_LINK` set to your Developer ID certificate
is simpler. The ASAR integrity check (an Electron fuse) survives re-signing:
it compares the archive against a hash in `Info.plist`, not against the
signature.

## Policy file

A machine-wide JSON file fixes settings for every user of the machine. The
app reads it once at start-up and never writes it; a change applies at the
next start. A key that is missing leaves the user's setting in charge. A
policy value beats the user's setting, and the settings page shows the
control as locked ("Von deiner IT festgelegt").

| OS      | Location                                                           |
| ------- | ------------------------------------------------------------------ |
| Windows | `%ProgramData%\Dealership Risk Mapping\policy.json`                |
| macOS   | `/Library/Application Support/Dealership Risk Mapping/policy.json` |
| Linux   | `/etc/dealership-risk-mapping/policy.json`                         |

**Only administrators may be able to write the file.** The policy can point
address data at another geocoder and hand integrated Windows credentials to
listed servers.

- macOS and Linux: the app ignores the file unless it is owned by root and
  not writable by group or others:
  `sudo install -o root -g wheel -m 644 policy.json "/Library/Application Support/Dealership Risk Mapping/policy.json"`
  (Linux: `-g root`).
- Windows: `C:\ProgramData` lets standard users create files in new
  subfolders. Create the folder with inheritance disabled and write access
  for Administrators and SYSTEM only, for example:
  `icacls "%ProgramData%\Dealership Risk Mapping" /inheritance:r /grant:r "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Users:(OI)(CI)RX"`.
  The app cannot check Windows ACLs itself.

A missing file means no policy. A file that cannot be read, is larger than
64 KB, has an untrusted owner (macOS, Linux) or does not match the schema
is ignored **as a whole** and the reason is written to the log
(`Managed policy at … ignored: …`); a typo never applies half a policy.
Unknown keys count as errors. A UTF-8 byte order mark is accepted.

An ignored file means **none** of its restrictions apply until it is fixed.
So that this does not go unnoticed, the settings page shows a warning above
its tabs with the file's path and the reason ("Auf diesem Rechner liegt eine
Richtliniendatei deiner IT, sie ist aber ungültig und wird ignoriert …"),
and the diagnostics export carries the policy's state, path and reason
(`policy`). Check the settings page once after rolling out a policy.

Enter the final address of AI and MCP servers: the app does not follow a
redirect from them (for example from `http:` to `https:`). The key in
`SWISSRE_CATNET_API_KEY` is not bound to an address; it goes to the CatNet
endpoint in the user's settings.

### Keys

| Key                                    | Values                                     | Effect                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                              | `1`                                        | Optional schema version.                                                                                                                                                                                                                                                                                                                                            |
| `updateChecks`                         | `true`, `false`                            | `false`: no automatic and no manual release check against GitHub. `true`: the automatic check stays on.                                                                                                                                                                                                                                                             |
| `ai.mode`                              | `"off"`, `"local-only"`, `"allowed-hosts"` | `off`: no AI request at all (chat, memos, site questions, every optional AI feature). `local-only`: only runtimes on this computer (`localhost`, `127.x`, `::1`); Ollama cloud models are blocked. `allowed-hosts`: this computer and `ai.allowedHosts`. The app works fully without AI. `off` also keeps the agent gateway off unless `agentGateway: true` is set. |
| `ai.allowedHosts`                      | host names, `*.example.com` for subdomains | Hosts AI requests may go to in `allowed-hosts` mode (provider API, Azure endpoint, company proxy; `eu.api.openai.com` for OpenAI in the EU, `ollama.com` for Ollama cloud models). Checked right before every request, after the user's own settings.                                                                                                               |
| `agentGateway`                         | `true`, `false`                            | `false`: the local agent gateway (MCP, A2A, AG-UI for other programs on the machine) cannot be started. Unset: the user decides, except under `ai.mode: "off"`, where the gateway stays off (a connected program may pass the data to its own AI model). `true`: the user may start it even with `ai.mode: "off"`.                                                  |
| `environmentKeys`                      | `true`, `false`                            | `false`: API keys in environment variables (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `LLM_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `TYPESAFE_AI_API_KEY`, `SWISSRE_CATNET_API_KEY`) are ignored; only keys stored in the settings (OS keychain) are used. Default: environment keys are read.                                            |
| `geocoding.nominatimUrl`               | URL                                        | Own Nominatim search endpoint (for example `https://nominatim.corp.example/search`) instead of `nominatim.openstreetmap.org`.                                                                                                                                                                                                                                       |
| `geocoding.photonUrl`                  | URL                                        | Own Photon API endpoint (for example `https://photon.corp.example/api`) instead of `photon.komoot.io`.                                                                                                                                                                                                                                                              |
| `geocoding.cacheDays`                  | 1–30                                       | Days a geocoding answer (address, dealership name) stays in the local cache. Default 30. Older answers are removed at start-up.                                                                                                                                                                                                                                     |
| `openMeteo`                            | `"off"`, `"commercial-only"`, `"allowed"`  | `off`: Open-Meteo is never contacted; sites without a postcode hail zone get a neutral placeholder marked "no zone, no weather service". `commercial-only`: only the customer API with a key stored in the settings. `allowed` (default): the user decides.                                                                                                         |
| `allowedHosts`                         | host names                                 | Extra hosts the app window may load map images from (an in-house tile server), added to the window's built-in image-host allowlist.                                                                                                                                                                                                                                 |
| `proxy.authServerAllowlist`            | Chromium host list, e.g. `*.corp.example`  | Servers that receive the signed-in user's integrated credentials (NTLM, Kerberos, Negotiate). Passed as Electron's `--auth-server-whitelist`.                                                                                                                                                                                                                       |
| `proxy.authNegotiateDelegateAllowlist` | Chromium host list                         | Servers Kerberos credentials may be delegated to (`--auth-negotiate-delegate-whitelist`).                                                                                                                                                                                                                                                                           |
| `proxy.prompt`                         | `true`, `false`                            | `false`: no credential prompt; a proxy that asks for a user name and password (Basic, Digest) is refused and the log says why. Unset or `true`: the focused app window asks the user (see "Network, proxy and TLS inspection").                                                                                                                                     |
| `screeningRun.maxAiCalls`              | 1–500                                      | Upper limit for the AI requests of one screening run ("Screening bis zur Prüfung"). Lowers the user's own setting (default 50), never raises it.                                                                                                                                                                                                                    |
| `screeningRun.maxImages`               | 1–500                                      | Upper limit for the aerial images one screening run sends to the AI. Lowers the user's setting (default 50).                                                                                                                                                                                                                                                        |
| `screeningRun.maxConsecutiveFailures`  | 1–20                                       | The screening run's AI step stops after this many failed locations in a row at the latest. Lowers the user's setting (default 3).                                                                                                                                                                                                                                   |

Ollama can forward models named `…:cloud` or `…-cloud` to `ollama.com`. The
app asks Ollama where a model runs and applies `ai.mode` to that place. To
rule it out for every program on the machine, also set `OLLAMA_NO_CLOUD=1`
for the Ollama service.

URLs must use HTTPS, or HTTP on this computer (`localhost`, `127.0.0.1`,
`[::1]`), and carry no user name, password, query or fragment, the same
rules as a custom Overpass server. Geocoder requests are made by the main
process. It sends requests only to the app's built-in services and to the
addresses in the settings and in this policy, so a geocoder named here is
reachable without any other setting.

### Example

```json
{
  "version": 1,
  "updateChecks": false,
  "ai": {
    "mode": "allowed-hosts",
    "allowedHosts": ["openai-proxy.corp.example", "*.openai.azure.com"]
  },
  "agentGateway": false,
  "environmentKeys": false,
  "geocoding": {
    "nominatimUrl": "https://nominatim.corp.example/search",
    "photonUrl": "https://photon.corp.example/api",
    "cacheDays": 7
  },
  "openMeteo": "commercial-only",
  "allowedHosts": ["tiles.corp.example"],
  "proxy": { "authServerAllowlist": "*.corp.example", "prompt": false },
  "screeningRun": { "maxAiCalls": 20, "maxImages": 20 }
}
```

Whether a policy was found and applied is in the log at every start
(`Managed policy applied from …: updateChecks, ai, …`), so it is also in
the diagnostics export, which includes the recent log and the policy's
state.

## Network, proxy and TLS inspection

All requests of the main process, its worker processes and the window go
through Chromium's network stack (Electron `net.fetch`, the window's own
loader), not Node's.

- **Proxy**: the system settings apply (PAC, WPAD, fixed proxy). There is
  no proxy setting inside the app.
- **Integrated proxy authentication** (NTLM, Kerberos, Negotiate) is done
  by Chromium with the signed-in user's credentials, in every process and
  without a prompt. For authenticated servers behind the proxy (for
  example an in-house Nominatim with Kerberos), list them in
  `proxy.authServerAllowlist`; `proxy.authNegotiateDelegateAllowlist`
  allows Kerberos delegation where needed.
- **Basic or Digest proxy authentication** gets a prompt in the app
  window ("Proxy sign-in": proxy host and port, the proxy's realm,
  user name, password, "Cancel"). How each part of the app reaches it
  differs, because Chromium handles the challenge differently per
  process:
  - _App requests_ (geocoding, imagery, cadastre, weather, updates): the
    proxy's 407 makes the app sign in once with a separate request whose
    challenge goes to the prompt, then send the request again. Chromium
    keeps the accepted credentials for the session, so later requests
    pass without asking.
  - _Map tiles_ in the window are cross-origin images, for which Chromium
    never asks. They reuse the credentials the app signed in with: once
    the window has loaded, the app signs in to the proxy of the basemap
    servers (this is when the prompt usually appears first), and again
    when a tile fails at the proxy. Tiles that failed before the sign-in
    load on the next pan or zoom.
  - _Dealer directory download_ (a separate worker process with its own
    network context): its challenges are passed to the main process and
    use the same prompt; a remembered entry is reused there.
- The prompt's rules:
  - The app window asks also when it is in the background, so a running
    analysis can sign in: the window is not focused by force (keystrokes
    for another program must not end up in the password field); it
    flashes in the taskbar or bounces in the Dock until the user turns to
    it. Without any app window the challenge is refused.
  - Each challenge is answered once: with the user's entry, refused on
    "Cancel", and refused after two minutes without an answer.
    Requests to the same proxy that arrive while the prompt is open wait
    for the same answer, and their own time-outs pause meanwhile. A
    prompt whose requests were all cancelled closes by itself.
  - After "Cancel" or the two-minute time-out, the same proxy is
    refused without a new prompt for 30 seconds, so the requests of a
    batch do not reopen it one after the other. Such requests end with
    "Anmeldung am Proxy fehlt oder wurde abgebrochen".
  - Whether the proxy turned an answer down comes from Chromium (a repeat
    challenge after an answer), not from timing.
  - The password is never written to disk, the settings or the log. It
    goes to Chromium, which keeps accepted credentials in memory for the
    rest of the session. "Remember for this session" also keeps the entry
    in the app's memory until the app quits, so a later challenge of the
    same proxy is answered without asking; if the proxy turns it down, it
    is forgotten and the user is asked again (the prompt then says the
    last sign-in was refused).
  - The log names the proxy and the outcome (entered, cancelled, timed
    out, refused by policy), never the user name or the password.
  - `"proxy": { "prompt": false }` in the policy switches the prompt off:
    such a challenge is refused as in earlier versions, and the log names
    the proxy and says that the policy switched the prompt off. Then give
    the app's hosts a proxy exception, or use integrated authentication.
- **TLS inspection**: on Windows and macOS Chromium trusts root
  certificates installed in the operating system's store (Windows
  certificate store, macOS keychain), so a company's inspection root
  deployed there is accepted. On Linux Chromium reads the NSS database
  (`~/.pki/nssdb`, add the root with `certutil`), not `/etc/ssl`. Verify
  this in your environment with the diagnostics export after a test
  analysis; an untrusted root shows up as `ERR_CERT_AUTHORITY_INVALID` in
  the log.
- Hosts the app contacts are listed in [PRIVACY.md](../PRIVACY.md#data-sent-to-third-parties)
  and [docs/imagery-sources.md](imagery-sources.md). Requests identify
  themselves with the user agent
  `DealershipRiskMapping-Desktop/<version> (+https://github.com/JanisKre/DealerShipRiskMappingApp)`.

### Offline behaviour

The app starts and shows saved portfolios without a network. New analyses
need the imagery, cadastre and geocoding services; answers and tiles that
are cached locally are reused, also after they expired, so a repeated
analysis of a known site often works offline. AI features fail with a
message; everything else keeps working without AI. The update check fails
quietly.

## Updates and rollback

- Packaged builds ask `api.github.com` for the latest release at start-up
  (after 30 s) and once a day, unless the user or the policy switched it
  off. A newer version is offered once the maintainer's signature for it is
  published (also asked from `api.github.com`); its size and SHA-256 decide
  which file the app accepts. Only the NSIS build on Windows downloads and
  installs an update by itself. macOS builds download the DMG for their
  architecture from `github.com` into the user's temporary folder. If the app
  belongs to the user, lies in a folder that user may write and on the same
  volume as the temporary folder, it copies the new app out of the image and
  swaps itself for it on "Restart and install", without administrator rights;
  otherwise it opens the image and the user installs it. Linux builds link
  to the release page.
- A new version may update the database schema. Before it does, the app
  copies `dealership-risk.db` to
  `dealership-risk.db.backup-<UTC time>` in the data folder and keeps the
  three newest of those copies.
- An older version refuses to open a newer database ("Database schema N is
  newer than this app supports") and does not start.

**Rollback after a schema update**:

1. Quit the app (on macOS also from the Dock).
2. In the data folder, rename `dealership-risk.db` (and
   `dealership-risk.db-wal`, `dealership-risk.db-shm` if present) to keep
   them, for example `dealership-risk.db.newer`.
3. Copy the newest `dealership-risk.db.backup-<time>` that predates the
   update to `dealership-risk.db`.
4. Install the older version and start it.

Changes made with the newer version after the update are not in that
backup. Alternatively restore a backup the user made with the older
version (see below). The cache database (`dealership-risk-cache.db`) needs
nothing: a version it does not know is deleted and rebuilt.

## Backup and restore

**Settings → Data sources → Backup**:

- **Create backup** writes a consistent copy of `dealership-risk.db`
  (SQLite online backup, while the app runs) to a file the user picks.
  It holds portfolios, chats, dashboards, settings, the AI record book and
  the API keys, which stay encrypted with the OS keychain of this user on
  this machine and cannot be decrypted elsewhere. The cache is not
  included. Treat backup files like the database: they contain portfolio
  data.
- **Restore backup** checks the chosen file (an SQLite database
  with this app's tables, a schema version not newer than the running
  version supports, SQLite `quick_check`), asks once more in a native
  dialog, then restarts. At the next start the current database is
  renamed to `dealership-risk.db.backup-<time>-before-restore` and the
  backup takes its place; an older schema is migrated as usual. The file is
  treated as foreign input: its triggers and views are dropped, and only
  portfolios, chats, dashboards, the other data tables, the language, the
  editor's short name, parameter templates, table columns and the wizard
  state are taken from it. Keys, tokens, server addresses, MCP servers, the
  agent gateway and all other settings stay as they are on this computer. On
  a new computer they have to be entered again.

For central backups, back up the data folder while the app is closed, or
use the in-app backup; copying `dealership-risk.db` while the app runs can
miss changes still in `-wal`.

## Data locations

The data folder (Electron `userData`):

| OS      | Folder                                                  |
| ------- | ------------------------------------------------------- |
| Windows | `%APPDATA%\Dealership Risk Mapping`                     |
| macOS   | `~/Library/Application Support/Dealership Risk Mapping` |
| Linux   | `~/.config/Dealership Risk Mapping`                     |

| Path                               | Content                                                                                       |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| `dealership-risk.db`               | Portfolios, chats, dashboards, settings, encrypted API keys, AI record book, dealer directory |
| `dealership-risk.db.backup-*`      | Copies before schema updates (newest three) and before a restore                              |
| `dealership-risk-cache.db`         | API answers (geocoding, cadastre, weather) and imagery tiles; can be deleted                  |
| `logs/main.log`, `logs/main.1.log` | App log, 2 MB per file, keys and tokens masked                                                |
| `models/`                          | Downloaded vehicle detection model; no user data                                              |
| `hail-zones/`                      | Cached hail-zone outlines                                                                     |
| `site-question-examples/`          | Example images chosen for the site questions, with the location's name and position           |

Data files are owner-only on macOS and Linux (`0600`/`0700`). The database
is not encrypted by the app; require full-disk encryption (BitLocker,
FileVault). **Settings → General → App & support → Delete all data**
removes everything except `models/` at the next start.

## Logs and diagnostics

- Log: `<data folder>/logs/main.log` (main process, worker processes and
  renderer warnings/errors). Policy, proxy challenges, update checks and
  backup/restore are logged there.
- **Settings → General → App & support → Export diagnostics** writes a JSON
  file with versions, settings (without keys), record counts and the recent
  log. Review it before passing it on: the log can name analysed locations.
- The AI record book (Settings → AI) lists every request sent to an AI
  provider, with the text sent; it can be exported, cleared or switched off.
