# Security Policy

## Supported Versions

This project is pre-1.0 and under active development. Only the latest
version on the `main` branch is supported with security fixes.

| Version | Supported          |
| ------- | ------------------ |
| latest  | :white_check_mark: |
| older   | :x:                |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, use GitHub's private reporting feature:
[Report a vulnerability](https://github.com/JanisKre/DealerShipRiskMappingApp/security/advisories/new)

If that isn't available, open a regular issue asking for a private contact
channel, without describing the vulnerability itself.

You can expect an initial response within a few days. This is a solo/small
open-source project maintained outside of working hours, so please be patient.

## Scope & Design Notes

Dealership Risk Mapping is a **local, single-user Electron desktop app** —
there is no multi-tenant backend, no hosted server, and no user accounts.
Relevant security properties already in place:

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` in all
  renderer windows
- The renderer reaches Node **only** through channels explicitly exposed by
  the preload script (`window.api`)
- All IPC payloads are validated at the boundary with Zod
- IPC requests are accepted only from the top frame of the app's trusted
  `BrowserWindow` while it shows the app's own `app://bundle` page
- The renderer never navigates away from the app's page, and an attempt opens
  nothing. A clicked link opens in the system's browser or mail program,
  over `https:` or `mailto:` only; a mail link keeps only its address,
  subject and text
- A restored backup is treated as foreign input
  (`src/main/services/core/restore-cleanup.ts`): triggers and views are
  dropped; keys, tokens and server addresses stay those of this computer
- The app offers updates only from releases tagged `v<version>`
- Browser permissions (camera, location, clipboard …) are denied, both when
  a page asks for one and when it checks whether it has one
- A restrictive Content Security Policy blocks object embeds, framing, and
  non-self scripts
- LLM provider API keys are stored via Electron's `safeStorage` (OS-keychain
  encrypted) — never written to disk in plaintext, never exposed to the
  renderer. On Linux without a keyring (Electron's `basic_text` fallback,
  a fixed password) the app refuses to store keys and tokens the user enters
- A stored AI key is bound to the origin it was saved for and is sent
  nowhere else: changing the base URL does not hand it to the new server.
  Vendor keys from the environment go only to the vendor's endpoint (or the
  one its `*_BASE_URL` variable names); the generic `LLM_API_KEY` goes to
  the address in `LLM_BASE_URL`, else only to a proxy on this computer or
  the provider's official endpoint. A key saved before keys were bound is
  bound on first use only to the official endpoint or this computer;
  under any other base URL it has to be entered once more
- Keys of hazard data providers are bound to their endpoint in the same way;
  `SWISSRE_CATNET_API_KEY` from the environment is not and goes to the
  configured CatNet endpoint
- AI, MCP and decision endpoints must use HTTPS unless they run on this
  computer
- MCP server tokens and the self-hosted SystemOne key are deleted when the
  server's address changes or the server is removed. The chat calls a
  connected server's tool only if the server marks it read-only **and**
  the user ticked it in the settings. That allowance covers the tool's name,
  description and inputs: if one changes, the tool is not called until the
  user allows it again. Calls are filed in the AI record book with their
  arguments while the record book is on
- Requests that carry a key or token (`Authorization`, `x-api-key`,
  `x-goog-api-key`) refuse redirects, so a redirect cannot forward the key
  to another host. Responses of all servers are size-limited while they are
  read
- The main process and its workers send requests only to this computer,
  to the services built into the app, and to the addresses saved in the
  settings or the managed policy; beyond this computer only over HTTPS.
  The check sits in the one function every request passes
  (`fetchWithResilience`), so a service that forgot to validate an address
  cannot send to it. `src/shared/egress-hosts.ts` is the complete list of
  built-in hosts; a test fails when the code names a host that is not on
  it. Only public services built into the app may redirect a request
  (release assets, model files), and the target is not checked again. AI
  providers, MCP servers, this computer and every configured address may
  not, except a self-hosted geocoder or Overpass server
- The agent gateway token never reaches the window: the settings card
  copies setup text with a placeholder that the main process fills in. The
  setup prompt for an AI never contains the token; only the terminal
  command does
- Images: the window's CSP allows `img-src https:` (for a user's own tile
  server), but the main process lets window requests through only to the
  basemap, state orthophoto/cadastre and Wayback hosts and the configured
  tile server (`src/shared/renderer-image-hosts.ts`). Images the main
  process downloads are decoded only if they are PNG, JPEG or WebP.
  State orthophoto tiles reach the map through the main process
  (`app://bundle/state-tile/…`): the address names a registered state
  service, year and tile, never a URL, and anything else is a 404
- Imported spreadsheets are read in a separate `utilityProcess` with a 1 GB
  heap limit and a timeout; an archive may unpack to at most 256 MB and hold
  5,000 files. Portfolio files, hail models and stored vehicle data have
  size limits of their own
- Cells in the CSV exports cannot start a formula, whichever separator the
  reading program uses
- The user's own tile server is never contacted on this computer, on
  link-local addresses (incl. the cloud metadata service) or reserved
  ranges, follows no redirect and is size-limited; company intranets stay
  allowed. The window applies the same rule to the configured address; what
  a name resolves to is checked only in the main process
- The vehicle model is checked against the SHA-256 in its manifest before
  it is loaded, not only when it is downloaded; a file that fails is
  skipped
- Untrusted text in AI prompts (portfolio data, imported columns, dealer
  replies, dashboards, MCP tool descriptions, lookup results) is placed in
  marked data sections; tags inside it, including look-alikes, are
  neutralized (`src/shared/prompt-fence.ts`). This reduces prompt injection,
  it cannot rule it out
- AG-UI runs over the gateway are limited (two at once, 30 per ten
  minutes), which limits the AI cost a client with the token can cause; the
  gateway accepts at most 600 tool calls per minute
- Databases (including the cache), their backups, downloaded models and the
  logs are owner-only (`0600`/`0700`) from the first start;
  export file names are cleaned before they reach the save dialog
- "Delete all data" is confirmed once more in a native dialog of the main
  process
- Release builds have no developer tools and a minimal menu (no "Toggle
  Developer Tools", no "Force Reload"); no page may attach a `<webview>`
- The shareable read-only HTML export carries its own CSP: no script, no
  network request
- The local model provider only accepts loopback URLs (`localhost`,
  `127.0.0.0/8`, `[::1]`) and never sends an API key, so a cloud token cannot
  reach whatever listens on a local port. Ollama pulls accept only
  `hf.co/<owner>/<repo>:<quant>` references, validated at the IPC boundary
- Natural hazard API connectors send only the location's coordinates, require
  HTTPS endpoints without embedded credentials, and keep one key per provider
  in the OS keychain
- Hugging Face model discovery sends only the search term to the public Hub
  API (`huggingface.co`); no token or portfolio data is transmitted
- ONNX model inference runs in a separate `utilityProcess`, isolated from the
  main IPC event loop
- The Overture Maps dealer directory is downloaded on explicit request only,
  in its own `utilityProcess`. URLs taken from the remote STAC catalog are
  accepted only over HTTPS from `stac.overturemaps.org` and the public
  Overture S3 bucket; no portfolio data is sent. Location search sends the
  typed text and the map centre to Photon (`photon.komoot.io`)

Hardening of the packaged app and its supply chain:

- All main-process and worker HTTP requests use Electron's `net.fetch`
  (Chromium's network stack), so the system proxy (PAC/WPAD, authenticating
  proxies) and the operating system's certificate store, including a
  company's TLS-inspection root, apply. Schemes other than HTTP(S) are
  refused, and requests carry no session cookies
- Electron fuses are set at packaging time: `RunAsNode`, `NODE_OPTIONS` and
  `--inspect` are disabled, the app loads only from `app.asar`, whose
  integrity is validated at start-up, the cookie store is encrypted, and
  `file://` has no extra privileges
- The UI is served from the app's own `app://bundle/` scheme, which reads
  only files below the built renderer folder and sends the Content Security
  Policy as a response header (with `frame-ancestors 'none'`)
- Updates come only from this repository's GitHub releases, and only when
  the maintainer signed them. After a release is published, the maintainer
  signs name, size and SHA-256 of its installers with an Ed25519 key that is
  not on GitHub (`desktop-app/scripts/sign-update.mjs`); the signature is a
  file in `update-signatures/`. The app holds the public keys, asks for the
  signature of a newer version, and offers nothing without a valid one. On
  Windows, electron-updater downloads the installer, and the app compares it
  with the signature before it may run. macOS builds are not code-signed,
  and Electron's own updater installs code-signed apps only. The app therefore
  downloads the disk image for its architecture from the release and
  checks its size and SHA-256 against the signature. Where the
  user owns the app and may write its folder, it then mounts the image
  hidden, copies the app out (it must carry this app's bundle id and the
  offered version) and, on "Restart and install", swaps its own bundle for
  the copy while quitting. It starts system tools for that (`diskutil`,
  `ditto`, `plutil`, and `hdiutil` where `diskutil` cannot mount disk
  images) by absolute path, without a shell and without elevation; the
  window passes neither a URL nor a path in. For
  other installs (standard users, packages rolled out by an MDM) and when
  a step fails, the checked image is opened and the user replaces the app
  by hand. Linux builds, and macOS when no file for it is signed, only
  link to the release page
- The local log file masks API keys (incl. Google `AIza…` and GitHub
  tokens), tokens, URL credentials and keys in query strings; diagnostics
  exports contain no portfolios (the log can name analysed locations)
- CodeQL (GitHub default setup) and the OpenSSF Scorecard run on every
  push to `main` and weekly; every GitHub Action, including the ones an
  action uses itself, is locked to a commit in
  `.github/workflows/actions.lock`, and the repository only allows
  GitHub-owned actions and the Scorecard action, with pinning enforced
- Actions policies (`.github/actions-policies/`) limit which events start a
  workflow and let only admins start the release, model and maintenance
  workflows
- Dependencies: CI, release and site builds install with `npm ci
  --ignore-scripts` from lockfiles and run `npm audit signatures` (registry
  signatures and provenance attestations) and `npm audit`; Dependabot
  offers version updates once they are a week old (`npm install` by hand picks
  versions that are at least three days old and runs no install scripts,
  `.npmrc`), except Electron, whose
  Chromium and V8 security backports come without that wait, and a weekly
  workflow fails when a newer Electron of the same major is out, as does a
  release once that version is three days old. Electron itself is compared
  with the checksums in its npm package, which the lockfile pins
- The training pipeline, its labelling tool and the model publishing job
  install their Python packages only from hash-pinned locks
  (`training/requirements*.lock*.txt`, `training/requirements-publish.txt`,
  `--require-hashes`). `evaluate.py --prompt` needs one package that is not
  on PyPI; it is installed by hand from a fixed commit
- Model checkpoints (`.pt`) are pickles and can run code. The training
  scripts load them only with Ultralytics' restricted loading; runs from a
  rented machine and checkpoints to be published may hold only an exact list
  of names (`training/checkpoints.py`); the public start weights are pinned
  by SHA-256
- The public model copy on Hugging Face, which has no branch protection, is
  compared once a day with the newest immutable model release
  (`model-watch.yml`); a difference, an extra branch or a finding of the
  Hub's scanners fails the run. The browser demo (Space) is compared the
  same way with `training/space-files.json`. This detects a replaced file,
  it does not prevent it
- Repository controls, checked against the GitHub rulesets API on
  2026-12-14 (the reviewed copies are in
  [`.github/rulesets/`](.github/rulesets/README.md)): the repository is
  public and four rulesets are active. "Main: integrity" (no bypass for
  anyone) blocks force-pushes and deletion of `main` and requires a linear
  history; "Release tags: immutable" (no bypass) stops `v*` and `model-*`
  tags from being moved or deleted; "Protect release tags" lets only admins
  create tags, of any name since 2026-12-23; "Main: review and CI" requires a pull request with
  code-owner approval, the CI checks and CodeQL results, **with a bypass
  for repository admins**: the maintainer pushes to `main` directly, so
  review and CI gates do not bind the maintainer's own commits (CI still
  runs on every push). Releases are immutable once published, and the
  `release` environment needs the maintainer's approval before a release
  is published. Secret scanning with push protection, Dependabot security
  updates and private vulnerability reporting are switched on
- Managed deployments: a root/administrator-owned policy file can switch AI
  off or restrict it to listed hosts, forbid the agent gateway and API keys
  from environment variables, stop update checks and replace the public
  geocoders ([admin guide](docs/admin-guide.md#policy-file)). On macOS and
  Linux the app ignores a policy file that is not owned by root or is
  writable by group or others; on Windows the folder's ACL must keep
  standard users out
- Proxies: integrated authentication (NTLM, Kerberos, Negotiate) is left to
  Chromium. A Basic or Digest proxy challenge gets a prompt in the app
  window (pushed over its own channel, answered once over a Zod-validated
  IPC call from the app's main frame, refused on cancel or after two
  minutes). A window in the background still asks: it is not focused by
  force, it flashes in the taskbar or bounces in the Dock, so a running
  analysis can sign in. Without any app window the challenge is refused.
  The password is never
  stored on disk or logged; "remember for this session" keeps it in the
  main process's memory until quit. The policy's `proxy.prompt: false`
  refuses such challenges without a prompt
- Keys stay out of the repository at three points: a pre-commit hook
  (`.githooks/pre-commit`, gitleaks or a built-in key check; installed as a
  copy, so git never runs hooks from a checked-out branch), GitHub secret
  scanning with push protection, and a gitleaks scan of the whole history
  in CI (`.gitleaks.toml`). A key that reached a commit is revoked at the
  provider and replaced; removing it from the history is not enough, since
  public repositories are scanned for keys within minutes

## Known limitations

- **Builds are not code-signed.** Windows and macOS therefore warn at the
  first installation, and a file from the release page proves by itself only
  that it is in that release. Check it with the commands in
  docs/admin-guide.md. The update signature protects updates inside the app
  from the first version that contains it; v0.8.2 and older check only that
  the file is the one in the GitHub release. Limits of the signature: it
  confirms that the maintainer released this build, not that the build is
  harmless. Code that reached `main` or the build tools before is signed with
  it unless the maintainer notices. Whoever controls the connection or the
  GitHub account cannot forge an update, but can hold one back, or offer an
  older signed version that is still newer than the installed one. Whoever has
  the signing key and its passphrase and may write releases can ship an
  update, so the key file belongs on no server; when it is lost, users install
  the next version by hand.
  Until Windows code signing and macOS notarization are in place, the
  maintainer's GitHub account needs a phishing-resistant second factor
  (passkey or security
  key); release tags can only be created by admins ("Protect release tags"
  ruleset, active) and can be neither moved nor deleted ("Release tags:
  immutable", active, no bypass). The release workflow builds the commit of
  the tag with a read-only token; after the maintainer's approval a separate
  job checks the files against the build, creates the release and publishes
  it. It is immutable from then on (tag and assets are locked), and every
  release carries checksums, an SBOM and a
  build-provenance attestation (`gh attestation verify <file> --repo
JanisKre/DealerShipRiskMappingApp --signer-workflow
JanisKre/DealerShipRiskMappingApp/.github/workflows/release.yml --source-ref
refs/tags/<tag>`; see docs/admin-guide.md). Once a certificate exists, set
  `win.signtoolOptions.publisherName` in `electron-builder.json` so
  electron-updater also checks the publisher.
- The local database is not encrypted beyond the OS keychain secrets; it
  holds portfolios and, while the AI record book is on, full AI prompts.
  Full-disk encryption (FileVault, BitLocker) protects it at rest.

- The local helper servers of the training pipeline (`training/studio.py`,
  `training/review.py`) are guarded against web pages (Host/Origin checks,
  a per-start token for changes, no framing), not against other programs running as
  the same user: those can already read and change the training data and
  the app's model folder directly.

Reports about missing multi-user auth, rate limiting, or similar are out of
scope by design — this is not a hosted, multi-tenant service.
