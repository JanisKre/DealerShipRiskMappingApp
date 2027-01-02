# Changelog

All notable changes to this project are documented here.

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- **CI takes less time and runs the same checks.** They run side by side, and
  the unit and end-to-end tests in parts; the coverage limits still apply to
  all parts together. `npm ci` no longer waits for an audit report that failed
  nothing; the audit gate is a step of its own, as before.
- **Coverage counts the end-to-end tests.** CI records which lines they run in
  the built app and adds them to those of the unit tests, with a limit of its
  own. Pages that only the end-to-end tests use no longer stand at 0 %.
- **The training studio is tested.** Tests work the tile editor, the quick
  check, the site tasks and every page as you would, with made-up sites: 99 %
  of its lines run, before 19 %.
- **The app's pages are tested.** Tests work the map, dashboard, settings,
  chat and import as you would: 95 % of all lines run in a test, before 84 %.
  CI asks for at least 80 %.
- **The app stays out of sight in every test.** The end-to-end tests no longer
  show a window when `CI` is set, the smoke test hides it too and uses a
  throw-away profile, and the Dock icon is gone as soon as the app starts.
  `DRM_E2E_SHOW=1` shows the window.

## [0.9.1] – 2027-01-01

### Security

- Electron 45.8.3 with the latest fixes from Chromium.
- js-yaml 4.3.3: a crafted YAML file can no longer exhaust the memory
  (GHSA-2xrw-5p2q-h55j). The app reads update information with it.
- glob 15.0.14, minimatch 11.0.26 and tar 8.2.2 close eleven advisories:
  ignore rules that could be bypassed, patterns that used up processor time or
  memory, and archives that could write outside their folder. They serve the
  build and the Excel library; the app passes no outside patterns to them.

### Fixed

- **Mail to a dealership with an unusual address.** A "#" in the address cut
  off the subject and the text; the address is now escaped in the mail link.
- **The same site gives the same boundary again.** A second analysis could
  draw another outline and count other vehicles, because OpenStreetMap's
  buildings had arrived in the meantime (one site went from 77 to 326
  vehicles). They are now used only where there are no official buildings.
- **The app says when OpenStreetMap is still missing** and a new analysis may
  give a different boundary: a new review reason, shown only where
  OpenStreetMap could decide.

### Changed

- **Hail model: loss per vehicle by lot size.** A model can state that the
  average loss per vehicle falls with the number of vehicles on the lot (model
  format 2). The EAL, the accumulation and the range over archived counts use
  it. Installed models keep working unchanged.
- **Hail model: scatter of the losses.** A model can hold how the losses of
  single hits scatter around their mean, and which storms hits outside the
  radar footprints belong to (model format 3). The gross EAL is then limited
  to the maximum indemnity per event (the usual value of the model where none
  is entered), and the net EAL is the mean over the scatter after deductible
  and maximum indemnity. Changing one of the two scores the location again.
  Installed models of formats 1 and 2 give the same results as before.
- **Texts of the hail EAL name the hail model** when it was used for every
  location shown: the ⓘ of the EAL tile no longer describes the postcode table
  then, and a location says that its zone only sets the score. The number of
  vehicles is always the app's own count, never the one reported in an import.
- Automatic boundaries from before this version are offered for recomputing.
  Most stay as they are.

## [0.9.0] – 2026-12-30

### Security

- **Updates have to be signed by the maintainer.** The app offers a new
  version only with a valid signature made with a key that is not on GitHub,
  and compares the downloaded installer with it before it runs. While a
  release waits for its signature, the settings say so.
- **macOS:** the prepared new version is checked once more before it takes the
  app's place, and the old one is kept until the new one has started.
- **Windows, installed for all users (MSI):** the app links to a new version
  instead of installing a second copy for the current user.
- The licence list and the SBOM of a release name every shipped package,
  including Electron and the Chromium and Node.js in it.
- **AI prompts:** imported text can no longer close or imitate the sections
  that mark it as data; dashboards are covered too. AI answers have a size
  limit.
- **Own MCP servers:** a tool has to be allowed again when its description or
  inputs change. Tools you allowed in an earlier version need one
  confirmation.
- **Addresses and keys:** AI, MCP and other configured servers can no longer
  redirect a request; enter the final address. The key of a hazard data
  provider stays with the address it was saved for. The setup prompt for
  Claude Code no longer contains the gateway's token.
- **Files:** stricter limits for imported workbooks, portfolio files, hail
  models and service answers. CSV exports are safe against formulas with
  either separator.
- **Own tile server:** an address on this computer is refused in the settings,
  and tiles have to be PNG, JPEG or WebP.
- **Training pipeline:** model files from elsewhere are checked before they
  are loaded and can no longer run code; start weights are compared with a
  fixed checksum; Python packages are installed from locks with hashes; the
  review page accepts changes only with the token of its start; an AI key is
  no longer sent along on a redirect.
- **Training data stays local:** the pre-commit hook and CI accept only code
  and text under `training/` and refuse ids of sites taken from the app. Such
  sites are not packed for a rented GPU and not sent to a hosted reviewer, and
  a model trained on them is not published. Results from a rented GPU have to
  match the job packed on this computer.
- The daily check of the Hugging Face model also covers the browser demo.
- README and website say how to verify a download before opening it.

### Added

- **Renewal keeps last year's state.** Before "Update existing portfolio"
  overwrites contract data, the app saves the previous state as a comparison
  point. If that fails, nothing is updated.
- **Import remembers columns.** Columns assigned by hand are applied again to
  the next file with the same headers and value types, shown in the dialog
  and changeable there.
- **Address corrections in one step.** Corrections that change only the
  spelling, with the building found under the same postcode, can be accepted
  together; all others stay single decisions.
- **Training studio, quick check:** the open questions of all tiles, eight
  crops per page: mark the exceptions, then one key answers the others.
  Crops and the tile editor show the neighbouring tiles, so a vehicle cut at
  the tile edge is seen whole. Answered audit tiles are finished together.
  Test and validation sites stay a tile-by-tile job.
- **Training studio, one task list:** everything only a person can decide is on
  the page "Tasks", with what is left and an estimate of the time: checking the
  validation labels, open training questions, sealed test sites.
- **Training studio, validation check:** three looks at the labels the
  thresholds are chosen on: click one random section per site without any help,
  search all sites with the known vehicles covered, then answer the open
  questions one at a time, only those that can change a count. "Cannot tell" is
  an answer of its own. Labels change only afterwards, with a snapshot first;
  one command then applies the answers, rebuilds the dataset and measures again.
- **Training studio, unattended rounds:** a failed measurement or export no
  longer ends a round before the new suggestions; the round names the steps
  that are missing. A Mac stays awake until the job ends.
- Calls to your own MCP data sources appear in the AI record book.
- **Work status on the dashboard** (docs/agentic-workflows.md): how many
  locations are ready for a decision, and one button per open step (addresses,
  analysis, boundaries, notices, decisions, proposals, dealer messages).
  Everything in it works without AI.
- **Clear addresses.** The app looks for rows without a place by fixed rules
  and proposes what it finds; you accept or reject.
- **Boundary sheet.** Uncertain boundaries one after the other on the aerial
  image, to confirm, redraw or skip.
- **Dealer messages.** Questions and letters after hail with due day, reminder
  and reply. The app opens your mail program; it sends nothing itself. After a
  radar hail event it drafts letters for insured locations nearby.
- **Decisions in one place.** Ready locations without a decision, or with one
  from before a renewal, one after the other. The app recommends nothing.
- **Renewal steps.** After updating a portfolio the app lists what is left to
  do. The comparison names what else changed, such as the risk model, the
  boundary or the image.
- **Runs can be resumed** after a restart, and show what they sent to the AI.
- **Other AI tools can propose changes** (MCP: `list_open_work`,
  `get_proposals`, `propose_change`). Only you can accept them, in the app.
- **Training tools, sealed test set:** new test sites for the next vehicle
  model are drawn at random, loaded under neutral names and kept away from
  every script that trains or suggests labels. Sample size, analysis and what
  may be claimed are fixed beforehand (docs/vehicle-model-sealed-test.md). A
  model is scored on them once; the published files name sites neutrally.
- **Training tools, publishing check:** only the listed files leave, without
  site ids, coordinates or picture metadata, and no text may claim a smaller
  error than the measured interval supports.
- **Training tools:** `rescore.py` scores every stored model and way of counting
  again after the validation labels changed, and names the experiments that now
  come out differently. Five training recipes to try (`--recipe release-full`,
  `steady`, `steady-photo`, `steady-960`, `steady-m`); `release` is unchanged.
- **Training tools:** an experiment log (`experiment.py`) in which a training's
  question, metric and stop rule are written down first, a manifest for every
  dataset, and model passports that are written when a training starts.
- **Training tools, checking the training labels** (`train_check.py`): models
  that never trained on a site show where its labels may be wrong, and you
  answer only the places that move the count. Places nobody can decide, and
  vehicle halves without a label on a tile seam, are hidden from the training.
- **Training tools, one command for a new round** (`next_round.py`): from the last
  answer to three trained and measured models with a report. It goes on when the
  terminal is closed and after a crash, a restart or a flat battery, and never
  opens the test sites or installs a model.
- **Set a goal.** The work status can be limited to a part of the portfolio:
  from the dashboard filter, or from one sentence with an AI model that passed
  the evaluation set (so far Claude Opus 5.6). The app shows what it understood
  and what is open there; every step is started by the user.
- **AI evaluation with the key saved in the app:** `npm run eval:ai --
--from-app` (macOS, app started from the repository) scores the frozen cases
  with the provider, model and key from the settings; the database is only
  read, and the program is in no release. First result for "goal in one
  sentence" in `docs/agentic-workflows.md`.

### Changed

- **Detection benchmark:** labels that a tile seam cuts are joined where they
  meet on the seam, so neighbouring cars in slanted rows no longer count as
  one; a self-test checks the rule against known counts. Second labels on one
  vehicle are left out. Published numbers use the earlier rule and are
  unchanged, as are the shipped model and its base confidence
  (docs/detection-benchmark.md, "Seam rule").
- **Training tools:** seeds and thresholds are chosen by the app's own pipeline
  in one pass; the sealed test sites need an explicit reason; the manifest of a
  model trained at another input size names the right ground resolution.
- **Training tools:** Claude's answers no longer decide questions on their own.
  Measured on answers of a person, none of them is proven to be right at least
  95 % of the time; the same limit now holds for every other reviewer.
- Calls over the agent gateway count separately in the AI record book and are
  limited to 600 per minute.
- What a dealership states in a reply becomes a proposed change with its own
  words next to it, instead of being taken over directly.
- An AI objection to a boundary stays an open point when the question is asked
  again, until you decide.

### Fixed

- **Hail EAL of 0 because the aerial image was empty.** Since December 2026 the
  orthophoto service of Baden-Württemberg answers with white tiles at most
  places (60 of 65 locations of the sample portfolio). The app took white for
  an image, counted 0 vehicles and showed an EAL of 0.
  - Empty tiles no longer count as an image. If a source has none, or does not
    answer, the app takes the next one: the state's second service where there
    is one, then Esri. The location's detail and the reports name the source
    that had no image, and say when an image is incomplete.
  - If no source has an image, the result is "not counted", never 0.
  - The map no longer turns white when you zoom in: a state tile without an
    image is left out, and Esri's image shows in the gap.
  - Coarse Esri images (0.3–0.5 m) are now only the last resort: at 23
    locations counted on both sources the model found 45 % (about 0.3 m) and
    26 % (0.5 m) of the vehicles it found at 0.2 m. The location's detail says
    when a count is likely too low for this reason.
  - A failed lookup of the flight dates no longer drops the sharp state image.
  - If the sharp source did not answer and the count uses a coarse image, the
    dashboard offers the location for a new analysis.
  - **Existing portfolios:** a zero counted by an earlier version may be wrong,
    and so may a low count in Baden-Württemberg since December 2026. The
    dashboard offers these locations for a new analysis with one button.
- In portfolios with more than 200 open locations, the screening run reported
  too few locations as not asked by the AI.
- **Vehicle stock over time:** coarse flights of the state archives (NRW until
  about 2007, Bavaria until 2005) were counted far too low, because the
  services deliver them in hard blocks. The app now smooths them first.
  Counts made before are marked as outdated and counted again by the next
  scan. Site counts and risk figures do not change
  (docs/stock-over-time.md).

## [0.8.2] – 2026-12-23

### Added

- **Site questions: criteria, example images and newer models**
  (docs/site-questions.md). Each yes/no question now tells the model what
  counts as yes and as no. With OpenAI you can keep the aerial image of a
  location you confirmed as an example, one per protection question; it is
  sent along for comparison. Google answers with Gemini Decision 2, and the
  small open model D3.1 Nano can be loaded in Ollama. Thresholds you measured
  apply only to answers from the same questions and model; new answers use the
  default thresholds until you measure again.
- **Google Gemini as an AI provider**, next to OpenAI, Claude, local models and
  your own server. On Google's free tier the input is used to improve its
  products; the settings say so.
- **Help with choosing a model.** The settings suggest a current model from the
  provider's list and warn when the provider switches the chosen one off, with
  the date and the replacement. OpenAI ends GPT-4o and GPT-4.1 on
  14 January 2027, Anthropic Claude Opus 4.5 on 22 January 2027.
- **Extension for Claude Desktop.** Settings → AI saves a file that connects
  Claude Desktop with a double click; Claude asks for the token once. It
  replaces the configuration entry that needed Node.js and downloaded a
  third-party bridge.
- **Hail events for connected AI programs (beta).** An AI program that supports
  MCP Events can ask whether hail from the local radar archive reached a
  portfolio. Only the number of locations is passed on, without names.
- **Photos in a dealership's reply.** With a model that reads images, up to four
  photos can be added below the reply. The AI says per photo what it shows about
  hail protection, covered spaces and alterations, next to the photo and with
  "uncertain" where it is not sure. Place, time and device are removed before
  a photo is sent. The result is a suggestion for the notes and changes no
  figure.
- **Waiting for the AI is visible.** Chat, explanations, the memo and the
  dealership reply show how long the request has been running, and that the
  model is thinking where the provider reports it.
- **AI answers in a fixed format.** OpenAI, Claude, Gemini and local Ollama models get
  the expected answer format with the request, which makes unreadable answers
  rarer. The app still checks every answer itself. Short tasks ask OpenAI,
  Claude and Gemini for little reasoning, notes and assessments for more.
- **Hail model: events per location and storm-based accumulation**
  (docs/risk-model.md, "Hail engine"). Without an installed model nothing
  changes.
  - With one, the hail EAL takes the frequency, class shares and loss amounts
    of the model together, by location and lot size. Installing or replacing a
    model offers a recalculation; reports, exports and the assistant say where
    it was used. The tile's menu replaces or removes the model; after a
    recalculation without it the app's own values apply again.
  - New dashboard tile: loss levels of the existing business (annual mean,
    largest hailstorm and year once in 200 years), clusters of locations hit
    by the same hailstorms with a class, and each location of new business
    against them. The accumulations by distance stay as the comparison.
  - The model files are installed from a folder and checked against their
    SHA-256; they are not shipped with the app. docs/risk-model.md,
    "Open-data hail model", describes a model built only from public data, with
    every parameter; the tile names the sources of the installed model.
  - The model is used only for locations with a known German postcode. Others
    keep the app's own values and are left out of the accumulation; the tile
    says how many.
  - The simulation runs in its own process with a thread pool and keeps the
    results per location on disk. A thread that crashes fails only the
    calculation it worked for.
- **Operating area: more hints and alternatives.** The app now says when only
  the street was found, when most of the area carries other house numbers,
  when no building stands on it, when many vehicles stand on a building
  footprint and when a source did not answer. It offers the parcel at the
  point alone and the area with a neighbouring yard as suggestions. It also
  says when the cadastre did not answer, when two places match the address and
  when the given house number lies on another plot with more vehicles.
- **Suggestions show their vehicles.** Each suggestion for the operating area
  states how many vehicles it holds. If one holds many more, the app mentions
  it without asking for a review.
- **Browser demo of the vehicle model** (`desktop-app/src/space`), a page to
  be published as a static Hugging Face Space. It counts the vehicles in one
  aerial image in the visitor's browser with the app's own counting code; the
  image is not uploaded. It is not part of the installed app.

- **OpenAI in the EU.** The regional address `https://eu.api.openai.com/v1`
  works as the OpenAI base URL, including the key from the environment.
- **MCP servers of protocol revision 2026-07-28** can be connected; older
  servers keep working.

- **Attribution of the vehicle model in the installer.** The licence folder now
  holds `VEHICLE_MODEL_NOTICE.txt`: the state surveying offices, OpenStreetMap
  and the start weights behind the bundled model. Until now this list was only
  on the model's page.

### Security

- **Ollama cloud models no longer count as local.** Ollama forwards models
  named `…:cloud` to `ollama.com`. The app treated them as a model on this
  computer: the policy `local-only` let them through, the address repair at
  import sent addresses without asking, and the AI record book said "local".
  They are now handled as a cloud provider everywhere, and the settings say
  where the data goes. If you used such a model, its earlier entries in the
  record book still say "local".
- **Restoring a backup keeps this computer's connections.** API keys, tokens,
  server addresses, MCP servers, the agent gateway and the other AI and
  network settings stay as they are on this computer; the backup's are not
  taken over. Portfolios, chats, dashboards, parameter templates and display
  settings come from the backup. Database triggers and views in the file are
  dropped. On a new computer, enter keys and own server addresses again.
- **Portfolio files cannot open web pages.** The credit line of a saved image
  is shown on the map as text, not as HTML, and the window opens an address
  only when a link is clicked.
- **Updates only from `v<version>` tags.** The app ignores releases under any
  other tag, and on Windows it downloads from exactly the release it offered.
- **Electron 45.8.2** (Chromium 156.0.8078.159, Node.js 24.24.0; before
  45.7.0). It brings the fixes Electron took over from Chromium, V8, ANGLE,
  Dawn, PDFium and Skia since 9 December.
- **Release workflow split into building and publishing.** The build runs with
  a read-only token on the commit of the tag and hands its files over as
  workflow artifacts. After approval, a separate job that installs no packages
  checks the file list and checksums, attests the installers, creates the
  release itself and compares every uploaded file before it publishes. A run
  started by hand only builds.

### Removed

- **No installers for Intel Macs.** The `mac-x64` files of v0.8.0 and v0.8.1
  lack native modules for Intel and most likely do not start. macOS releases
  now need Apple Silicon.
- **Release v0.7.0 and vehicle model 2026-11-19-round-02 withdrawn.** The model
  descends from one trained on DLR 3K Munich images, which are provided for
  research. Installed copies keep working; please update to the latest version.

### Changed

- **Current AI interfaces.** Claude is called with API version 2026-10-21.
  The connection test reads the context window an Ollama model is really
  loaded with, and LM Studio's current interface. The example models in the
  settings are ones that still exist.
- **macOS update: disk image mounted with `diskutil`.** To copy the new
  app out of the downloaded disk image, the app mounted it with `hdiutil`,
  which macOS 27 reports as deprecated. It now uses `diskutil image attach`
  and `diskutil eject`, and `hdiutil` only where that fails, as on older
  macOS versions without `diskutil image`. Nothing changes in what you see.
- **Operating area found more reliably** (boundary cascades v18 and v19,
  docs/boundary-model.md). On 160 checked locations 116 instead of 111
  outlines are fine, and 5 instead of 10 wrong ones pass without a hint; a
  second check of 172 locations brought 125 to 130. On a separate set nothing
  was tuned on, the share stayed the same (36 of 45). Existing results stay
  until a location is analysed again.
  - Plots cut out of a larger parcel are recognised, neighbours enclosed by
    the area no longer join, and Bayern has house numbers.
  - Parcels are complete in Rheinland-Pfalz and Thüringen; Hamburg has
    buildings; Berlin, Bremen, Saarland and Schleswig-Holstein have land use
    and addresses.
  - "195;197", "195-197" and "12a-c" are read as house numbers. If the search
    knows only the street, the parcel with the address is used.
- **Locations with only a fallback circle count in no total**, not even with
  vehicles detected in it: vehicles, exposure and hail EAL, in hail events and
  the as-if history as well. A manual count, a sum insured or a confirmed
  boundary brings them back.
- **A manual vehicle count stays with its place.** If a new analysis finds the
  address elsewhere, the count made at the old place is not carried over.
- The location report says "determined automatically, not checked" when nobody
  confirmed the area.
- "Parcel boundary" is now called "Operating area" ("Betriebsfläche"), with a
  note that it is an estimate and no proof of property lines.

## [0.8.1] – 2026-12-23

From this version on the app updates itself on macOS as well. The step to
0.8.1 itself still goes through the release page on a Mac: the version
that updates has to bring the function along.

### Added

- **macOS: update in the app.** Until now a Mac only got a link to the
  release page. The app now downloads the disk image for its architecture
  and checks its size and SHA-256 against GitHub's listing of the release.
  An app you installed yourself from the disk image then updates like on
  Windows: "Download", then "Restart and install"; no Finder window, no
  dragging. Where the app cannot replace itself (it belongs to another
  user, as after a PKG or MDM install, or its folder is not writable), it
  opens the checked disk image and you drag the app into your Applications
  folder. An Intel build running under Rosetta gets the Apple silicon
  build. This works from this version on: 0.8.0 and older still show the
  link. Linux, and a release without a listed checksum, keep the link.
- **A waiting update stays visible.** The sidebar shows "Update to …
  available" above the settings until the update is installed; before, only
  a 15-second notice at start-up pointed to it.

### Security

- **The macOS app replaces itself without a publisher check.** The builds
  are not signed, so the update is only checked against the checksum in
  the same GitHub release, as on Windows. Whoever controls the release can
  ship an update (SECURITY.md, known limitations).

### Changed

- After a failed update download, the settings offer the release page as a
  way out (Windows and macOS).

## [0.8.0] – 2026-12-23

If you use 0.7.0, please update: it connects to Microsoft telemetry through
ONNX Runtime (see Security). The hail EAL also comes from a new loss table,
`screening-0.6.0`: after a recalculation it falls to about a quarter on
average, so figures from 0.7.0 and 0.8.0 must not be compared.

### Security

- **No connection to Microsoft telemetry.** ONNX Runtime, the library that
  runs the vehicle detection, sends usage data to Microsoft by default and
  did so in 0.7.0, against the app's own privacy notice. It is now switched
  off before the library loads. What it sent is not known; there is no sign
  that it included portfolio data.
- **Daily check of the model on Hugging Face.** A workflow compares the
  public copy with the newest model release on GitHub and fails when a file
  was changed, added or removed there.
- **No local paths in published models (training tools).** Checkpoint,
  training arguments, passport and ONNX metadata held absolute paths with
  the account name. `scrub.py` removes them from the Hub folder without
  touching the weights, and `hub_publish.py verify` refuses files that
  still hold one.
- Deeply nested tags in imported data can no longer break out of the data
  fence in AI prompts.
- The policy `ai.mode: "off"` also keeps the agent gateway off, unless
  `agentGateway: true` is set. An invalid policy file, which is still
  ignored, is now shown on the settings page.
- **The main process sends requests only where the app is meant to send
  them.** Every request already went through one function
  (`fetchWithResilience`); it now refuses a host that is neither this
  computer, nor a service built into the app
  (`desktop-app/src/shared/egress-hosts.ts`, the complete list), nor an
  address saved in the settings or the managed policy. Beyond this computer
  only HTTPS is sent. Until now each service checked its own address, so a
  new caller that forgot would have sent to whatever it was handed. A
  refused request is logged once per host and shown as "Request not sent
  …" (`EGRESS_BLOCKED`). A test fails when the code names a host that is
  not on the list. Redirects of a listed service are still followed.
- The AI policy also gates MCP server connections (test and chat lookups)
  and Ollama model downloads: `off` blocks them, `local-only` allows only
  this computer.
- DOMPurify 3.5.1 (used by jsPDF for the PDF report): two
  `SAFE_FOR_TEMPLATES` bypasses.
- minimatch 11.0.10: quadratic compile time, unbounded pattern cache and a
  cache-key bypass (lint and packaging tools).
- cross-spawn 7.1.2: command and argument injection on Windows (lint and
  native-module rebuild).
- tar 7.5.24: non-finite PAX size. The other tar advisories are fixed only
  in tar 8, which node-gyp and electron-builder do not support yet; both
  use tar at build time only, on checksummed downloads and our own build
  output.
- The `npm audit` gate in CI and release checks the packages that ship in
  the app (`--omit=dev`). Build-tool advisories are tracked as Dependabot
  alerts; the tar ones are dismissed as tolerable risk until node-gyp
  supports tar 8.
- A vehicle model without a checksum in its manifest is no longer loaded
  (before: loaded with a log warning). A model other than the pinned
  release, such as one installed from the training studio, still loads but
  every count it makes says "Eigenes Modell, nicht geprüft".

### Added

- **Correct imported rows whose address was not found.** The pencil next to
  such a row in the location list opens the place search with the address of
  the file. The row is then analyzed with its contract data; before, it could
  only be discarded and typed in again.
- **Correct the address or position of a site.** "Correct address or
  position…" under "More actions" in the site detail takes an address, a
  business or coordinates and analyzes the site there. On the same lot your
  boundary and count stay; on another lot they start again, while contract
  data, notes, the review decision and the history stay. If the analysis
  fails, nothing changes.

- **The hail frequency of each site in the exports.** Excel and CSV have two
  new columns, λ and its source (`hailFrequency`, `hailFrequencySource`, last
  in the CSV); the portfolio PDF and the HTML view show λ below the hail
  zone.
- **The numbers in every chat answer are checked** against the data the app
  gave the model, not only after portfolio questions. The result stays with
  the message.
- **Choice of vehicle-detection models.** The installation wizard lists the
  models with their count error on the same 60 test sites: Dealer Vehicles
  OBB first and recommended (5.2 vehicles per site), YOLO26s-OBB from
  Hugging Face as an alternative (21.0). Counts made with YOLO26s say that it
  is a general model that counts too few vehicles
  ([measurement](./docs/detection-benchmark.md#models-to-choose-from-december-2026)).
- **Vehicle detector `2026-12-22` as a separate model release.** Its training
  lineage contains no research-only aerial images. On the 60 test sites it
  counts about as well as the previous model, not shown to be better
  (`docs/detection-benchmark.md`).
- **Model choice under Settings → Vehicle detection.** The app recommends
  Dealer Vehicles OBB `2026-12-22.2` and loads it from Hugging Face, checked
  against its pinned checksum, with the GitHub release as the second source.
  "Load own model…" takes over an ONNX file with its manifest; its counts
  are marked as not verified. The card names the active model and offers the
  recommended one when an earlier version is installed. With the new model a
  reanalysed site counts about 2 % fewer vehicles on average (−2.4 % over 60
  test sites, single sites up to 18 % either way).
- **Reports carry the contract data.** The portfolio PDF and the site report
  show sum insured, deductible, maximum indemnity, contract number, value per
  vehicle with its origin, image date of the count, confidence and hail
  protection, with gross and net hail EAL and a comparison of the sum insured
  with the counted value. Rows of the import that could not be located are
  named with their sum insured in every portfolio export and on the dashboard.
  Excel and CSV name the parameter set of each result, and the method block
  warns when results of different parameters are mixed.
- **Hail events can be exported.** The event card saves the locations reached
  as Excel or CSV with contract data and the gross and net stress-test loss;
  simulated and moved storms are marked in every row. The as-if history
  exports its days.
- **Broker files import more.** Hail nets, canopies, parking decks, value per
  vehicle and declared vehicle count are read, units such as "3,6 Mio" or
  "VS (T€)" too. A percentage deductible is kept as text (not part of the net
  calculation). The preview warns about implausible amounts, missing
  postcodes and possible duplicates and gives the reason for skipped rows. A
  renewal lists the portfolio sites missing from the file.
- **Click demos of the app on the website.** The homepage and its three
  steps each show one part of the real interface, on three sample sites,
  where the screenshots were, and can be used right there: the locations
  list and map with each site's card, the lot outline (confirm it), the
  counted vehicles (correct the count) and the hail calculation with its
  formula and weakest assumptions. The map opens on the first site with its
  counted vehicles. The demos run in their frame on the page, on
  phones too, and show only what works there: controls that need the
  installed app are left out, and a corrected count is scored on the page
  with the app's own risk model.
  The demos are the app's own components (`desktop-app/src/demo`), built
  for the browser without the app's shell and answered from a recording of
  the app on the public sample portfolio. The site stays static: answers
  and map tiles (about 7 MB) ship with it, and the demo's Content Security
  Policy allows no other host. The Pages workflow builds the demo before the
  site; `src/demo/README.md` explains how to record it again.
- **Portfolio questions over all sites.** A chat question that counts, sums
  or ranks locations is turned into a checked filter; the app computes it
  over every site, shows the filter as chips with the figures and names
  numbers in the answer that the result does not back.
- **Screening up to review.** One run from the dashboard menu (or the agent
  gateway's `run_screening`): analysis, optional AI site questions within a
  budget, review list and a summary of what needs a human.
- **AI commentary in the site report.** A checked memo can be taken into the
  site report ("In Bericht übernehmen"), labelled as AI-generated with model,
  prompt id and dates, and left out after a re-analysis.
- **Cancel for AI requests.** The memo, the dealership reply and the column
  suggestion have a cancel button.
- **AI record book as CSV.** The record book can also be exported as CSV.
- **Address repair at import.** Rows the geocoder did not find are tried
  again with fixed rules (abbreviations, house number, postcode/town order,
  umlauts); optionally a model suggests an address, a cloud provider only
  after a per-import opt-in naming its host. Each suggestion is shown as a
  change and applied only when the geocoder found it and you accept it
  (`docs/ai-features.md`).

- **Review points from observations.** "Grenze passt laut Bildprüfung
  nicht" and "Luftbild unbrauchbar" from stored AI answers (with model and
  date in the text), and "Abweichung zur Handzählung" from the user's hand
  counts without AI, count in the one review count; fixed rules in
  `shared/review-signals.ts` (`docs/ai-features.md`).

- **Renewal import "Bestand aktualisieren".** A new file updates the
  contract data (declared value, limit, deductible, business type, group,
  partner, sub-portfolio) of matched sites, shown per row old → new with how
  each row was matched; boundaries, counts and corrections stay
  (`docs/risk-model.md`).

- **Comparison with last year.** Exposure, declared value, limit,
  deductible, accumulation and portfolio totals before/after, plus an Excel
  export of the comparison.

- **Review status per site** (offen, zeichnen, mit Auflagen, ablehnen) with
  reason and short name ("Kürzel"); the history records editor, reason,
  contract and status changes and keeps 500 entries.

- **Notes and history in exports on request.** Export option "Notizen und
  Verlauf in Bericht und Excel aufnehmen" (off by default).

- **Portfolio PDF for the underwriting file.** Address, limit, review
  points, review status, an accumulation/capacity table, and the screening
  qualification with page number on every page; exports follow the dashboard
  filter on request ("gefilterte Auswahl" / "ganzes Portfolio").

- **Site reports for several sites at once** (one PDF per site into a
  folder), and bulk "Neu analysieren" and "Prüfstatus setzen" in the
  location list.

- **Column chooser in the site table**: postcode, limit, deductible, review
  status, image date and EAL ‰ of exposure.

- **Machine-wide policy for IT.** A read-only `policy.json` in the
  operating system's machine-wide folder fixes update checks, AI (off,
  this computer only, or listed hosts), the agent gateway, API keys from
  environment variables, own Nominatim/Photon instances, the geocoding
  cache retention, Open-Meteo use, extra map hosts and integrated proxy
  authentication. Fixed settings show "Von deiner IT festgelegt"; a
  missing or invalid file changes nothing (`docs/admin-guide.md`).
- **Backup and restore.** Settings → Data → Datensicherung writes the
  database to a file you choose and restores one after a check (this app,
  schema not newer, intact); the current database is kept as a copy.
- **Clear the geocoding cache.** Saved address lookups can be deleted in
  the data settings; expired ones are now removed at start-up instead of
  staying as an offline fallback.
- **Open-Meteo switch and customer API.** The weather proxy for sites
  without a postcode zone can be switched off (provenance "no zone, no
  weather service") or use Open-Meteo's commercial customer API with a key
  kept in the OS keychain (`docs/risk-model.md`).
- **MSI and PKG installers.** Per-machine Windows MSI and macOS PKG targets
  next to NSIS and DMG, plus an admin guide and a data-protection template
  (`docs/admin-guide.md`, `docs/data-protection.md`).

- **Stock over time from every archived image.** A site's detail page now
  scans all archived Esri images of the lot ("Scan all images"), not eight:
  in the background, with progress, stop, and resume that counts only
  what is missing. Every vehicle the detector found is kept per image, so
  the threshold slider and the outline change the counts without another
  detector run. Copies of one capture are counted once. The chart shows
  one dot per image, the typical stock (median) and the highest count;
  only comparable images (0.25 m or finer, all tiles, roofs masked) enter
  these figures. Older images are counted inside the outline that applied
  when they were taken, where one is stored. Scans start per site only;
  the dashboard batch for 20 sites is gone. The risk model is unchanged:
  the hail EAL's stock range is rebuilt from the series by its old rules.
  See [docs/stock-over-time.md](./docs/stock-over-time.md).
- **Release pipeline for the vehicle detector (training tools).** A fixed
  evaluation protocol (`docs/detection-benchmark.md`, "Evaluation protocol
  (2026-12)"): count error through the app's mosaic pipeline as WAPE with
  site-level BCa intervals, paired comparisons with Holm correction, a
  test ledger that scores a release candidate on the test split once, and
  blind gold labels (`gold.py`) that check the model-assisted labels. A
  git label history (`snapshot.py`), a model passport per run with its
  lineage and data sources (`passport.py`, `licences.py`), an optional
  second proposer and vision-language reviewers from several providers
  that may only reject after they were scored (`vlm_review.py`), a release
  training recipe with several seeds, seam crops and a GPU job package,
  and `release_candidate.py`, which checks the release gates and writes a
  Hugging Face folder with model card, NOTICE and checksums. The workflow
  "Publish model to Hugging Face" mirrors a GitHub model release to the Hub
  through Trusted Publishing; the app still downloads from GitHub. The
  training tool tests now run in CI.
- **Quality record and range per archived image.** The image history
  shows nominal survey dates as month or year ("Jul 2018"), the stated
  positional accuracy, and marks an image that repeats a newer one (the
  same picture under two dates), which then counts once. Each count gets a
  range from the threshold ±0.10 and the lot edge ± the image's stated
  accuracy, drawn as a bar in the chart.
- **Image series on the map.** With a site selected, the layer panel
  shows each archived version with its stored vehicle count, steps to the
  older or newer image with two arrows, and draws the vehicles stored for
  that image at once, without a new detection. A readout compares the
  count with the next older image and the count basis. An image not yet
  counted is counted in a few seconds ("Count this image"), and "Compare
  with the older image" switches the map between two images every second.
- **State archive flights in the image series (NRW, Bayern).** Scanning
  a site in North Rhine-Westphalia or Bavaria now also counts the state's
  own archived aerial images since 2000 (up to 10 cm, with the flight
  day), next to Esri's archive. Where Esri carries a copy of the same
  flight, the copy is shown but counts once. The stepper and the version
  list on the map show these flights ("State archive"). The stock range
  of the risk model reads the Esri images as before.
- **Detector against hand counts.** The ranking tile measures how well
  the detector counts per class and source of image (state flights, Esri
  aerial, satellite) against the user's hand counts: bias, mean error,
  share within 20 %, whether the range holds, and the plan's bar (12
  sites, ±10 % bias, 80 % within 20 %). It also checks that a state flight
  and Esri's copy of it give the same count. Coarse images stay out of
  the figures; nothing enters the risk model.
- **Image series in the site report and a ranking of scanned sites.** The
  location report adds the counted state flights (NRW, Bayern) with their
  figures and licence attribution; counts from Esri images stay in the app
  until Esri's terms are settled, and the report says how many were left
  out. The new dashboard tile "Stock on archived images" ranks the sites
  whose image series was scanned by how far the highest count lies above
  the vehicles of the hail EAL or the declared value. Scanning stays per
  site; the risk model is unchanged.
- **Review images, evidence grade and used area.** Each counted image on
  the dashboard can be excluded with a reason, given a hand count or a
  note; reviews survive a recount. The figures add an evidence grade
  (insufficient, indicative, supported) and say whether the highest count
  is confirmed by a second image within 20 %. "Earlier outlines" keeps
  today's outline for older images before a chosen date. The map's new
  "Used area" layer shades 5 m cells by how often a vehicle stood there on
  the survey flights. None of this changes the risk model.
- **End-to-end tests run in the background.** `npm run test:e2e` keeps the
  app window hidden (no Dock icon, no focus change), so a run no longer
  jumps in front of other work. `DRM_E2E_SHOW=1` shows it again.

- **Canopies in the roof overlay from height data.** Where the state
  publishes its surface and terrain models as a coverage service (NRW,
  Hessen, Berlin/Brandenburg), the buildings overlay adds canopies and roof
  overhangs beside the footprints: raised, level surface joined to a roof,
  not higher than it and not sloping. They are drawn dashed and change no
  count; the mask keeps to the footprints. Image-based detection was tested
  first and rejected (shadows and walkways look the same from above). See
  `docs/official-buildings.md`, "Canopies from height data".

- **Local app follows `main`.** `npm run update:local`
  (`desktop-app/scripts/update-local-app.sh`) fast-forwards the main
  checkout to `origin/main`, reinstalls dependencies and native modules only
  when `package-lock.json` changed, builds, and with `--start` / `--restart`
  launches the app. It stops without changes when the main checkout is dirty
  or not on `main`. Coding agents run it after every push to `main`, so work
  from a worktree shows up in the local app.
- **Threshold preview on the map and stock trend of the portfolio.** In the
  layer panel, "Check the threshold on this image" counts the image the
  map shows at every detection threshold in one run; the slider then shows
  and hides the selected site's vehicles at once. The slider is shared with
  the image history chart and the new dashboard tile "Stock over time",
  which shows per year or two how full the counted lots were against their
  own usual stock (100 % = usual) and can start the count of the top 20
  sites. All of it is a view: stored counts and risk keep the standard
  threshold. See `docs/imagery-sources.md`, "Threshold preview on the map"
  and "Portfolio stock over time".

- **Settings explain themselves.** Each main settings card has an ⓘ with
  "What is it? / When to change it? / Limits" and a link to the matching
  section of the website docs in the app's language. The imagery ⓘ quotes a
  new measurement: compared with 10 cm imagery the app counts about 3 %
  fewer vehicles at 30 cm, 10 % at 40 cm and 23 % at 50 cm, and Esri shows
  only 30–50 cm imagery at about half of 200 sampled German dealerships
  (`docs/imagery-sources.md`, "Resolution and the vehicle count").
- **Website docs for non-technical readers.** New pages "Settings
  explained", "Glossary" (LLM, MCP, orthophoto, EAL, …) and "Aerial
  imagery"; the vehicle detection page describes the shipped model and its
  measured accuracy. Docs links accept `?lang=`.
- **Stock over time as a chart, with a threshold slider.** After "Count
  vehicles across image versions" the image history of a location shows the
  counts as a chart over time: a dot per image and a line through each
  image, or through the median or mean per year or per two years. A slider
  recounts table, chart and summary at another detection threshold (0.10 to
  0.80) at once, because each image is now counted at every threshold in a
  single detector run. The slider is a view: risk figures and the stock
  range keep the standard threshold. A count now covers up to eight
  archived images instead of four, so a stock range counted from now on
  can reach further back. Older counts show the chart without the slider
  until they are counted again. See `docs/imagery-sources.md`, "Vehicle
  stock across image dates".

### Changed

- **Sites with neither a count nor a real boundary are in no sum.** Their
  vehicles were the area of a 150 m circle divided by the space per vehicle
  (≈2,896 vehicles, 72.4 M€ each) and could outweigh the portfolio. The
  dashboard and the reports say how many are left out
  (`docs/risk-model.md`).
- **"Own values" and "calibrated" name what still is a default**: the zones,
  shares and loss amounts that come from the postcode loss table unchanged.
- **A report made while the analysis runs says so**: "Preliminary, 13 of 50
  sites analyzed" on the first page and in the export menu.
- Reports say that recorded hail protection is not considered in the hail
  EAL, and which sites the printed zone values apply to.
- The parameters page shows the detection threshold in force while the field
  is at its default: the installed model's own.
- Confirming a boundary shows a message with "Undo", the review on the map
  fits the boundary, and the boundary preview comes first in the site dialog.
- The portfolio comparison leaves declined sites out of its totals, like the
  dashboard.
- Contract data edited while a site is being re-analyzed are kept; the result
  used to put the old values back.
- **User guide with real screenshots.** Six new pages on the website (map and
  locations, a site in detail, dashboard, parameters, troubleshooting, worked
  example and audit trail), a larger glossary, and 30 annotated screenshots per
  language, taken from the app by `website/scripts/capture-docs.mjs`. Accuracy
  figures are those of the recommended model.
- **Hail EAL from a postcode loss table (`screening-0.6.0`).** The frequency
  is now the number of hail damages per vehicle and year of the site's
  postcode (8,321 postcodes, 2025 prices), with loss amounts from the same
  table; the guessed values are gone. Hail EALs fall to about a quarter on
  average. Values you changed yourself stay and take precedence. Results
  change once you recalculate. The table's data source is not documented, so
  the values still count as not calibrated (`docs/risk-model.md`).
- **"Fahrzeugwert" is the value per vehicle.** Such a column was read as the
  sum insured. An annual maximum indemnity is no longer read as the limit per
  event but stays unassigned, with a hint.
- **Report dates are in local time**, as date cells in Excel, and the PDF
  explains its formulas in words. The English CSV has additional columns and
  a row for each site that was not located (`ealStatus` = `notLocated`).
- **Declined sites no longer count in the sums.** Sites with the review
  status "decline" are left out of accumulations, capacity use and the
  portfolio sums (vehicles, exposure, hail EAL) on the dashboard and in the
  reports; both say how many. Accumulations are computed over the whole
  portfolio, also with a filter set, as the export already did.
- **Hail events count existing business only.** New business the event
  reaches, including sites without a business type, is reported apart and can
  be included; the notice to the dealerships never contains it.
- **Portfolio files follow the export choices.** A `.drm` export contains
  only the filtered sites, and notes, review reasons, the change history and
  the parameter log only when "notes and history" is ticked. The file is
  readable by the own account only.
- **Results know their parameters.** Every risk result stores an id of the
  parameters it was computed with. Results left over from other parameters
  are reported with a button to recalculate, sites analysed during a
  parameter change are rescored, and an export waits for a running
  recalculation.
- **"Calibrated" needs evidence.** The status can only be chosen with a
  source and a date, and changing λ, p or S afterwards takes it back.
- **Lot boundaries at the Bavarian border and without a vehicle count.**
  A site in Bayern near the border gets its parcel from Bayern's parcel
  map when the neighbouring state's cadastre has none at the point; a
  cached cadastre answer is used while that service is paused after
  failures; without a vehicle detection a point is no longer judged off
  the site (its parcel is kept instead of a 25 m marker); and a nearest
  lot used instead reports its own vehicle count.
- **Sachsen's orthophotos load in a fraction of a second.** The map and
  the vehicle count fetch Sachsen's aerial images from the state's
  pre-rendered tile service (WMTS) instead of its WMS, which took 6 to
  30 s per tile in December 2026. Its grid is offset from the map's, so
  each map tile is put together from the tiles it overlaps, at the same
  place for the map and the count. At the two deepest zoom levels, which
  the state renders on request, the map shows the next coarser image at
  once and sharpens it when the fine tiles arrive.
- **A rebuild no longer breaks the running app.**
  `scripts/update-local-app.sh` keeps the page and module files of the
  build a running app started with, so its pages keep opening ("This page
  could not be displayed" before) until it is restarted.

- **Website opens in English, and the user guide covers the current app.**
  The website no longer follows the browser language: it is English unless
  a language was chosen on the site or the link carries `?lang=` (links
  from the app keep the app's language). The user guide grew from 12 to 18
  pages, in English, German and French: lot boundaries, review and status,
  reports and exports, stock over time, accumulations and hail scenarios,
  and IT rollout and policy are new. Quick start, import format, hail risk
  scoring, AI features (was "AI memo & chat"), privacy, settings, glossary
  and vehicle detection were rewritten against the code: recognised import
  columns and the preview, calibration status and net figures, what each
  AI feature sends, the request rule for known servers, and the accuracy of
  the count as measured through the app's own pipeline. The homepage no
  longer names a model family the app does not ship.
- **Homepage names the vehicle model.** The published detection model
  (Dealer Vehicles OBB on Hugging Face) is linked above the headline, in the
  step "Count the vehicles" with its count error, and in the footer. The
  header, long titles and inline code now fit 320 px wide screens.
- **No vehicles counted at the inner walls of a hall.** The roof filter
  leaves 2 m at a building's edge for cars parked along the wall. Where the
  cadastre splits one hall into adjoining buildings, it left the same room
  at the inner wall, and a roof fixture there was counted. Existing counts
  change with the next recount.
- **The map shows every site when it opens.** The first fit to the portfolio
  could be cut off when the panels beside the map changed its width.
- **Homepage: the six-step window is back.** The window with the six steps
  of a portfolio run stands next to the headline again; each step now leads
  to its part of the page or of the user guide. The numbered areas on the
  screenshots gave way to the click demos.
- **Repository documents corrected against the code.** No behaviour
  changed.
  - `PRIVACY.md` and the data protection template no longer name NASA HLS,
    which the app never requested. They now name Esri's archive of earlier
    image versions with its hosts, the states' archives of earlier flights
    (Nordrhein-Westfalen, Bayern), the height-model services
    (Nordrhein-Westfalen, Hessen, Berlin, Brandenburg), the one-time
    download of the postcode outlines for the hail zone layer, and a
    licensed hail provider's address when one is set up.
  - `SECURITY.md`: the proxy sign-in prompt also appears when the app
    window is in the background; a challenge is refused only without any
    app window.
  - `docs/risk-model.md`: the renewal import matches the contract number /
    site ID first; the business type does not decide what accumulates; a
    station year needs 120 valid days in April–September besides 180 in
    the year; the CAPE source is the historical forecast API.
  - `docs/detection-benchmark.md`: roofs are masked before the boundary
    filter, with official and OSM footprints.
  - `desktop-app/README.md`: `npm ci`, the installer targets (pkg and msi
    included), the current boundary cascade (v17), YOLO11s-OBB with hard
    NMS, and portfolio questions in place of the removed natural-language
    query. `ARCHITECTURE.md` and `training/README.md` no longer present the
    VisDrone-trained YOLOv26 as the current model.
  - Interface labels are quoted as the English interface shows them
    ("Save & recount vehicles", "Recount vehicles", "Check threshold",
    "Backup", "Proxy sign-in", "Site questions on the aerial image"), the
    gateway's seven control tools are counted as seven, and the AI record
    book's four entry limits are listed.
- **Homepage shows the app instead of describing it.** The hero has a
  screenshot of the app on the public sample portfolio (a lot outlined from
  cadastral parcels, the vehicles counted on it) in place of the drawn
  window, and the six feature cards became three steps with crops of the
  real screens: boundary with its confidence, vehicle detections, and the
  hail calculation with its formula. The pictures follow the page's language
  and colour scheme; their caption names the imagery source and says that
  the hail figures are screening estimates with placeholder values.
  `website/scripts/capture-screenshots.cjs` re-shoots them from a running
  app.
- **Hail scenarios that can be worked with.** The section stays in the
  layer panel; what it does changed
  ([methodology](./docs/risk-model.md#generated-and-drawn-storms)):
  - The settings change the generated storm on the map at once instead of
    only the next one: the same storm (same seed and place) stronger,
    turned, faster or longer, with the figures following. "Roll again"
    draws another storm day.
  - Direction, speed and duration are free (sliders) instead of four
    directions and three speeds; the strength says what it stands for (hail
    class, cell width, damage rate from the parameters).
  - New: "Least favorable track" searches straight tracks through the
    locations and pairs of them for the one with the largest stress-test
    loss. A search over candidates, not a proven maximum and not a PML; the
    card says how many tracks were compared.
  - Event card: the timeline spans the card and marks when locations are
    hit, a button jumps to the next hit, and all reached locations are
    listed, by time or by loss (before: the first twelve).
  - On the map the track has a light casing and an arrowhead, and a new
    storm is framed clear of the cards. Path, strength and return period
    are toggle groups; the two modes are called "New" and "Open".
  - At the default settings generated storm days equal those before
    (`hail-sim 1.1`); a storm from a start point now uses the set speed and
    duration (50 km/h, 120 min) instead of 45 km/h for 90 min.
  - Accessibility: sliders are named by their visible label for screen
    readers (a `<label for>` does not name a slider thumb), the card's
    "Details" toggle reads its visible heading, and the hail e2e test runs
    axe with the section and the card opened.
- **Settings open on what matters.** Each tab starts with one card open
  (General, AI assistant, Hail data source); a card whose state needs the
  user opens too (no detection model, a waiting update, a gateway that is
  on but not running). Folded cards name the current value, the hail
  provider list folds inside its card, and a card the user opened or
  folded stays that way across tab changes until the app is closed
  ([rules](./docs/ui-system.md#folding-progressive-disclosure)).
- **Main-process services sorted into domain folders.** The flat files in
  `desktop-app/src/main/services/` moved, with their tests, into `analysis/`,
  `search/`, `boundary/`, `parcels/`, `geodata/`, `imagery/`, `hail/`, `io/`,
  `ai/` and `core/` (map in `desktop-app/src/main/services/README.md`). Only
  import paths and path references in docs changed; no behaviour change.
- **Boundary cascade v17.** A review of how sites are outlined, measured
  on the frozen sets of November (68 reference lots, 91 labelled
  directory sites), led to five narrow changes
  ([methodology](./docs/boundary-model.md#cascade-v17-december-2026)):
  when the point lies on a plot with another house number and the
  dealership's address lies across the road with a clearly larger lot,
  the site starts there and goes to review; a site that reaches beyond
  the aerial image goes to review ("siteBeyondImage"); a further address
  added in the editor is kept on the location and its parcels join later
  automatic runs; the vehicle hull reaches 120 m instead of 80 m; the
  wider image is centred on the site found so far. Of 159 sites 28 instead
  of 29 come out wrong, 12 instead of 13 of them unflagged; 4 more correct
  sites are flagged. On 50 new, blindly labelled directory sites v17
  scores as v16 (36 of 45 fine, one wrong result unflagged), so the gain
  is in-sample. The detail view says when a boundary was computed by
  an older version and offers to recompute it. The ground-truth export
  (`scripts/export-boundary-groundtruth.mjs`) now reads the per-location
  table of schema 6, multi-part outlines and confirmed boundaries.
- **Scanned image series inform the boundary.** When a site's image series
  has been scanned, a new analysis reads the archived images for its
  outline: a joined parcel no archived image shows in use leaves, and a
  bordering parcel in use with the site on most images joins
  ([methodology](./docs/boundary-model.md#archive-images)). Checked
  unchanged on 45 blind sites: 38 instead of 36 fine, none worse. Without
  a scanned series nothing changes.
- **Proxy sign-in prompt.** A proxy that asks for a user name and password
  (Basic, Digest) now gets a prompt in the app window instead of a silent
  refusal; the password is never saved or logged, "Für diese Sitzung
  merken" keeps it in memory until quit, and the policy key
  `proxy.prompt: false` restores the refusal (`docs/admin-guide.md`).
- **The proxy prompt reaches every part of the app.** The app's own
  requests (geocoding, imagery, cadastre, weather) never raised the
  prompt and failed with "407"; they now sign in through it, the map tiles
  reuse that sign-in, and the dealer directory download asks as well.
- **A background analysis can ask for the proxy password.** The prompt
  also opens when the app is not in front (the window flashes or the Dock
  icon bounces) instead of being refused; a request waiting for the answer
  no longer times out underneath it, and a cancelled request closes it.
- **Clearer proxy refusals.** After "Abbrechen" or two minutes without an
  answer the same proxy is not asked again for 30 seconds; requests then
  fail with "Anmeldung am Proxy fehlt oder wurde abgebrochen" instead of
  "Nominatim 407", and a correct remembered sign-in is no longer thrown
  away when two parts of the app ask at the same moment.
- **Screening run limits are settings.** The AI step's limits (requests,
  aerial images, failures in a row) can be set in the AI settings; the new
  policy key `screeningRun` can only lower them, and the run's dialog shows
  the limits that apply.

- **Coverage ratchet raised** to lines 63 %, statements 61 %, functions
  52 % and branches 52 % (measured 63.7 / 62.0 / 52.5 / 52.6 % after the
  component tests and the role-review fixes).

- **Batch analysis runs in the background process.** "Stop" now aborts the
  sites in flight (their requests and the detector stop at once, they stay
  queued for "resume"), and reloading the window no longer ends a run: the
  portfolio takes over the results when it opens again.
- **Re-analysis runs in the background process too.** "Analyse again" for
  several sites (or the whole portfolio) is a job like the batch analysis:
  "Stop" aborts the sites in flight, a window reload no longer ends it, and
  manual or confirmed outlines, manual counts, notes, review decisions,
  site answers, the history, hand counts and earlier outlines are kept; a
  report AI commentary stays stored but is marked outdated when the risk
  changed (before, these three were dropped). A site with a manual count is now
  scored with that count after a re-analysis (before, the new run's
  automatic count was scored next to it), and "Retry" on such a site
  re-analyses it keeping its corrections.
- **Faster report exports of large portfolios.** Reports, the read-only
  view and the comparison load the saved portfolio without vehicle boxes
  and earlier outlines (5,000 box-heavy sites: 0.4 s instead of 2–5 s;
  `docs/performance.md`). Merging a portfolio file rescores the merged
  sites in one call.
- **Faster parameter changes and exports for large portfolios.** A
  parameter change rescores all sites in one call without vehicle boxes or
  outlines (5,000 sites: 1.3 MB instead of 139 MB); exports name the saved
  portfolio and the selection instead of sending it (`docs/performance.md`).
- **Accumulations in filtered exports.** A filtered PDF, Excel or read-only
  view computes accumulations over the whole portfolio and shows those of
  the selected sites, and says so in its notes; before, only sites within
  the selection were grouped.
- **Contract number / site ID, parameter log, combined site report.** New
  optional import field "Vertragsnummer / Standort-ID" (contract tab, table
  column, exports; a renewal matches by it first). The editor short name is
  also set in the Settings. Bulk review status takes an optional reason. Every
  portfolio-wide parameter change is logged (who, when, old → new,
  calibration status; parameters page, Excel/PDF with notes and history).
  Site reports can be exported as one PDF with a contents page. The CSV export
  has the net columns. An estimated hail zone without weather data is labelled
  "keine Zone, kein Wetterdienst" / "Wetterdienst nicht erreichbar".
- **Net view of the hail EAL and the loss scenario.** The site detail, the
  Excel export and the PDF show the EAL and the loss scenario net of the
  site's deductible (per event) and maximum indemnity next to the gross
  figures; the map's accumulation tooltip and the cluster table carry the
  net scenario. The net EAL is a stated approximation
  (`docs/risk-model.md`, "Net view").
- **Calibration status of λ, p and S.** Parameters → Hail EAL sets
  placeholder, own values or calibrated, with source and date. The
  placeholder notice, the 60 % confidence cap (lifted only when
  calibrated), the site detail, the EAL tile and every export follow it;
  edited λ, p or S count as own values. The default stays "placeholder".
- **Sum insured in the contract tab.** The declared value is shown and
  editable, the counted exposure is set against it as a screening hint on
  possible under- or over-insurance, and a site can have its own value per
  vehicle instead of the portfolio's.
- **Hail zones named as an own zoning model.** Site detail, site report and
  exports print "own postcode zoning model (as of 2024), not a GDV or
  tariff zone" instead of "postcode table"; "K-Kasko · Mittel" now reads as
  a hazard level derived from the zone, not a tariff class.
- **One name per figure.** "Höchstentschädigung" (maximum indemnity)
  replaces "Produktlimit"; the map and the read-only view call the
  accumulation figure "Schadenszenario N %" (from the parameter) instead of
  "Nat-Cat-KPI", "Wert" or "Hagel-Score".

- **Neutral screening messages, one accumulation definition, one term per
  thing.** The underwriting messages no longer name prices or reinsurance
  decisions ("check the need for reinsurance", plus a line that they are
  screening hints); they use the dashboard's accumulation (chained, new
  business included). The EAL share note needs at least 5 counted sites and
  is a warning, not critical. The EAL tile says "per year", shows its full
  explanation and labels the archived-image figure as such. Terms: Exposure
  (Fahrzeugbestand), Wert je Fahrzeug, Bildreihe, Zeichnungskapazität,
  Stellplatzkapazität, Fahrzeugerkennung, Erkennungsschwelle (`docs/ui-system.md`).

- **Agent gateway: three more read tools, every tool call recorded.** MCP
  hosts can read the portfolio comparison (`compare_portfolios`), the change
  report from stored data (`change_report`) and which locations a hail event
  reached (`event_exposure`); every MCP tool call and A2A skill is filed in
  the AI record book with tool, argument summary, caller, result size and
  duration (`docs/agent-protocols.md`).

- **AI evaluation set.** Column mapping, scenario from one sentence and the
  sorting of a dealership's reply are scored against 46 frozen, invented
  cases (accuracy, unclear rate, partial score); `npm test` checks the
  scorer offline with fake answers; `npm run eval:ai -- --provider … --model …`
  scores a real model on request (`docs/ai-features.md`).

- **AI record book fit for model governance.** Each entry now carries the
  model id the provider reported, input/output/cached tokens, a
  prompt-template id with version and hash, and the location for site
  features. Retention is adjustable (default 5,000 entries instead of 500,
  optional maximum age); clearing leaves one entry noting it. Chat answers
  and the memo and dealership-reply notes name the model that wrote them.

- **AI requests: retry, cancel and caching.** One retry on 429/503/529, the
  abort signal reaches every provider call, JSON agents use temperature 0.1
  on local and custom servers, and Claude caches the stable part of the
  chat prompt (`docs/ai-features.md`, "Requests, retries and cost").

- **Small local models.** "Test connection" probes the context window, image
  input and JSON answers; the chat sends a 4,096-token model only the top
  locations, and features the model cannot serve are hidden, with the
  reason shown in Settings → AI.

- **Removed: the unused natural-language portfolio query.** Its page was not
  reachable any more; the chat answers such questions.

- **UX review fixes (ux).** The hail zone shows as a badge in the location
  list; the map's review notice and the Dashboard's "Review" button count the
  same queue and open the same review run; the site dialog is wider from
  1024 px and has "Confirm boundary" in its header; the site table follows
  the key figures on the Dashboard and the top ranking is a wide tile;
  switching portfolio keeps the current page; the first-start empty state is
  single, with "Import file" as the main action and sample data on the
  Dashboard too; the detection threshold sits under "Advanced" and the
  boundary confidence has an explanation; legend and layer panel fold each
  other; map export buttons read "Save image" / "Copy image"; native `title`
  hints became tooltips; new `inline` button size.
- **Imagery licences of Bremen, Mecklenburg-Vorpommern, Bayern, Sachsen
  and Saarland verified.** The orthophoto licences were checked on the
  providers' own pages and service metadata (2026-12-12) and are now marked
  verified in `training/licences.py`, with the source of each check, so
  the licence gate of a model release no longer blocks on them. Bremen's
  source note now reads "© GeoBasis-DE / Landesamt GeoInformation Bremen",
  and Bayern's orthophotos name "www.geodaten.bayern.de" as the provider
  asks, in the training notice and in the app.
- **Sample datasets live in this repository.** The German car dealership
  dataset (10 to 500 OpenStreetMap locations as CSV and Excel, ODbL 1.0)
  moved from the separate repository `JanisKre/dealership_dataset` to
  [`datasets/`](./datasets/README.md), together with its subset script;
  CI checks that the subsets still match the 500-record file. The app's
  link in the empty location list, the website downloads, the READMEs and
  the training studio texts point to the new place. Releases up to 0.7.0
  still link the old repository.
- **Sample data ships with the app.** "No portfolio at hand?" in the empty
  location list no longer opens a GitHub page (unreachable while the
  repository is private) but offers the five CSV samples from `datasets/`
  and opens them in the usual import dialog, offline.
- **Map overlays take less room.** The map attribution stays on one small
  line and shows in full on hover or keyboard focus. With the assistant
  open, the folded legend and layer panel sit left and right as small
  headers instead of two full-width bars, and opened they keep the width
  they have on a wide map.
- Dependencies: Electron 45 (Chromium 156, Node 24) and react-day-picker 10
  as major updates; 15 minor/patch updates for the desktop app and the
  website, among them better-sqlite3 13.2; two GitHub Actions
  (dependency-review-action 5.0.1, scorecard-action 2.6.0).
- Model check and log rotation read the size of the open file instead of
  asking by path first, so the file that is checked is the one that is then
  hashed, written or rotated (CodeQL `js/file-system-race`).
- CI installs the Electron binary once before the macOS and Windows tests.
  The parallel test workers used to start that download at the same time,
  which failed on Windows now and then ("Electron failed to install
  correctly").
- Dependencies (Dependabot, December): Electron 45.4.1, lucide-react 1.79.0
  (app and website), recharts 3.11.1, fast-check 4.11.0, and
  codeql-action/upload-sarif 4.39.4.
- Dependencies: i18next 27, react-i18next 18 and leaflet.markercluster 2
  as major updates. The map's cluster buttons keep their name in the
  interface language ("12 Standorte, höchste Hagelzone 4") through the
  plugin's new `clusterLabel` option instead of its English "12 markers";
  cluster animations no longer depend on the plugin's stylesheet.
- **One UI system after a full live test.** Five test agents clicked through
  every page, dialog and control (EN/DE, light/dark, wide and narrow map);
  about 160 findings were fixed and re-tested in two rounds. The renderer now
  uses shadcn/ui components only: every fold is the new `ui/collapsible`
  (`common/FoldableCard` for cards, `common/Disclosure` for sections), with
  one chevron; one-of-N choices are `RadioGroup`/`ToggleGroup`/`Select`;
  the slider is Radix; dates are picked with `ui/date-picker` (no native
  date field showing the system's format); menus, suggestion lists and the
  marker popup are `DropdownMenu`, `Command` and React components. Raw
  buttons, `<details>` and arbitrary font sizes are gone. Dates show in one
  medium format per language (`isoDate`), numbers in the UI language, and
  internal error codes never reach a toast. Field edits autosave with the
  header's "Autosaved · time" and no toast. Map cards stack in one column on
  a narrow map without covering each other or the attribution. A stored AI
  key can be removed in Settings (new IPC `settings:deleteLlmApiKey`).

- **AI settings without the "For IT and integration" group.** All five
  cards of the AI tab (language model, site questions, AI record book, MCP
  data sources, agent gateway) now sit on one level and start folded, with
  their status badge and a one-line summary; a click opens a card. The
  language model card opens by itself when you arrive from the AI setup
  prompt.

- **Stock over time no longer waits a minute per location.** The count
  across image dates asked OpenStreetMap for the roof mask without a time
  limit; with the public Overpass servers busy that took about a minute per
  location before the first image. It now uses the analysis's limits (OSM
  where cached, official footprints for 5 s): a location with six images
  took 12 s instead of 73 s with its imagery cached. A large lot whose
  images are not cached yet still takes about 20 s per image for the tiles.

- **Settings in plain language.** Every option says what it changes for the
  user, with jargon only in brackets (de, en, fr). The AI tab is called
  "AI (optional)", and MCP servers and the agent gateway sit under "For IT
  and integration", folded unless one of them is in use.

- **Release SBOM lists what the installer ships.** The CycloneDX SBOM of a
  release now covers the production dependencies only, without dev tools
  such as eslint and electron-builder. `npm sbom` had refused the full tree
  because of intended minimatch overrides, which stopped the macOS build of
  v0.7.0 before upload.

### Fixed

- **Vehicles on a lot shared by two sites are no longer counted twice without
  a word.** Both sites enter the review queue, and the dashboard and the
  reports say how many vehicles are counted more than once
  (`docs/risk-model.md`). The sums themselves stay until you correct them.
- Import: a workbook with several sheets of locations says so and lets you
  pick the sheet; an amount or vehicle count in a cell merged over several
  rows counts once; "Nr." behind the street, "Postleitzahl", "Straße und
  Hausnummer", "PLZ / Ort" and "Gesamt-VS" are recognized; and an import asks
  where to go when the open portfolio only holds rows without a position,
  instead of joining and renaming it.
- Import: "2,698 Mio" is read as 2,698,000, a running number ("Lfd. Nr.") is
  no longer taken for the site ID, "Kunde" is recognized as a name, and a
  column recognized wrongly can be assigned to another field.
- The evidence memo no longer lets a wrong hail zone pass when it is 1 or 6,
  the ends of the scale.
- Initials entered shortly after a review decision are added to it.
- The keys E and N work on the map while a button has the focus, Enter no
  longer confirms a review from a focused button, and the focus returns to
  the opener when a dialog is closed with Esc.
- Contract values are shown in the normal text color.
- **A missing aerial image is no count of 0.** When no image could be loaded,
  the site showed "0 vehicles". It now reads "not counted, image unavailable"
  in the list, the detail, the dashboard, the review queue and every export,
  with a button to re-analyze. Portfolios analysed earlier are corrected as
  well; exposure, EAL and sums do not change.
- **A recount of the same outline gives the same number.** The analysis may
  centre its image on the lot, the recount after a boundary edit always
  centred it on the address point, so a few vehicles differed (590 and 594).
  The count now keeps its image frame and a recount uses it. Counts stored
  before this version have none: their first recount can still differ.
- **A hail scenario no longer survives a change of portfolio**, nor do a
  paused review run and the summary of a screening run.
- **The net EAL names only the terms it applied.** It said "net of deductible
  and maximum indemnity" even when the deductible was text such as "2 %",
  which the app cannot calculate with. App and reports now say so.
- **Undoing the only unsaved boundary edit closes it**; "Save & recount" no
  longer stays open for nothing.
- Dashboard: the loss scenario column of the accumulations shows at the
  default window width (the numbers of
  locations and vehicles give way), declined sites are
  marked in the table and the top locations, custom dashboards no longer say
  "whole portfolio" while a filter is set, the exposure tile names the share
  that is sums insured, and the ⓘ of the largest accumulation no longer shows
  placeholders.
- A site whose vehicle count was set to 0 by hand no longer explains its hail
  EAL of €0 with an area estimate.
- The hail event card says that its loss is gross. Locations without an EAL
  read "no EAL · 0 vehicles" instead of "Hail EAL 0 vehicles".
- The import no longer warns "only the street found" when the address search
  puts the name of the business before the house number.
- The parameter history records the calibration status in effect ("own
  values" after an edit), and the change history the underwriter's answers to
  the site questions.
- The site's sources, the site report and the portfolio reports name the
  version of the vehicle detection model; the reports also name the app's.
- **Declined sites and filters follow one rule on the dashboard.** Custom
  dashboards leave declined sites out of their figures and charts and say how
  many; tables and rankings mark them. The accumulation review notes are
  computed over the whole portfolio also with a filter set, like the KPI and
  the accumulation table; so is a site's share of the hail EAL. The totals on
  the parameters page, the group note of a site with its reinsurance hint, the
  figures the chat receives or computes and the portfolio summary for
  connected AI agents leave declined sites out too and say how many.
- The methodology in the reports prints the shares of the damage classes with
  enough digits to recalculate the EAL (0.39975 instead of 0.4), and the
  boundary-confidence threshold says that it includes its own value.
- "Boundary sources do not sufficiently agree" no longer appears for a site
  whose outline had no second source to compare with. The confidence figures
  are unchanged.
- The CSV export ends with the detection model and the app version
  (`detectionModel`, `appVersion`).
- French texts address the user as "vous" throughout and say "scénario de
  sinistre"; English reports use US spelling ("analyzed").
- The map opens where it was left after a restart; it always showed all sites.
  It fits the portfolio only when the last view belongs to another one.
- Layout: "Copier l’image" is no longer cut off in the French layers card, the
  boundary suggestions align area and confidence as columns, and the
  description on the parameters page has its full width.
- "Save" is disabled while the field for a manual vehicle count is empty, and
  the typical stock is shown in whole vehicles.
- German and French reports no longer contain English source and limitation
  lines or internal names, and the site report no longer cuts the list of
  limitations at 16 lines. Common analysis errors appear in the language of
  the app.
- The English Excel export with notes and history failed for sites with a
  change history.
- The portfolio comparison swapped same-named branches of a chain; it now
  pairs by contract number, id, address and then name.
- The change history records counts replaced by a count on another image and
  changes of the value per vehicle; a reason typed after a review decision no
  longer adds a second entry. The analysis date in exports no longer moves
  with a contract edit.
- An image series scan stayed on "running" after switching portfolios, and
  could write rows for a deleted site. A cancelled request now stops its
  download.
- The database kept aside by a restore is no longer deleted by the rotation
  of migration backups.
- The hail history in the site report uses the same station as the dialog;
  a placeholder hail zone is no longer called "estimated from weather data";
  the import message counts only sites that were analysed; all hail shares at
  0 are refused; the follow-up date is the local day; imported storm times
  without a zone are read as UTC.
- **Berlin's 2025 aerial image loads again.** The state's service renamed
  the layer of the spring 2025 orthophoto (`dop20_2025` → `dop_2025`) in
  December 2026 and answered the old name with an error document, so the
  map stayed empty and the count failed with "unsupported image format".
- **Risk review fixes (December 2026).** A chosen licensed hail source that
  fails (error, timeout, no key, no hail value) is now recorded on the risk
  as a fallback with the limitation "Selected hail source … failed
  (reason); the screening model scored hail instead", instead of a silent
  screening score. Sites counted by the fallback detector no longer show a
  utilisation (and an "Overcapacity" alert) derived from the lot area. Group
  and accumulation mean hail scores leave unanalysed sites out. A
  reinsurance threshold of 0 counts as not set. The evidence of a failed
  weather lookup no longer describes a CAPE answer. Radar hail days count
  each 5-minute scan once. Details in `docs/risk-model.md`, "Corrections
  (December 2026 review)".

- **Core review fixes (December 2026).** Import: adding locations no
  longer drops a new row once two analysed lots of one dealer lie close
  together; a town that is part of the street name ("Lindenstraße" /
  "Linden") is kept in the composed address; a value column never names a
  location; coordinates split by unquoted decimal commas are ignored with a
  note; an address check no longer lands on a row edited meanwhile.
  Analysis: a status-200 tile that is no image is neither cached nor fails
  the capture; a total imagery outage takes the no-image path (fallback,
  no "0 vehicles"); a capture that stepped down a zoom level says so in its
  provenance and limitations; image series name the model that actually
  counted; a batch stopped and replaced by a new one ends for its caller,
  and its late results are neither lost nor replayed after acknowledgement.
  Edits: a quick second boundary edit, undo or parameter change is no
  longer overwritten by the older answer. Storage: switching portfolios
  keeps the errors of queued rows; a deleted portfolio is not saved back by
  its running batch; closing during a parameter rescore waits for it;
  batch PDF names never collide; a portfolio file with a byte order mark
  opens.
- Proxy sign-in: the start-up sign-in for map tiles no longer takes a cached redirect for a sign-in, and both search boxes say that the proxy sign-in is missing instead of "Photon unavailable".
- **UI review fixes (wave 4).** The screening run no longer offers the AI
  step when no AI provider is usable (the checkbox stays, disabled, with a
  reason). Tab after editing "Höchstentschädigung" or "Vertragsnummer"
  moves to the next field instead of the dialog. The initials field shows
  saved initials on the first open. The EAL ⓘ and the parameter change log
  name the calibration status in words ("Kalibrierungsstatus: Platzhalter
  → Eigene Werte"). Exports, comparison and limit messages say
  Versicherungssumme / Höchstentschädigung instead of "Deklarierter Wert" /
  "Limit"; limit messages name the scenario percentage. Renewal import: the
  business type applies to added sites only (an updated site keeps its own
  unless the file has a column for it), is not required when nothing new is
  added, and the button says "4 aktualisieren, 1 neu importieren"; the
  "Nur mit Hinweisen" filter counts only rows that show a hint, and a repair
  suggestion that found only the street says so. Budget fields refuse an
  out-of-range value like the parameter editor (stored value back, with a
  message). Smaller layout fixes: toggle groups, the bulk bar, the import
  preview columns, the site dialog header, the image-series source column,
  the comparison delta (neutral colour, 0 shown), map notices on a narrow
  map, and the accessible names of "Bild speichern" / "Bild kopieren".
- **A "Versicherungssumme" column no longer fills the limit too.** The
  import mapped it to both the sum insured and the maximum indemnity, so
  exposure equalled the limit and raised "limit reached". Each header alias
  now belongs to one field and one column never fills two fields;
  "Insured Value", "TIV" and "Sums insured" now map to the sum insured
  (they went to the limit since UW-20).
- **Vehicle count no longer hangs.** If the detector process dies while
  loading the model or a window gets no answer within 120 s, the site
  shows an analysis error naming the model, and the next count starts a
  fresh process.
- **Older portfolios are checked on load.** Stored locations are validated
  instead of trusted: a value that no longer fits (an old field, a stored
  box without a score) is removed and the rest of the location kept; a
  location without a valid position goes back into the analysis queue.
  Each repair is logged.
- **Roof overlay: one outline per roof.** The overlay "Buildings (roof
  mask)" drew some roofs twice or in pieces, and joined neighbouring roofs
  into one. Three causes: a building near a tile edge of the nationwide
  building tiles kept the rim the next tile shows of it as a second
  footprint; pieces at a tile edge were joined when a corner of one lay on
  the other, which also joined garages that only share a wall; and
  footprints of several sources were compared by the buildings' centres, so
  an L-shaped building was drawn once per source and a building in a
  courtyard or with an extension was dropped. Footprints are now compared by
  the area they share. At twelve stored sites the overlay drew 54 pairs of
  overlapping roofs (9,854 m² twice) and now draws one pair that overlaps by
  1 m². The roof mask of a new count uses the same merged footprints, so a
  state footprint with an extension the tiles lack is masked now; no stored
  detection lies on such a roof. The legend says that the outlines are
  footprints, which roof overhangs and canopies lie outside of. See
  `docs/official-buildings.md`, "Buildings at a tile edge" and "One outline
  per roof".
- **Parcels and Address work without picking a location first.** After a
  start no location is selected; "Edit boundaries" from the layer panel
  then offered the Parcels tool, the cadastre overlay showed parcels, and
  every tap on them did nothing, without a message. The two tools now
  select the location whose outline is in view (the nearest to the centre
  of the map when there are several). With none in view a tap says that a
  location has to be selected, and a tap while the parcels are still
  loading says so instead of "There is no parcel at this spot".
- **Boundary editing: parcels and further addresses.** A tap on a narrow
  strip parcel (under 1 m wide on average) reported "added" and changed
  nothing, and such a parcel could not be taken out of an outline either:
  the sliver filter dropped it. A second tap on the parcel just added or
  taken out now steps back exactly, also where the outline covered part of
  it before. The parcel under the pointer shows green or red for what a tap
  would do, and taps only act with the Parcels tool, no longer with Address.
- **Address lookup no longer waits on the state's service.** A further
  address is read from the parcels the editor already shows; a new lookup
  around the address took up to 106 s (Petershagen, NRW) or came back empty
  while Niedersachsen's service was down (Stolzenau).
- **Address search no longer spins for minutes near a state border.**
  Adding "Dingbreite 6" to a dealership at "Dingbreite 5" in Petershagen
  (NRW) kept the search loading for about 105 s, on every try. The rough
  state rectangles overlap there, the cadastre and address services of
  Niedersachsen were asked first, and they were down: six timeouts of 15 s
  for the parcels and one for the house coordinate before NRW was asked.
  The candidate states are now asked at once and the state that holds the
  point answers without waiting for the others: 1.3 s for the same search.
  The same lookup serves the analysis and a tap on a parcel beyond the
  loaded area, so they no longer wait on a dead neighbouring service
  either, and right at a border the parcels of the state that holds the
  point now win over a neighbour's. See
  `docs/boundary-model.md`, "Points near a state border".
- **A cadastre service that is down costs 30 s instead of 90 s, and is
  reported as down.** A request that got no answer within the timeout is no
  longer sent two more times (measured in Niedersachsen with both of its
  services down: 77.5 s → 25 s). And where the service of a location's own
  state failed while a neighbouring state answered "nothing here", the
  editor said "no parcels" and the analysis lacked its note to re-analyse
  when online; both now report the cadastre as unreachable. See
  `docs/boundary-model.md`, "When a state's service is down".
- **One save prompt instead of one per edited location.** Unsaved boundary
  edits share one prompt with "Show next"; the prompts no longer pile up
  over the map. A framed lot stays clear of the notices and the open layer
  panel, and the layer panel no longer hides the editing notice's "Done".

## [0.7.0] – 2026-11-23

### Added

- **Roof mask: nationwide building tiles.** The roof mask of the vehicle
  count now also reads the building layer of basemap.de Web Vektor (BKG,
  CC BY 4.0): every state including Hamburg and Saarland, the building
  function everywhere, 0.04–0.4 s per tile instead of 0.3–20 s per state
  request. State services and OSM still add what only they have. Car parks
  are now recognised in the states whose own service has no function. More
  roofs are masked where the state service was late or missing, so a new
  count of such a site can be lower; stored counts are unchanged. See
  `docs/official-buildings.md`, "Nationwide building tiles".
- **Buildings overlay (roof mask).** A new overlay in the layer panel draws
  the building footprints the roof mask uses around the selected location:
  filled roofs whose detections are removed, dashed car parks and parking
  decks whose vehicles count, with the building function in the tooltip.
  It covers the whole lot and appears at once (0.02–0.3 s); slower sources
  join as they arrive. The legend gives the footprints and their sources,
  what is still loading or did not answer, the detections the count removed
  and how many stored detections lie on a roof drawn now. Display only, no
  change to counts or risk. See `docs/official-buildings.md`, "Map overlay".
- **Count on the image the map shows.** When the map shows another image of
  the selected site than the counted one (an archived Esri version or a
  newer automatic choice), the layer panel offers "Count vehicles on this
  image". The new count replaces the stored one and rescoring follows; a
  manual count and the counts across image dates are kept, and a later
  boundary recount stays on that image. The count is made at the finest
  zoom that shows the image seen (a version can keep an older aerial at
  z20). Images coarser than 0.25 m are counted with the detector's warning.
  See `docs/imagery-sources.md`, "Counting on the image the map shows".
- **Switching image versions, reworked after a full test.** Tested on six
  sites (Saxony, Bavaria, Berlin, Hesse, Baden-Württemberg, Salzburg; about
  45 versions):
  - Vehicle dots counted on another image than the one shown are drawn
    faintly, and the layer panel names the image they come from.
  - A pinned version is described by its own image at the map centre
    (`imagery:waybackImage`), also beyond the listed versions; the image
    history's "Map" button no longer leads to "Esri version of …" without a
    date.
  - Selecting another site returns to the automatic image; a list from the
    previous place is greyed out until the new one arrives.
  - The version list is ordered by capture date; counted and automatic
    image share one entry when they are the same.
  - Counting on an older, coarser or undated image asks first. The notice
    gives the hail EAL before and after and the roof-mask removals, and can
    undo the count. A count of 0 reads "0 vehicles", not "no vehicle count".
  - The image history merges z20 and z19, so it lists the newest satellite
    scenes the map offers (Dresden: 2023–2026 were missing).
  - Counts across image dates use one roof-mask answer per run, retry
    images with failed tiles or a zoom fallback, mark counts that are not
    comparable, and give the reason for "–".
  - Readable image names ("Dresden2020 · Esri version of 16.03.2022"),
    thousands separators in counts.
- **As-if history.** A new dashboard tile applies the real storm days stored
  in the app (historic days from the DWD radar climatology, the radar
  archive, imports with a time) to today's portfolio: loss per year as a
  chart, the worst day and year, and per day the locations reached, with a
  jump to the replay on the map. Only loaded days are evaluated, so the tile
  proposes days worth loading (hail days at the DWD stations nearest to the
  locations, ranked by the exposure near them) and loads them one by one or
  five at a time. Years without a loaded day are shown as not checked; no
  annual mean, return period or PML is derived. A stress test with the
  scenario damage rates: the hail EAL is unchanged. See
  `docs/risk-model.md`, "As-if history".
- **Capacity per accumulation and hail zone.** "Largest accumulations" shows
  how much of the capacity per accumulation (the reinsurance threshold) each
  accumulation uses and what is left. Parameters → "Portfolio, PML &
  scenarios" has a capacity per hail zone (0 = none); where one is set the
  zone tile lists exposure against it. The site detail says what one
  location adds to its accumulation: exposure with and without it, its share
  of the capacity that was still free, and whether it links two
  accumulations. Capacities are limits set by the underwriter; scores and
  EAL are unchanged. See `docs/risk-model.md`, "Capacity per accumulation
  and hail zone".
- **Site questions.** A checklist per location in the detail dialog (tab
  "Gelände"): hail nets, canopies, parking deck, share of vehicles in the
  open, does the boundary fit, construction, is it a dealership at all.
  Answered by the underwriter or as the dealer states; works without AI.
  Optionally an engine answers the same questions on the aerial image: the
  OpenAI or Gemini Decisions API, a SystemOne/Jev server (TypeSafe, or
  self-hosted Clef or Laya), an open-weight decision model in a local
  Ollama (Liquid d1, Cloudflare Clef; downloadable from the settings, the
  image stays on this computer), or the configured AI model without
  probabilities. Shown is the underwriter's answer, else the dealer's, else
  the newest model answer. Probabilities are shown only after thresholds
  were measured against your own answers ("Comparison with your answers" in
  the settings); until then a wide default decides between yes, no and
  unclear. New: a dashboard filter "Hail protection", a portfolio run from
  the dashboard menu, the answers in the CSV and Excel export, dealer
  questions that follow the answers, the answers in MCP `get_location`. The
  existing aerial image check also fills the checklist. Count, boundary and
  hail EAL are unchanged. The request formats follow the vendors' documents
  and are tested against recorded shapes; the Ollama format was also checked
  against Ollama 0.40.17 with `d1:2b` on real aerial images (an opt-in test,
  `e2e/decision-live.spec.ts`). OpenAI, Google and TypeSafe are not yet
  checked live. The download sizes shown are the registry's (d1 about 4 GB,
  Clef-flash 12 GB on a Mac, Clef 20 GB), each with the memory it needs
  (8, 24 and 32 GB); a model that does not fit is reported as such ("needs
  11.5 GiB, 11.3 GiB free") instead of as a server error. An even 0.5 score
  is filed as "unclear", not "yes". See `docs/site-questions.md`.
- **The analysis as an MCP task.** The MCP server now also speaks protocol
  revision 2026-07-28 (no handshake: `server/discover`, the version with
  every request) next to the earlier ones. With "Allow operating the app"
  on, a host that declares the tasks extension gets a task from
  `start_analysis`: `tasks/get` reports the progress ("Analysing: 12 of 40
  locations done.") and, once the run has ended, the result; `tasks/cancel`
  stops the run like the Stop button. Other hosts get the immediate answer
  and poll `get_app_state`, as before. A task only stops the run it was
  created for; tasks are kept in memory for 12 hours. `get_app_state` now
  names the run (`analysis.startedAt`). Checked against the specification
  and with unit and end-to-end tests, not yet against a host that uses
  tasks. See `docs/agent-protocols.md`, "The analysis as a task".
- **Operate the app from Claude over MCP.** Settings → AI → "Access for
  other AI tools" has a new switch, "Allow operating the app" (off by
  default, needs the MCP server). With it, the MCP server adds six tools:
  `get_app_state`, `open_portfolio`, `show_location`, `open_view`,
  `start_analysis` and `stop_analysis`. They use the same actions as the
  buttons, every action shows a notice in the app, and a portfolio is never
  switched under a running analysis. `get_location` and `show_location`
  also take a location's exact name. Tested end to end with Claude Code as
  the MCP host (`DRM_E2E_CLAUDE_HOST=1`).
- **Vehicle display on the map is configurable.** Settings → General →
  "Vehicles on the map" draws detections as dots, as boxes (the detector's
  outline, green as in labeling) or both; colour blue, green or by
  confidence (green ≥ 60 %, yellow ≥ 40 %, orange below); dot size; box
  fill; and an option to show only the selected location's vehicles. The
  legend follows the choice. New detections store the rotated box corners;
  older ones show the axis-aligned box recovered from the stored boxes.
  Display only: counts and EAL are unchanged.
- **Assumptions before the first analysis.** The import dialog ends with
  the detection status (without a model there is no hail EAL), a parameter
  template and the four values that set exposure and review notes
  (vehicle value, m² per vehicle, accumulation radius, hail-zone threshold).
- **Parameter templates.** Parameter sets can be saved app-wide and applied
  to any portfolio, from the parameters page or the import.
- **Boundary preview in the site detail.** The current boundary and the
  counted vehicles on the image they were counted on; pointing at another
  suggestion draws it dashed beside it. A note explains why a suggestion
  with a higher percentage was not picked.
- **Review keys and feedback.** On the map's review notice ↵ confirms and
  moves on, E corrects, N skips; every saved boundary change reports what
  it did ("Vehicles 108 → 142 · Hail EAL now 5,900 €"). Starting an edit
  from anywhere frames the lot; hints and the layer panel stay out of the
  way while editing.
- **Dashboard completeness.** A banner says when the hail EAL is
  provisional (locations without a vehicle count, open review points) with
  the step that closes the gap; the export menu lists what the report will
  mark as provisional.

- **Own aerial imagery source with name, attribution, resolution and a
  connection test.** Settings → Data sources → "Aerial imagery source" now
  lists the sources the app knows (Esri, the 15 state orthophotos with
  resolution and licence, the own WMS/XYZ source) and which of them the
  chosen mode uses. The own source is connected like a hail provider: name,
  tile template, attribution and resolution, "Test connection" (one sample
  tile at the first location of the portfolio, shown in the settings; a
  flat-colour tile is reported as outside the coverage) and "Disconnect".
  What is stated goes into the provenance of every count made on that
  source; without a stated resolution the count carries a limitation saying
  so. See `docs/imagery-sources.md`, "Own source".

### Changed

- **New app icon.** Hail above a car's roof line on a dark tile replaces
  the radar symbol: in the Dock, the installers, the sidebar and on the
  website. `npm run icons` renders the PNG, ICO and ICNS files from
  `resources/icon.svg`.

- **Overlays grouped in the layer panel.** "Parcels (ALKIS)" moved from the
  basemap section to the overlays, which are now grouped as Analysis
  (boundaries, vehicles, buildings), Risk & portfolio (hail zones,
  accumulations, insured neighbours) and Official maps (parcels). An
  overlay's explanation shows under its name while it is on; while it is
  off it appears on hover, so the list stays short.

- **Licence: AGPL-3.0.** The project is now licensed under the GNU Affero
  General Public License, version 3 (AGPL-3.0-only) instead of PolyForm
  Noncommercial 1.0.0. You may use, change and share the app for any purpose,
  including commercial use; if you pass it on, changed or not, you pass on
  the source under the same licence. This is the licence of the vehicle
  detection model's weights (Ultralytics, AGPL-3.0), which release installers
  bundle. Versions 0.5.0 and 0.6.0 were released under PolyForm Noncommercial
  1.0.0. Data services and the model's training data keep their own terms.
- **Hail history open on demand again.** In the detail dialog's "Risk" tab
  the hail history is a collapsible row: closed, it names the station whose
  record ends latest, its distance, period and mean hail days per year.
  Opened, the station list, the four key figures, the chart by year or by
  month with the hail days behind each bar, and the notes on what limits a
  station's record are back (removed on 19 November). Context only, as
  before: it does not enter the hail EAL.
- **Cache in its own file, a fraction of the disk space.** API answers and
  aerial imagery tiles move from `dealership-risk.db` into
  `dealership-risk-cache.db` (schema 5). Tiles are stored as bytes instead
  of base64 text (a quarter smaller), and the cache file gives freed pages
  back after pruning. The portfolio database is compacted once, and the
  cache is emptied inside the existing migration backups, which keep
  their data. On a real profile copy: 427 MB database plus 940 MB backups
  became an 11 MB database, 11 MB backups and a 168 MB cache. An unreadable
  cache file, or one of another version, is rebuilt instead of stopping the
  app. "Delete all data" and the diagnostics export include the new file.
- **Saving writes only the locations that changed.** A portfolio is now one
  row per location (`session_sites`, schema 6) instead of one JSON blob, and
  autosave and the analysis checkpoints send only the locations changed
  since the last save, with a revision check in the main process. When the
  check fails (another save in between, ids that are not unique) the whole
  portfolio is saved as before. Unchanged locations are not rewritten. With
  500 locations a checkpoint used to move about 36 MB every time.
- **Coverage counts every source file.** The figure used to cover only the
  files that some test loaded (88.5 % of lines); with all 403 files it is
  56.3 % lines, 43.8 % functions, 55.0 % statements and 47.3 % branches.
  The ratchet now sits one point below those figures (55/42/54/46) instead
  of well below a figure that left out 39,000 lines.
- **CI on macOS and Windows.** Unit tests, build and the end-to-end suite
  also run on `macos-latest` and `windows-2022`, the platforms the app ships
  for. The Linux job and the release check run the unit tests once (with
  coverage) instead of twice. The first runs found two test faults: a
  studio test that could not read CRLF files on Windows, and a drag helper
  that dropped on the sticky tab bar in small windows. Mouse drags have no
  effect on GitHub's macOS runners, so those checks skip there only and
  still run on Linux.
- **Detection benchmark on the app's own pipeline.** `npm run
benchmark:detection` also stitches each site's validation tiles into one
  mosaic and counts it with the detector's window plan and NMS, against a
  ground truth that counts a seam-cut vehicle once; every MAE carries a
  seeded 90 % bootstrap interval. For the shipped model the error barely
  depends on the threshold (MAE 7.0–7.7, all intervals overlapping), the
  bias is +3.4 % at the shipped 0.30 and about zero at 0.45–0.50. The
  threshold stays; a change needs the test split. See
  `docs/detection-benchmark.md`, "App pipeline on mosaics".
- **Smaller modules.** The parameters page, the map's location list, the LLM
  service and the cadastre service are split into modules of at most about
  700 lines (fields, hail EAL tables, editor, impact bar and templates;
  row, add field and delete dialog; the provider client; endpoints and WFS
  parsing). No behaviour changes.
- **No suppressed hook dependencies.** The 18 places that switched off
  `react-hooks/exhaustive-deps` use `useEffectEvent` (or a memoised input)
  instead, so the rule checks every effect again. The map's arrow-key
  handler no longer re-subscribes on every list change.
- **Install-script policy up to date.** `allowScripts` named versions that
  are no longer installed; it now records the three install scripts the app
  does not need (onnxruntime-node's GPU download, core-js, electron-
  winstaller) as denied.

- **One look and one voice for messages.** Every toast goes through
  `notify` and looks like the app's inline notices (card surface, coloured
  icon, outline action button, close button inside); titles are short and
  say what happened, details and the technical reason sit underneath,
  failures stay longer than confirmations, and the same message replaces
  itself instead of stacking. Inline notices on the map, dashboard,
  parameters and import share one `Alert` component. Re-analysing a
  location from the map and confirming a boundary in its popup now answer
  with a toast; a failed autosave tells its reason once. See
  `docs/ui-feedback.md`.
- **Map pins and clusters in the app's style.** Pins carry a card-coloured
  rim, the zone in a readable colour and the focus ring when selected; new
  business is a "+" badge (the blue/violet outline is gone). Cluster badges
  are card badges whose ring shows the highest hail zone inside. Tooltips,
  the location popup and the storm's drag handle use the app's tokens and
  follow dark mode.

- **The own aerial imagery source falls back to the automatic choice.**
  "Own source" no longer replaces every other source everywhere: where it
  has no image (one sample tile at the site, or at the map centre, is a
  flat colour, an error or unreachable), the map and vehicle detection use
  the automatic choice (Esri or state orthophoto) instead of a white map
  and a count of zero. The count records it: the stored selection names the
  own source and why it was not used, and the legend and the site detail
  say so. Counts at places the own source covers are unchanged. See
  `docs/imagery-sources.md`, "Own source".
- **Hail providers are listed without a click.** The provider list in
  Settings → Data sources is shown in full instead of behind "Show more
  providers".
- **Declared value before the area estimate (screening-0.5.3).** Without a
  detection model the lot-area estimate replaced the vehicle value declared
  in the import (a fallback circle gave 72.4 M€ instead of the declared
  2.5 M€). The declared value now wins over the estimate; a count by the
  model still wins over the declared value; the hail EAL is unchanged. See
  `docs/risk-model.md`. Common headers such as "Fahrzeugwert",
  "Versicherungssumme" or "TSI" are recognised on import.
- **Parameters page.** Shares are typed in percent; technical boundary and
  detection thresholds moved to their own "Advanced" section; changed
  values show the default and reset per field; one vehicle value instead of
  two identical fields; a bar shows the portfolio's EAL and exposure with
  the change since the page was opened.
- **Dashboard toolbar.** "Review" is the main button while points are open;
  compare, stock over time and saving a snapshot moved into the "…" menu.
- **Import preview.** Address hits in another postcode or without the house
  number are flagged before the import.
- **Lot boundary rebuilt around a site model (cascade v16).** A check of
  100 directory dealers and the 68 usable reference lots showed that whole
  cadastral parcels are the right unit and that the choice of parcels was
  the fault. Which parcels beside the parcel at the point belong to the site
  is now decided by a fitted model over evidence read off the cadastre, the
  footprints, the aerial image and the detected vehicles: shared border and
  whether a hedge, a wall or open ground lies on it, a building across the
  line, vehicle density and whether the rows at the point run on, house
  number, land use. The reach limits around the point (80 m, 160 m, 25 %
  more area), the join by vehicle count and the lot across the street are
  gone. A parcel in doubt sends the result to review, and the site without
  it ("sure parcels only") or with it ("with doubtful neighbouring
  parcels") is offered as an alternative. Measured on identical frozen
  inputs: reference lots right to within a quarter 40 → 47 of 68 (mean IoU
  0.714 → 0.751, too much 17 → 11, cut off 11 → 9), labelled directory
  dealers 86 → 83 of 91, wrong in all 33 → 29 of 159, as many results
  flagged as before. Not better on the typical small dealer, and a second
  building of the same dealer under another house number is still often
  left out (flagged, one click away). See `docs/boundary-model.md`, "Site
  model"; `npm run benchmark:boundary:fit` reproduces the weights.
- **The analysis takes the wider image when the site reaches beyond the
  first one**, not only when vehicles of the lot stand at its edge: beyond
  the image "no vehicles" means "not seen".

- **Lot boundary cuts open land off a parcel outside Bayern too (cascade
  v15).** In NRW, Sachsen, Niedersachsen, Hamburg, Hessen, Brandenburg and
  Mecklenburg-Vorpommern the cadastre's land-use sections
  (`ave:NutzungFlurstueck`) are read with the parcels. A meadow, wood or
  pond of at least 100 m² on a plot is a unit of its own, along the
  cadastre's line, and joins only when dense with vehicles; Hessen and
  Brandenburg parcels get their land use from the sections. On the 76
  frozen reference sites five results change, each checked on the aerial
  image (a pond and a wood cut off, a car park joined); stages unchanged.
  If the sections service fails, parcels stay whole and the trace says
  so. See `docs/boundary-model.md`, "Cascade v15".

### Security

- **Secret scanning before every commit and in CI.** A pre-commit hook
  (`.githooks/pre-commit`, switched on by `npm ci` / `npm install`) blocks
  commits that add an API key, token or private key, and `.env`, `*.pem`
  and `*.key` files. It runs gitleaks when installed and a built-in check
  of the common provider key formats otherwise. The new `secrets` CI job
  scans the whole history with a checksum-pinned gitleaks. `.gitignore`
  now excludes `.env` files and key files. Contributors only: no change to
  the app.
- **The UI loads from `app://` instead of `file://`.** The renderer is served
  from the app's own scheme: only files below the built renderer folder can
  be read through it, and every answer carries the Content Security Policy
  as a header, where `frame-ancestors` takes effect, plus `nosniff`. The
  `grantFileProtocolExtraPrivileges` fuse is off. The page's origin changes
  once, so the theme, the dashboard tile layout and the last open portfolio
  stored in browser storage start from their defaults after the update.
- **A crashed window says so.** If the renderer process dies, the app
  offers "Reload" or "Quit" instead of leaving an empty window.

### Fixed

- **One search for the portfolio's own locations.** The map's location
  list, the dashboard table and the Cmd/Ctrl+K palette now share one rule
  (see `docs/location-search.md`). Every query word must occur somewhere, in
  any order ("Müller Dresden" found nothing in the list before, which needed
  one unbroken piece of text); "Mueller", "Muller" and "Strasse" find
  "Müller" and "Straße"; one slip is forgiven in longer words. Group, sales
  partner, sub-portfolio and notes are searched too. The list puts the best
  matches first instead of keeping the EAL order, says why a row is listed
  when it is not its name ("Notiz: …Carports…"), counts matches the
  portfolio filters hide and offers to reset them, and takes Enter (select
  the best match) and Escape (clear). While searching, the selected location
  is no longer kept in the list when it does not match.
- **Location search tolerates typos and kind words in names.** Swapped,
  missing or extra letters are recognised from five letters on, also in a
  word still being typed ("Zweriad", "Niederlasung", "zweri"); on 400
  directory records a swap in the name now finds the dealer in 91 % of the
  searches (27 % before). Short words such as "BMW" must still match, so
  "BMW Niederlasung München" no longer lists the Mercedes branch. A kind
  word next to a name ("Orak Sport- und Gebrauchtwagen GmbH") is also
  searched as part of the name instead of only as a category filter, which
  dropped dealers filed under another category; a kind word alone without a
  place ("Gebrauchtwagenzentrum") found nothing and is now searched as a
  name.
- **Location search found nothing for many multi-word queries.** The dealer
  directory query joined its words without `AND`, which SQLite FTS5 rejects
  as soon as one word has spelling variants (an umlaut, an ß, "Straße", VW,
  Mercedes). The error was caught and the directory part came back empty, so
  "Lenneper Straße 166 Remscheid" or "Mercedes-Benz Herbrand Krefeld" found
  nothing. On 400 directory records, name + city now finds 97 % (82 %
  before), street + city 97 % (57 %), name + street 95 % (27 %). A new test
  runs the search against real SQLite; the existing ones mocked it.
- **More search results, without the long scroll.** The search returns up
  to 24 places (8 before; up to 20 from the local directory instead of 6).
  The start-page field and "Add location" show eight and offer the rest with
  "Show 8 more matches"; their lists are taller. The start-page field now
  also takes the arrow keys, Enter picks the highlighted suggestion instead
  of always the first, and Escape closes the list. Each suggestion shows the
  place on one line and the address smaller below (without "Deutschland"),
  with the source tag at its end; in the 300 px dock a suggestion took four
  to five lines and only two or three fitted, now about four do.

- **Source of the postcode hail zones named correctly.** The table comes
  from the project's own zoning model (comprehensive-cover classes 1–6, as
  of 2024, 8,183 postcodes), not from the GDV. The screening's name in
  Settings, its reset hint, the evidence's data version, README,
  `docs/risk-model.md` and the website say so; the zones and scores are
  unchanged.
- **AI answers cut off with Claude Opus 5.5 and other reasoning models.**
  These models think before they answer and the provider counts that
  against the answer's token limit, so the app's tight limits were used up
  before the first character: the chat's routing ("build a dashboard?")
  failed every time (16 tokens) and the evidence memo needed a second
  attempt. Anthropic and OpenAI requests now get room for the reasoning;
  an answer still cut off before its first character, or after visible
  reasoning, is asked for once more with more room (each attempt is in the
  AI record book). A Claude refusal is reported as one instead of an empty
  answer. Checked against the real API for every AI feature.
- **Findings of the functional test run of 20 November** (six test
  roles went through every feature of the built app; about 115 findings,
  all critical and major ones and nearly all small ones are fixed):
  - **Detail dialog.** Paging to another location no longer leaves the
    previous location's sales partner, sub-portfolio and group in the
    fields (tabbing through them wrote them into the other location). An
    unreadable limit or deductible keeps the stored value and is marked.
    Arrow keys stay with the tabs and the business-type toggle. Dialogs
    return the focus to what opened them.
  - **Settings.** Saving any setting no longer resets the language to
    German. The circle radius accepts 100 m (retired defaults are migrated
    once per stored portfolio, not on every edit). The model download can
    be cancelled. The hazard API key is not sent on to a redirect target;
    endpoints with credentials are refused; a connection test without a
    hail value is not green. Reloading the app page works from any route.
  - **Dashboard and exports.** "Recalculate" and parameter changes leave
    locations without a result pending. The accumulation filter works
    under another filter. PDF tables keep estimated figures ("≈80" was
    printed as "?"). Exports say that they hold the whole portfolio while
    a filter is on. The location report names the boundary source in
    words, the business type as in the app, and prints no derivation
    without a vehicle count.
  - **Import and portfolio files.** Branches with one name at different
    coordinates are kept; an address column is completed by postcode and
    city columns; files without a header keep their first row (columns A,
    B, C …); repeated column names can be told apart; classic Mac line
    endings, French column names, rich-text, date and error cells and
    exact numbers from XLSX are read. A damaged portfolio file gives a
    readable message; rows not located yet survive the round trip; a file
    that lists a location twice adds it once. The portfolio that was open
    last opens after a restart.
  - **Analysis.** A saved boundary is recounted on the analysis' own
    capture (the same outline gave another count before) and no longer
    waits a minute for public Overpass. Vertex handles follow undo and
    reset. "Later" on the resume notice no longer deletes rows without
    coordinates. "Correct boundary" from the dashboard opens the map on
    the location.
  - **Map.** Importing a hail event with a time outside the date range no
    longer breaks the page. Map export crops the map on HiDPI displays.
    Arrow keys follow the filtered list; the pin context menu stays inside
    the window and takes the keyboard; pins carry the location name for
    screen readers; the list uses the accumulation radius parameter.
  - **Optional AI.** A streaming answer stays with its conversation;
    external MCP lookups are named above the answer; the connection test
    needs model text. Figure checks are stricter: dashboard labels, review
    notes and aerial notes reject amounts written as "Euro", "Prozent" or
    "EUR 900.000"; the memo no longer accepts a number because it equals a
    date part or a frequency read as a percentage; streamed explanations
    leave out sentences with figures the app did not hand over. Postcode
    and town for AI providers and agents never include a street.
  - **Second pass (smaller findings).** AI: an answer without text says
    so; AI errors are shown without the technical wrapper; the starter
    dashboard built without AI says so and quotes no request; scenario
    names with figures are not used; the gateway answers an oversized body
    with 413. Parameters: hail values show their standard and can be reset
    one by one; a severity above the vehicle value says it is capped; the
    impact bar names results of an older model; the PML fields say that
    only the optional AI chat uses them. Settings: the hazard API form
    checks the address before the key is stored and tests only a saved
    address; the diagnostics report replaces the home folder by "~"; the
    command palette finds names without umlauts. Exports: readable English
    headings in PDF, HTML and Excel, sources in words, no English leftovers
    in the German HTML view; the location report lists its sources in the
    app's language. Comparison: a hail-zone change is shown, a reopened
    dialog starts empty. Map: the popup stays open after the first click
    on a pin, a second location at the same point is reached by clicking
    the selected pin again. A failed address stays "not found" after a
    restart. Image selection texts name the sharpness limit.
  - **External links: https and mailto only.** A plain `http:` address
    (often a dealer website from OpenStreetMap) opens as `https:`; other
    schemes and addresses with credentials are not opened. The phone number
    in the place details is shown as text (a `tel:` link would do nothing).
  - **Hail card on a narrow map.** Below 640 px of map width the hail card
    and the open layer panel overlapped. The layer panel now folds away when
    the card appears there; opened again, the card steps back until the
    panel is closed. Wider maps are unchanged.

- Own aerial imagery source: a tile template with `{time}` no longer takes
  the map page down ("This page could not be displayed"); the placeholder
  stays empty on the map, as it does for a capture.
- Own aerial imagery source: the map credits the source with its stated
  attribution or name instead of "© Esri World Imagery".
- Settings: the imagery hint named 14 states with an open orthophoto
  service; there are 15, and the number now comes from the registry.
- Review of an old aerial image: the review strip offers "View image
  history", which opens the history on the site tab (it is already open in
  a review for an old image). When the counted image already is the newest
  usable one, the strip recommends comparing in the history instead of a
  re-analysis that would pick the same image again.
- "View image history" left the history at the bottom edge of the dialog:
  the list loads after the section opens, and the dialog could not scroll
  that far before. The section now moves up as it fills, until the user
  scrolls or clicks.
- Location detail dialog: the lot preview painted over the tab bar while
  scrolling, text showed through above the bar's rounded corners, and the
  label "Gelände & Fahrzeuge" ran to the edges of its tab.
- Map legend with vehicles coloured by confidence: the three bands read
  "60 % and above", "40 to 60 %" and "below 40 %" under one heading
  instead of three wrapped lines, two of them with the same wording.
- Vehicle boxes on the map no longer take clicks or the pointer; they are
  display only.
- The hail scenario panel re-rendered with every tick of a playing storm.
- Image history: the versions are listed as soon as they are known, each
  with its "Map" button; capture date, resolution and source follow per
  version. Before, the whole list waited for Esri's metadata service, which
  at times takes half a minute per version.
- A storm and a static corridor no longer show at the same time, each with
  a result card of its own over the map: a new storm takes the place of the
  corridor and a drawn corridor the place of the storm.
- Lot preview in the location detail: the vehicle dots are no wider than a
  car at the preview's zoom, so a lot with several hundred vehicles is no
  longer hidden under them, and they take the colour chosen for the map
  (blue, green or by confidence).
- "Re-analyse" in the location detail keeps its label while it runs; the
  longer "Analysing…" pushed the address onto a second line.
- The analysis progress showed location ids instead of names, and its text
  ran into the stop button.
- The detection-model hint said no model was installed after one had been
  installed; it now offers to re-analyse the estimated locations.
- "No locations yet" showed next to imported rows still being located; the
  map now widens its view with every located row of an import.
- The site detail no longer shows "0 vehicles × … = 0 €" next to an
  estimated count, and shows a running re-analysis.
- The assistant dock starts folded when no AI provider is set up.
- **"53", "53 b" and "53 c" are one house number** when a parcel's address
  is compared with the dealership's; plots split off one property counted
  as neighbours with another address.
- **A small parcel at the point is returned instead of the 160 m circle.**
  In town centres the parcel under a dealer's address is often under
  300 m²; the circle then covered half the village.
- **Hail score no longer depends on the date of the analysis
  (screening-0.5.2).** For sites without a postcode zone the weather proxy
  used the last 92 days: in winter a site landed in zone 1, in August the
  same site up to zone 6. It now uses the last three complete
  April–September seasons. Weather is fetched only when it decides the
  score, a provider's annual probability replaces the placeholder λ, each
  severity is capped at the vehicle value, the overall confidence follows
  the weakest hail source (at most 0.6 while λ, p and S are placeholders),
  and postcodes are looked up only for German sites; sites with coordinates
  only take the zone from the postcode outlines. See `docs/risk-model.md`,
  "Corrections (screening-0.5.2)". Sites without a postcode zone change
  their EAL; the dashboard offers the recalculation.
- **No more silent data loss.** A failed save shows "Saving failed" in the
  header instead of "Automatically saved"; closing the window saves what
  autosave had not; "Stop" keeps rows that had not started; re-analysis
  errors are shown; a database that cannot be opened explains itself
  instead of starting without a window; a second app instance focuses the
  first instead of overwriting its portfolio.
- **Readable PDFs.** "≥", "≈", "λ", "Σ" and French thousands separators came
  out as garbage in the portfolio report; the location report printed an
  EAL of 0 for sites without a vehicle count ("no vehicle count" now).
- **Imagery dates from the states.** NRW, Bayern and Sachsen are dated from
  their own flight-date layers (the BKG index was two years behind at test
  points); Bremen and Berlin serve the flight year the index lists, so
  Bremen's 10 cm image can win again; Bayern captures at z19 instead of
  failing at z20; Sachsen-Anhalt's open DOP20 is used. Missing tiles and
  failed inference windows are named in the limitations.
- **Geocoding and import.** One User-Agent with the app version for every
  service, Retry-After and a pause on 429 for Nominatim, responses that
  stall after the headers end with an error, the name query only where the
  address finds no building, empty answers cached for a day, house numbers
  in streets like "Straße des 17. Juni 135" read correctly, post-office
  boxes rejected, the import preview shows the point the analysis uses, and
  postcodes Excel stored as numbers get their leading zero back.
- **Cadastre.** Courtyards are open ground in the roof mask; incomplete
  cadastre answers are cached for a day, not 30; parcel results carry the
  state's licence line; NRW house coordinates; building function for
  Sachsen, Sachsen-Anhalt and Brandenburg; Saarland footprints.
- **AI (optional).** Non-streamed answers get 120 s instead of 15 s, OpenAI
  receives `max_completion_tokens`, answers cut off at the token limit are
  detected, and a custom provider URL no longer receives vendor keys from
  the environment.
- **Exports, cache, timeline, accessibility.** CSV and XLSX add image date,
  analysis date, boundary review and fallback columns; the tile cache is
  bounded at 1.5 GB and live Esri tiles expire with their date; only three
  migration backups are kept; import dedupe folds umlauts and legal forms;
  the vehicle timeline uses the analysis' capture size and continues at
  z19; errors are announced as alerts. The OSM details show operator,
  used-car and workshop tags. `drizzle-orm` (unused) was removed.

- **Buildings are no longer cut in half by the lot boundary (cascade
  v14).** A boundary followed the parcel line straight through a showroom
  that stands across two plots. A building that lies mostly on the chosen
  plots, and the building at the position, is now inside the boundary
  whole, along its own outline; the neighbouring plot stays out. An outline
  drawn from the vehicles takes a building whole or stops at its wall.
  Vehicle counts do not change (vehicles on roofs were never counted); the
  area grows by the part of the building beyond the parcel line. On 76
  public test sites the buildings cut by a boundary fell from 11 to 2.
  Analyse a site again to get the new boundary. See
  `docs/boundary-model.md`, "Cascade v14".
- **The public boundary benchmark measured against roofs.** Eight of its 17
  reference "lots" were showroom buildings, so every quality figure quoted
  for the lot boundary so far rewarded results that were too small. The set
  is replaced by 76 checked dealership lots from all 16 states
  (`boundary-public-v2`); the benchmark now also reports the missing share,
  the excess share, buildings cut by the boundary and how many of the
  dealer's vehicles a boundary holds. On the new set the current engine
  reaches a mean IoU of 0.667 (hold-out 0.654). The fallback octagon of
  160 m holds 87 % of these lots, not 94 % as measured before; it is
  unchanged. See `docs/boundary-model.md`, "Reference set v2".

## [0.6.0] – 2026-11-19

### Added

All of the following is optional; the app works unchanged without AI and
without any of the protocols switched on.

- **Access for other AI tools (off by default).** A local gateway on
  127.0.0.1 with a bearer token lets other programs read the portfolio:
  an MCP server with four read-only tools, an MCP App view for the portfolio
  summary, an A2A 1.0 agent card and endpoint, and an AG-UI stream of the
  portfolio chat. Notes, street addresses, coordinates and lot boundaries
  are never passed on. See `docs/agent-protocols.md`.
- **Connect to Claude by copy and paste.** With the MCP server switched on,
  the settings offer a prompt for Claude Code, the terminal command and an
  entry for Claude Desktop, each with the token filled in and hidden on
  screen.
- **External MCP servers.** Connect your own data sources; the chat may use
  tools a server marks read-only, and labels their results as external.
- **AI record book.** Every request to an AI provider is recorded locally
  with its text, answer, model and destination; export as JSON, clear or
  switch off under Settings → AI.
- **Weakest assumptions.** The detail dialog ranks, by fixed rules, where a
  location's result is most likely wrong and in which direction; with AI the
  points can be worded as a counter-argument.
- **Memo with checked figures.** An AI note in which every number is checked
  against the app's computed values; sentences with any other number are
  removed.
- **Aerial image check.** A vision model looks for hail nets, canopies and
  parking structures, optionally on archived images ("since when"), and
  gives a second opinion on the lot boundary. Observations only: vehicle
  count, boundary and EAL are not changed.
- **Dealership reply.** Paste a reply to the dealer questions; the AI
  assigns passages to the questions and only quoted answers are shown.
- **Event watch.** For a real hail event, copy the list of reached locations
  or let the AI draft a message to the dealerships.

### Fixed

- **Training studio:** a round no longer ends as "failed" when every site
  is labelled; the suggestion step is skipped.

- **A road is no longer returned as the lot (cascade v13).** A site whose
  position lay on the carriageway got the road parcel as its boundary, in
  one reported case 1.5 km of main road. A road parcel is now never the
  starting parcel: the boundary starts from the plot beside the road that
  holds the vehicles, and a road is not offered as an alternative either.
  Addresses that start with the dealership's name ("Name, Street 12, 12345
  Town", the format the search stores) are now read, so the position moves
  to the parcel with that address and parcels with the same address join.
  Analyse a site again to get the new boundary. See
  `docs/boundary-model.md`, "Cascade v13".
- **Lot boundary follows the cadastre again (cascade v12).** A boundary
  built from parcels no longer gets a ragged bite where grass or trees were
  cut off on a 1 m raster, and its other edges are no longer redrawn from
  that raster; the outline is the chosen parcels, on their cadastral lines.
  In Bayern, open land that the parcel map draws inside a parcel (a meadow
  beside a car park) is a unit of its own and stays out of the lot along
  the cadastre's line; farmland there counts as open land. Outside Bayern a
  meadow on a chosen parcel is part of the result again. Existing
  boundaries change when a location is analysed again. See
  `docs/boundary-model.md`, "Cascade v12".
- **No "0 €" hail EAL without a vehicle count.** Locations without a
  detected or reviewed vehicle count show "keine Fahrzeugzahl" instead of
  "0 €", get no rank, sort after counted locations (by exposure), and no
  longer trigger "causes 100 % of the portfolio EAL". The EAL tile says from
  how many locations it is summed. Area estimates are labelled
  "flächenbasierte Schätzung", never "aus dem Luftbild"; the detail dialog
  shows the placeholder note under the EAL formula. The manual-count button
  reads "Fahrzeugzahl speichern", and the "Fahrzeugzahl nur geschätzt"
  notice disappears once a count is entered.
- **Estimated exposure is labelled.** Accumulations, the exposure and
  largest-accumulation tiles and the scenario card show "≈" and "davon X %
  geschätzt"; an accumulation whose exposure is mostly estimated is a
  "Prüfen – Datenbasis geschätzt" note instead of "Kritisch". Saving a
  manual count reports the exposure change. A scenario loss is red only when
  it is above 0 €. Accumulations explain that they chain via neighbours,
  show their extent and partial sums while members are still analysed.

- **No silent row loss on import.** Imported rows without coordinates are
  listed in the locations panel as "noch nicht auf der Karte" until the
  address search places them, or as "Nicht übernommen: Adresse nicht
  gefunden" with a discard button. The resume notice no longer counts
  locations that already have a result.
- **Saved states stay saved states.** "Stand speichern" marks the copy as a
  saved state of the portfolio; at start-up the most recent live portfolio
  opens, and the switcher lists saved states separately with a "Stand"
  badge.
- **Analysis results survive quitting.** A running analysis saves the
  portfolio after every finished location instead of every 25 locations or
  15 seconds.

- **Exports state their limits and provenance.** PDF, Excel, CSV and the
  read-only view are written in the app language (German headers, `;`,
  decimal commas and BOM in German/French CSVs, localised save dialogs) and
  include per-site vehicle source, estimated-exposure flag, EAL status,
  exposure, boundary source and confidence and model version. PDF, Excel
  and HTML add a methodology page: screening qualification, placeholder
  λ/p/S values, EAL coverage, estimated exposure share, sources and model
  version.

- **Sturdier import.** CSV files saved by German Excel (Windows-1252) are
  detected and read correctly (with a note in the dialog); UTF-16 with BOM
  works; binary files and broken .xlsx files are refused with a plain
  message. Coordinates outside Germany (Paris, 0/0) or with latitude and
  longitude swapped start unticked with the reason. Parser notes are
  translated, dropped duplicate rows are listed with their reason, the
  "choose business type" hint sits next to the import button, and "Insured
  Value"/"TIV" columns map to the maximum indemnity.
- **Export toasts no longer block the toolbar.** They name the file, can be
  closed, offer "Im Ordner zeigen" and appear at the top centre.

- **More room for the map in small windows.** Narrowing the window below
  1280 px folds the sidebar and closes the assistant once. The passive map
  hints share one slot with "Nächster Hinweis (1 von N)", and "Hinweis
  ausblenden" is remembered per portfolio. The detection-model wizard no
  longer opens on its own after start-up (it covered ⌘K); the map notice
  and Settings lead to it. Opening a layer-panel section scrolls it into
  view. While an analysis runs the list keeps its order and the remaining
  time is a range.
- **Unavailable actions say why.** "Bestand über Zeit" is disabled with the
  reason when the detection model is missing; the offline chat commands
  stay visible after the first one ran.
- **Parameters.** Invalid entries are explained at the field instead of in
  piling toasts; λ above one event per year gets a stress-test note; the p
  hint says the shares are normalised. Maximum indemnity and deductible use
  the German number format.
- **A page that fails to draw no longer blanks the window.** Each page and
  the location detail dialog show a message with "Try again"; the
  navigation and the other pages stay usable.
- **Error when leaving the map mid-zoom.** Switching the page right after
  the map had fitted its view raised an internal Leaflet error.
- **Accessibility on pages with data:** dashboard tabs now control a real
  tab panel, the "critical" badge and the layer count meet 4.5:1 in the dark
  theme, the map attribution link is underlined, and Windows contrast themes
  show the open tab, the current page and the marker colours.
- **Tiles can be moved without dragging.** Dashboard tiles and the parts of
  an AI dashboard have "move earlier" and "move later" buttons.

### Changed

- **New vehicle model.** Installers ship `dealer_vehicles`
  2026-11-19-round-02: one vehicle class, trained on 69 of the 80 labelled
  sample sites after a label audit, base confidence 0.30. On 20 validation sites
  from all federal states it is off by 5.7 vehicles per site (bias −2.0 %,
  every site within 10 %), against 11.2 for the previous model at its
  threshold. Vehicle counts and therefore hail EAL values change for every
  location; re-run an analysis to see the new counts
  (`docs/detection-benchmark.md`, "Shipped model (2026-11-19, round 02)").
- **Training: larger validation set.** `make_dataset.py --grow-val` moves
  train sites into validation, spread over federal states and imagery
  resolutions, and keeps the previous validation sites.

- **Simpler location detail dialog.** Each tab spells out only what its task
  needs; everything else is one collapsible row that names the section and
  its current value. The key figures say what they are ("Hagelschaden / Jahr
  (EAL)" marked as an estimate, vehicles with "counted · image 05/2022",
  vehicle value with the average per vehicle). The weakest assumptions sit
  next to the EAL derivation, the change history comes first under "Quellen &
  Verlauf", and the hail history is one line that starts on the station whose
  record ends latest. Sources, limitations and the model version stay one
  click away. The arrangement follows a walkthrough with four tester roles
  (AI personas working from screenshots, not user research).
- **Review run.** The strip says what is open and why, shows "location 2 of
  3 · 0 done" with a progress bar, and opens the tab where the point is
  checked. The reason and "confirm boundary" appear once, in the strip.
- **Layer panel.** "Hail scenarios" starts with one sentence on what it is
  for and one line per mode; "random" offers a single button, with strength,
  direction and other start points on demand. Editing the boundary and
  reviewing vehicles share one section; two overlays explain themselves.
- **Location report.** The data basis now includes the boundary engine's
  account of how the lot was chosen.
- **Hail simulation in the layer panel.** The simulation is now a section of
  the layer panel (random, draw, historic, archive) instead of a separate
  button and panel. An event card next to the zoom control plays the storm
  and counts reached locations, exposure and stress-test loss as it moves,
  with the list, reach and closest miss under "Details". The storm is moved
  by dragging its handle on the map instead of with sliders.
- Internal: the location detail dialog, the map page, the renderer store and
  the boundary cascade are split into smaller files without changing
  behaviour; end-to-end tests now cover the pages with an analysed
  portfolio. Measured with 500 and 5,000 locations: start to a loaded
  portfolio in under one second.

### Removed

- From the location detail dialog: capacity and utilisation, the confidence
  percentage per source, the station list and charts of the hail history,
  the boundary engine's technical account (now in the report), and "query
  sources again" when no external hail source is set up (re-analysing the
  location queries a newly added source).
- The AI "underwriting memo" that proposed a deductible and a premium
  loading, with its IPC channel. The memo with checked figures remains.

## [0.5.0] – 2026-11-14

### Added

- **Hail simulation on the map.** A panel to play with hail: generate a
  storm day over Germany or storms aimed at the portfolio, start a storm with
  a click, draw a track, or load a historic storm day since 2001 from the DWD
  radar climatology (RADKLIM; e.g. 28 July 2013, "Andreas"). Storms glide
  across the map, reached locations light up, and the panel shows reached
  locations, exposure and stress-test loss, the closest miss, and a "what
  if" shift and reach. Scenarios can be saved, footprints imported as
  GeoJSON, and the live radar archive replayed. Stress test only, not part
  of the EAL (`docs/risk-model.md`, "Hail simulation and event replay").
- **Installers ship the fine-tuned vehicle model.** Release builds bundle
  `dealer_vehicles` 2026-10-10 from a pinned model release, and the setup
  wizard downloads the same files, both checked by SHA-256. Before, the
  wizard pointed at a model file no release contained, so new installs
  counted vehicles from the lot area only
  (`docs/detection-benchmark.md`, "Shipped model").
- **Training studio** (`training/studio.py`, UI in `desktop-app/src/studio`
  with the app's shadcn/ui components): the detector pipeline in one local
  browser page. Label tiles with a drawing toolbar (click-to-add vehicles
  oriented like their neighbours, drag boxes, move/resize/rotate handles,
  undo, zoom) instead of keyboard-only review. "Speichern & neu trainieren"
  runs a round in the background: dataset, fine-tuning from the previous
  round, evaluation through the app pipeline and fresh suggestions for the
  open tiles. Training curves, threshold sweeps, export, install (with
  backup) and the release pin are on the same page.
- **One vehicle class for training.** `make_dataset.py` trains a single
  `vehicle` class and the studio labels without a car / large-vehicle
  choice, matching the app, which sums all classes
  (`docs/detection-benchmark.md`, "One vehicle class").
- `npm run benchmark:detection` sweeps a model's base confidence through the
  app's own inference on the training validation tiles.
- **Optional AI features on top of fixed functions** (`docs/ai-features.md`).
  Each works without AI; with a provider, the AI only explains, orders or
  proposes and every effect waits for a click:
  - **Review queue:** a fixed recommended action per review reason, with a
    re-analyse button for outdated imagery; optional "AI order".
  - **Change report** (new dashboard tile): newer imagery sharp enough for
    vehicle counting, radar hail after the analysis and open review points,
    on request; optional summary.
  - **Chat lookups:** for questions about a location, the chat can look up
    evidence, station hail history, radar hail and imagery before it answers,
    and shows which.
  - **Import:** unrecognised columns can be assigned by hand; optional AI
    suggestion from column names and type hints only.
  - **Scenario from a sentence:** optional draft of a hailstorm corridor,
    geocoded by the app and applied on confirmation.
  - **Questions for the dealership:** rule-based questions in the detail
    dialog, copied as text; optional rewording as a message.
  - **Portfolio comparison** lists added and removed locations; optional
    explanation of the changes.

- **Hail EAL as a range over the stock.** Where the stock was counted on
  archived images, the hail EAL detail shows the EAL at the lowest, median
  and highest count, says when the analysed image shows an unusually full or
  empty day, and the hail EAL tile adds the portfolio range. The point EAL
  is unchanged. "Stock over time" on the dashboard counts the 20 locations
  with the highest EAL in one run. The range also goes into the location
  report and the Excel/CSV export (`docs/risk-model.md`, "Stock range").
- **Radar hail cells (DWD KONRAD3D).** The detail dialog lists the days on
  which a hail cell tracked by the DWD radar passed within 1 km of the
  location, with class, time and reflectivity. DWD keeps only 48 hours, so
  the app builds a local archive from the first use on and fills it in the
  background every 30 minutes while it runs. The archive lives in its own
  SQLite tables with a spatial index (database schema 3; the earlier cache
  entries are migrated). Context only, not part of the EAL
  (`docs/risk-model.md`, "Radar hail cells").
- **Boundary cascade v10** (`docs/boundary-model.md`, "Cascade v10"):
  parcels in all 16 states (Saarland's service had moved); addresses in
  Schleswig-Holstein, Mecklenburg-Vorpommern and Baden-Württemberg, land use
  in Mecklenburg-Vorpommern and Baden-Württemberg; a dense car lot (or a plot
  with the dealership's address) directly across a street joins as a second
  part and is flagged for review.
- **Correct a boundary without leaving the review run.** "Correct
  boundary" in the review strip opens the map editor; when the edit is done,
  the map offers to resume the review at that location.

- Lot boundaries use three more sources (boundary cascade v9,
  `docs/boundary-model.md`, "Cascade v9"):
  - the **address and land use the cadastre publishes with each parcel**
    (nine and seven states). Parcels with the address of the parcel at the
    point, or of the dealership, join the lot even without cars on them;
    roads are recognised by their registered use instead of their shape;
    housing and farmland join only when full of vehicles. A point that the
    geocoder put on the road or on a parcel with another house number moves
    to the parcel with the dealership's address.
  - **vegetation on the aerial image**: a parcel that is a meadow or a wood
    on the image does not join, and planted fringes without vehicles are
    trimmed off the result.
  - **parcels for Bayern**, read from the open parcel map of the Bayerische
    Vermessungsverwaltung (CC BY 4.0), so Bayern gets parcel-based
    boundaries instead of the vehicle outline.
- AI dashboards can be rearranged by drag and drop, like the tiles of the
  overview: a card or a whole row is picked up at the handle that appears on
  hover. Within a row, cards change places; a card dropped on a row of its
  kind (key figures with key figures, charts and tables with charts and
  tables) joins it, also between its cards; a card dragged out of a row gets
  a row of its own and can be dragged back. The new order is saved with the
  dashboard. A drop that would break the layout rules (a fifth card in a row,
  a row inside a row) is refused with a notice.
- Detector training: confirm instead of draw. `training/autolabel.py`
  labels each tile 8× with your own model and sorts boxes into sure /
  check / candidate; `training/review.py` is a local keyboard review page
  (J/N per question, one click per missed vehicle) that writes the same
  X-AnyLabeling JSON as before. Also: Claude Code as second reviewer
  (`claude_review.py`, measured against your labels), an audit of finished
  sites, pseudo-labels for train only with a stable validation split,
  corrections harvested from the app's map review, and an error report by
  vehicle type (`training/README.md`, "Confirm instead of draw").

- A vehicle model can carry its own calibrated base confidence
  (`defaultConfidence` in the manifest, `training/export.py --default-conf`).
  The app uses it while the detection-confidence parameter is still the
  default; a value set by the user always wins. For the fine-tuned
  dealership model, 0.45 instead of 0.22 lowers the count error on 11
  held-out sites from 18.5 to 8.5 vehicles per site and the bias from
  +12.5 % to +0.9 % (`docs/detection-benchmark.md`, "Model default
  threshold").

- Building footprints for Bayern from the open LoD2 building model of the
  Bayerische Vermessungsverwaltung (CC BY 4.0), read by 2 km tile and cached
  per tile. Bayern has no open building WFS; until now the roof mask and the
  vehicle outline had no footprints there, so outlines left the showroom
  out. A large city tile may arrive too late for the first analysis of a
  site and then helps from the next one (`docs/official-buildings.md`).
- Fewer review flags on correct boundaries: full confidence from 70 % lot
  coverage (was 80 %), "vehicles outside" from 25 % of the lot (was 15 %).
  On 76 sites judged by eye, flagged correct results fell from 25 to 13 of
  49, flagged flawed ones from 24 to 23 of 27 (`docs/boundary-model.md`,
  "Review calibration").
- Traffic areas for Bayern from the free ALKIS land-use map (WMS, CC BY 4.0):
  where no parcels exist, vehicle outlines are cut back at roads instead of
  running across them.

### Changed

- Lot boundary, cascade v8 (`docs/boundary-model.md`, "Cascade v8"): parcel
  results keep the whole car park and no longer have pieces cut out. Small
  adjacent plots join with five or more densely parked cars (was ten), a
  narrow plot full of cars (a parking strip or forecourt corner) joins
  without the lot growing on from it, plots the lot encloses on three sides
  join, and holes are filled. On 88 sites checked live, 24 results grow
  (for example 538 → 1,143 m² and 2,185 → 4,980 m² where half the
  forecourt was missing); a manually corrected site moves from 0.72 to
  0.86 IoU against the correction; the public fixtures from 0.509 to
  0.512. Existing boundaries change on re-analysis only.
- Lot boundary, cascade v4 (`docs/boundary-model.md`, "Cascade v4"): a
  dealership standing across field strips is outlined from its vehicles
  instead of returning one strip running into the field; a point that lies
  beside the vehicle lot is flagged ("the point lies beside the vehicle lot")
  with the lot's parcels offered as an alternative; imagery four or more
  years old sends the boundary to review.
- Fallback boundary: the octagon around the point now has a 160 m corner
  radius instead of 100 m. Calibrated on the 17 public boundary fixtures so it
  holds the whole lot on 16 of 17 (100 m: 6 of 17); a test recomputes the
  calibration (`docs/boundary-model.md`, "Fallback circle"). The larger shape
  also covers neighbouring lots, so vehicle count and capacity of a fallback
  location stay unreliable until the boundary is corrected. Sessions with the
  old default move to 160 m; a deliberately set radius is kept. Existing
  boundaries change on re-analysis only.
- Fallback boundaries are drawn dashed, and their label reads "Fallback
  boundary, review or edit for accurate detection" (map popup, tooltip in the
  location list). After an analysis the review hint names how many of the
  boundaries to check are fallbacks and filters the map to them on request.
- Boundary edits survive closing the app: the undo steps (up to 20 per
  location) and an edit not yet saved with "Save & update car detection" are
  stored with the portfolio, so Undo and the edit banner come back. Ctrl+Z
  (⌘Z on a Mac) undoes the last boundary change. A saved edit is no longer
  stored as still open.
- Documentation brought in line with the app: website pages for updates,
  hail history, AI dashboards, the import preview and the boundary review;
  the privacy table now lists the DWD hail history and the Overture dealer
  directory; README, ARCHITECTURE.md and desktop-app/README.md no longer
  describe the removed fusion engine, Overture CLI, executive summary,
  Gemini, Sentry or Husky.
- Lot boundary, cascade v3 (`docs/boundary-model.md`, "Cascade v3"):
  complete cadastre answers (WFS paging, smaller fallback query), a street
  test that keeps L-shaped and deep yards, no more empty meadows joined at
  the edge of a lot, a lower join threshold for small dealers, anchor reach
  from the showroom edge, a bounded continuation of large lots beyond 80 m
  (larger jumps offered as an alternative), a wider image when the lot
  reaches its edge, vehicle outlines that include the showroom and stop at
  the road, parking decks kept in the roof mask, and a bounded wait for
  official building footprints. On the 15 audited sites the mean IoU of the
  public fixtures rose from 0.37 to 0.54 (same sites the rules were designed
  on; not an independent result). Existing results keep their version until
  re-analysed.
- Boundary review names its reasons (low confidence, row of vehicles
  outside, incomplete cadastre, no lot at the point, winter imagery, …) in
  the location dialog. Vehicles outside count only as a real share of the
  lot, and not when parked on the street.
- `npm run benchmark:boundary` uses the app's imagery setting (`auto`)
  instead of Esri and applies the roof mask; `BOUNDARY_BENCHMARK_IMAGERY=esri`
  restores the old setting. New `npm run benchmark:boundary:replay` replays
  frozen inputs offline.

### Added

- Sample data: the docs (Import format → Sample datasets), the quick start
  and the READMEs link the
  [German car dealership dataset](./datasets/README.md)
  with 10, 50, 100, 250 and 500 real dealership locations from OpenStreetMap
  (ODbL 1.0) as CSV and Excel. The files import without changes. In the
  app, the empty location list links to them (opens in the browser).
- App updates: packaged builds check this repository's GitHub releases at
  start-up and once a day. Windows downloads the update in the background
  and installs it on restart; unsigned macOS builds link to the release page.
  The check can be switched off under Settings → General → App & support.
- Support tools under Settings → General → App & support: a rotating log
  file (`userData/logs/main.log`, secrets masked), "Export diagnostics"
  (versions, settings without API keys, record counts, recent log; no
  portfolios) and "Delete all data" (everything except the downloaded
  detection model; the app restarts).
- Accessibility checks: `eslint-plugin-jsx-a11y` in the lint step and an
  axe-core end-to-end test of every page in light and dark theme against
  WCAG 2.2 AA. See `docs/accessibility.md`.
- OpenSSF Scorecard workflow; CodeQL (TypeScript, Python, workflows) runs
  through GitHub's default code-scanning setup.
- Property-based tests (`fast-check`) for the ZIP, XLSX and CSV import
  parsers.

- Parcel overlay (layer panel → Basemap → "Parcels (ALKIS)"): official
  Flurstück outlines from the open map services of 15 states (all except
  Saarland), from zoom 17, over any basemap: as published (mostly yellow)
  on Satellite, in one red on Streets and Terrain. Display only; see
  `docs/cadastre-overlay.md`.
- "Official map (basemap.de)" basemap: the official German topographic map
  of the BKG and the states, built from the same cadastre as the parcel
  overlay. Germany only.
- Roof mask with official building footprints (ALKIS) from 13 states, in
  addition to OSM. Car parks are recognised by their cadastral function and
  never masked. See `docs/official-buildings.md`.
- Official house coordinates for address-only records in 8 states: an exact
  match of street, number and postcode replaces Nominatim's point, which
  often lies on the street. The boundary's provenance names the source.

### Changed

- Interface wording: one term per concept in German (Standort, Exposure,
  Kumulation, Luftbild/Bildstand, Grundstücksgrenze, "Geschätzte Grenze
  (Kreis)" for the circle fallback, Fahrzeugerkennung/Erkennungsmodell for
  the vehicle detector vs. KI-Assistent/KI-Anbieter for the LLM), "du"
  throughout, and real singular/plural forms instead of "Standort(e)". The
  French interface is complete (about 300 missing texts, "Réglages" for the
  app settings next to "Paramètres"); a test keeps de, en and fr on the same
  keys and placeholders, and the offline chat and dashboard commands also
  understand French.
- Dependencies: 42 minor/patch updates for the desktop app (React 19.3,
  Radix, Tailwind 4.3, onnxruntime-node 1.31, Vitest 5.1, Prettier 3.9, …);
  `@types/node` 24 to match Electron's Node; the website on TypeScript 7,
  Vite 8 and `@vitejs/plugin-react` 6; GitHub Actions on checkout v7,
  setup-node v7, upload-artifact v7 and attest-build-provenance v4.
- Dependabot runs monthly with a cooldown and grouped PRs (at most two per
  ecosystem, npm for app and website together).
- Desktop app major updates: Recharts 3 (bar clicks are handled on the bars,
  whose whole row or column stays clickable), TanStack Table 9 (explicit sorting, search and
  pagination features), i18next 26 / react-i18next 17, lucide-react 1,
  Vite 8 with electron-vite 6 and `@vitejs/plugin-react` 6, TypeScript 6,
  ESLint 10 (errors now keep their `cause`). Prettier formatting is checked
  in CI (`npm run format:check`).
- Network requests from the main process and the dealer-directory worker
  use Electron's `net.fetch` instead of Node's fetch: the system proxy and the
  operating system's certificate store (company TLS inspection) now apply.
  Only HTTP(S) URLs are fetched.
- Packaged builds set Electron fuses (no `RunAsNode`, `NODE_OPTIONS` or
  `--inspect`; ASAR integrity validation; app code only from `app.asar`).
- The release workflow runs the end-to-end tests before packaging.
- Accessibility: `<html lang>` follows the interface language; "reduce
  motion" stops animations and map zoom effects; analysis progress, update
  status and chat answers are announced to screen readers; charts are
  keyboard-navigable; muted and success text colours meet 4.5:1 contrast;
  the hazard source select has a label; the dashboard tile toolbar is
  reachable with Tab.

- AI chat answers are short and stick to the question: lead with the
  answer, about 120 words at most unless more detail is asked for, no
  unasked summaries or recommendations, and a hard cap of 1,024 tokens.
  The chat now also knows each location's status, hail zone, vehicle count
  with its source and image date, exposure, EAL, review flag, the largest
  accumulation clusters and which location is selected on the map.
  Underwriting notes are still never sent.
- AI answers render Markdown fully: bold, italic, strikethrough, inline code,
  numbered and nested lists, tables, quotes and code blocks. Previously
  `**bold**` showed its asterisks. Links show their text, with the address
  as tooltip.
- Licence: the project is licensed under PolyForm Noncommercial 1.0.0. Use,
  study, changes and sharing are free for any noncommercial purpose (personal
  use, research, teaching, charities, public institutions); commercial use
  needs a separate licence from the author. Contributions are accepted under
  the terms in CONTRIBUTING.md.

### Fixed

- **Dealership points in a forest.** A point in woodland or open land with
  no building or vehicles near it no longer gets a 160 m lot drawn into the
  trees. Cascade v11 uses the nearest vehicle lot within 250 m, at low
  confidence, or else a 25 m marker. Either way the result is flagged
  "point lies in woodland or open land – correct the position". In the
  location search, an Overture entry without a street is hidden when the
  same dealer with an address is nearby. Otherwise it is marked as an
  approximate position (`docs/boundary-model.md`, "Cascade v11";
  `docs/location-search.md`).
- **Address search when Photon is unreachable.** When Photon (the online
  geocoder) refuses the connection, times out or rate-limits, the search now
  answers from the local dealer directory and the portfolios and says that
  online results are missing, instead of failing with "check your internet
  connection". Photon is asked less often: answers are cached, type-ahead
  requests are not retried, and Photon is paused for a few minutes after a
  failure (`docs/location-search.md`).
- Hailstorm scenario: the map drew the corridor in screen pixels, so its
  width changed with the zoom level and did not match the counted sites. It
  is now a geographic buffer of the set width, measured like the affected
  count.
- A website from the import file was labelled "manuell hinterlegt". It now
  reads "aus der Importdatei" and, like a typed link, is never replaced by
  the automatic lookup.
- The area figure of the fallback detector (no detection model installed)
  was called "Maschinell erkannte Fahrzeuge" and "Fahrzeugzahl aus der
  Luftbild-Erkennung". It now reads "aus der Grundstücksfläche geschätzt
  (keine Fahrzeugerkennung)", and the dashboard marks such values with "≈"
  (`docs/risk-model.md`, "Vehicle count provenance").
- UI/UX audit of all tabs: boundary editing no longer freezes with the
  hail-zone layer on; collapsed docks can be reopened; boundary review
  follows the filter; an import into the empty portfolio keeps its name and
  is saved at once; parameter fields read German numbers ("30.000"); the
  detection model can be installed from Einstellungen; checked boxes are
  visible in dark mode; icon buttons have tooltips; one page-header pattern,
  warning colours from theme tokens, numbers formatted in the UI language.
- Resuming an analysis after a restart: the inputs still to analyse were
  not written to the saved portfolio, so locations of a cut-short import
  that had not started yet were lost on closing the app. They are now
  stored with the session and offered for resuming again.
- Dashboard → Export → PDF report always failed with "autoTable is not a
  function": the bundled main process called the `jspdf-autotable` module
  object instead of its function. All five export types (PDF, Excel, CSV,
  read-only view, portfolio file) are now covered by a test.

### Removed

- The executive summary at the top of the AI chat panel. The chat now opens
  empty and answers only what is asked. Its now unused code (summary stream,
  prompt, the unrouted start page and conversation sidebar) is gone too.
- The "Light" and "Dark" basemaps. Satellite, Streets and Terrain remain; a
  saved light or dark choice opens as Streets.

## [0.4.0] – 2026-11-11

### Added

- Change history per location (detail dialog → Sources): analyses, confirmed
  and changed boundaries, manual and reviewed vehicle counts and changes of
  business type, with time and values. Kept with the portfolio, last 50
  entries.
- Optional own Overpass server (Settings → OpenStreetMap data), asked first
  with the public servers as fallback. With one, analyses wait up to 3 s for
  OSM so roof masking, website lookup and OSM dealer areas work every time.
  See `docs/local-overpass.md`.
- Cadastral parcels for Hamburg, Bremen, Mecklenburg-Vorpommern, Thüringen
  and Rheinland-Pfalz (14 of 16 states). Bayern and Saarland have no open
  service yet.

### Fixed

- Import: a row that could not be analysed (for example an address that
  cannot be found) is now named in the error notice instead of showing an
  internal ID, and "Retry" analyses it again. Before, retry did nothing for
  rows that never reached the map. When every row fails, the notice now also
  shows on the empty map.

### Security

- Website: updated vite to 7.3.7 for the `launch-editor` file-existence check
  bypass on Windows (development server only).
- Desktop app: updated vitest and @vitest/coverage-v8 to 5.0.5 (mock
  registration code injection and redirect allowlist bypass), and overrode
  minimatch to 11.0.5 for typescript-eslint, electron-builder and
  @electron/universal (globparts denial of service). `npm audit` reports no
  vulnerabilities. All are development or build-time dependencies.

### Changed

- Map legend: boundary sources are split into "Manually adjusted" (green;
  every boundary someone edited on the map, whatever its source was) and
  "Automatic, by source" (cadastre, vehicle outline, OSM, estimated circle).
- Map legend: hail zones, business types, boundary sources and vehicles that
  no location in the current map view uses are greyed out. Zoomed in on one
  location, only its entries stay active; zoomed out, those of every location
  in view. With the hail-zone layer on, all zones stay active.
- The vehicle model loads in the background at app start, so the first
  analysis does not wait for it.
- Vehicle detection runs on two inference processes on machines with four or
  more cores, each with half of the cores.
- During a batch analysis the next location's aerial tiles load into the
  cache while the current one is analysed.
- Lot boundaries now follow the detected vehicles (source cascade v2). The
  boundary is the cadastral parcel at the location plus every adjacent parcel
  on which at least ten detected vehicles stand. Where there is no cadastre,
  it is the outline of the vehicle lot. A cached OSM dealer area and the bare
  parcel are only used when no vehicles were seen. On the 17-site benchmark
  the mean overlap with the reference rose from 0.298 to 0.446. The limits
  were chosen on these same sites, so the gain still needs confirming on new
  ones. See "Source cascade" in `docs/boundary-model.md`.
- The analysis no longer waits for OpenStreetMap at all and uses it only when
  it is already cached. The boundary now waits for vehicle detection again.
- The context image for vehicle detection now covers 125 m around the
  location instead of 100 m, so large dealer centres fit.
- The boundary benchmark runs vehicle detection in-process with the installed
  model and no longer queries Overpass.
- An analysis no longer waits minutes for an overloaded Overpass. The roof
  mask, the boundary and the website lookup share one OSM request, which runs
  in the background for at most 60 s and is cached for the next analysis.
- The website lookup and the NatCat lookup run in parallel with imagery,
  detection and the boundary.
- The website comes from the boundary's OSM data instead of a separate
  Overpass query. It now searches 300 m around the site instead of 500 m.
- Each analysis logs its total time and the time of every step.
- Map notices share one layout with a concrete action each. Boundaries to
  check are walked through one by one ("Yes, confirm", "Correct", "Next").
  Editing shows its own notice with "Done", failed analyses offer "Try
  again", and the missing-model notice links to the settings.
- "Edit boundaries" and "Correct" open the layer panel at the boundaries
  section instead of leaving the editing controls hidden.
- The imagery version select is never disabled or replaced by a
  placeholder while archive versions load. It matches the basemap select and
  shows the drawn image's date and source below it. The counted image stays
  on while the selected site is within about one and a half viewports.
- The legend names boundary sources like the detail dialog, highlights the
  ones on the map, and lists retired sources only when such a boundary is
  shown.
- Map section made consistent after a full walk-through: layer-panel section
  titles in sentence case without wrapping, one style for every select and
  input, disabled actions explain why, marker popup buttons match the app's
  buttons, disclosure rows use the same chevron everywhere, all top notices
  share one layout and keep clear of the zoom control, and the locations
  header wraps its actions instead of clipping them.
- Deleting a location from the marker's context menu now asks for
  confirmation, like deleting from the list.
- The detail dialog's OpenStreetMap lookup gives up after 15 s instead of
  showing "loading" for minutes while Overpass is overloaded.
- Location detail dialog rebuilt for progressive disclosure: name, badges,
  four key figures (hail EAL with portfolio rank, vehicles, exposure,
  boundary status) and only actionable notices on top; overview, site,
  contract and sources tabs below. Boundaries can be confirmed, edited on
  the map or swapped for another computed candidate from the dialog,
  previous/next arrows step through the portfolio, and notes save
  automatically. Duplicate figures, positive "system messages" and the
  empty hail-source block are gone; candidate labels are translated.
- Taking another boundary suggestion now asks first (area and confidence of
  both, with a warning when it is less certain), offers "Undo" afterwards,
  and records that it was chosen manually. "Original boundary" restores the
  automatic result and recounts the vehicles. The vehicle outline is no
  longer offered next to parcels that already hold most of the vehicles,
  and a reviewer's earlier choice no longer replaces the original as the
  restore target.

### Removed

- The fusion engine, the legacy candidate ranking and their sources (Nominatim
  polygons, the Overture CLI adapter, the aerial paved-surface heuristic),
  together with `@turf/centroid`, `@turf/distance` and `@turf/intersect`.

## [0.3.0] – 2026-11-10

### Security

- Updated Electron to 44.10.2 and zod to 4.6.7, and refreshed transitive
  dependencies (dompurify, undici, vite) to clear the critical and high
  `npm audit` findings that blocked the release. zod 4 treats enum-keyed
  records as exhaustive, so the NatCat connector map now uses
  `z.partialRecord` to keep loading settings with only some providers
  configured.

### Changed

- Lot boundaries are now found by a source cascade instead of the
  multi-source fusion engine. The sources are asked in a fixed order: OSM
  car-dealer area at the point, the ALKIS parcel containing the point, OSM
  parking at the point, the aerial paved surface, and finally a 100 m circle.
  The first source whose rule matches wins. Nothing is blended or enlarged
  automatically; geometries from later sources are offered as alternatives
  in the candidate list. Only an OSM dealer area at the point passes without
  review. The detail dialog shows "Engine: Quellen-Kaskade" and one line per
  consulted source explaining why it was or was not used. Saved boundaries
  are kept; re-analyse a location to get a cascade result. See "Source
  cascade" in `docs/boundary-model.md`.

### Added

- Smarter location search. Queries are understood offline: "Müller" finds
  "Mueller", "VW" finds "Volkswagen", typos like "Autohaus Mueler" still
  match, a city or postcode at the end ("Autohaus Müller Dresden") focuses
  the search on that area, and kind words ("Motorradhändler", "Wohnmobil",
  "LKW", "Gebrauchtwagen") pick the matching Overture dealers. OSM and
  Overture hits are now ranked by one explainable score instead of source
  order, and a place both sources know is tagged "OSM + Overture". A
  suggestion that already is a saved portfolio location shows "In portfolio"
  with the start of its note and ranks higher. The app checks once a day
  whether Overture published a newer dealer release and says so in Settings
  and under the search results. See `docs/location-search.md`.

- Project homepage in `website/` (Vite, React, Tailwind CSS 4, shadcn/ui)
  with an overview and the download options, plus a user guide split into
  one page per topic under `/docs/` (old `/docs/#topic` links redirect). The
  site is available in English, German and French; a language switcher sits
  in the header, the first visit follows the browser language and the choice
  is remembered. The `Pages` workflow builds it on every change and deploys it
  to GitHub Pages from `main`.

### Removed

- All perils except hail (risk model `screening-0.5.0`): storm, lightning,
  snow, flood and heat are no longer scored, shown, exported or sent to the
  AI assistant. Removed with them: their score caps on the parameters page,
  the per-peril map overlays (replaced by a single "Hail score" layer), the
  extra scores in the location details, the hazard-coverage dashboard widget,
  the ZÜRS Geo import (flood and heavy-rain classes, incl. its IPC channels)
  and the flood providers JBA, Fathom and JRC. The NatCat settings now choose
  one hail source instead of a source per peril; providers are asked for
  `hail` only. Open-Meteo is queried for CAPE only. Saved portfolios and
  settings still load: values of removed perils and providers are dropped,
  and older results are offered for recalculation.

### Fixed

- Licences: replaced `react-leaflet` (Hippocratic-2.1, which adds use
  restrictions that conflict with the project's licence) with small in-house React
  bindings for Leaflet (`components/map/leaflet-react.tsx`) that keep the same
  component API. Corrected the orthophoto licences for Thüringen
  (dl-de/by-2-0), Mecklenburg-Vorpommern (CC BY 4.0), Hessen (dl-de/zero-2-0),
  Saarland (dl-de/by-2-0) and Bremen (CC BY 4.0) in the app's attribution and
  in `training/fetch_tiles.py`, as stated in the providers' metadata.
- Packaged builds now include `LICENSE` and a generated
  `THIRD_PARTY_NOTICES.txt` with the licence texts of all production
  dependencies (`resources/licenses/`).

### Added

- Lot boundaries (fusion engine v4): vehicles detected on the context image
  are now evidence for the boundary itself. Detection runs before the
  boundary instead of after it; parked-car clusters next to a partly mapped
  forecourt extend the lot. Vehicle evidence alone never confirms a site, is
  damped outside the site's cadastral parcels and ignored on another
  business's premises. Weighted by `boundaryVehicleEvidenceWeight` (0 turns
  it off). See `docs/boundary-model.md`.
- Address-only records are geocoded by scoring Nominatim hits (postcode,
  house number, dealership name, vehicle-trade POI) instead of taking the
  first hit; an additional name-and-address query finds the dealership POI.
  Distant hits that score alike are flagged for boundary review.
- Hail-focused dashboard, based on underwriter feedback: KPI row (locations,
  vehicles parked in the open, exposure, hail EAL, largest accumulation,
  locations in hail zone ≥ 4), a "Largest accumulations" list whose rows
  expand into their locations and open on the map, a hail-zone distribution,
  top locations by hail EAL, and rule-based "Review notes" that show the rule
  behind every note. Every tile has an ⓘ explanation of what it shows, how it
  is calculated, and its limits.
- Dashboard banner to recalculate locations scored with an older risk model.

- Dealer directory from Overture Maps (Settings → "Dealer directory"): a
  one-time download (about 500 MB, a few minutes, in a background worker)
  stores about 45,000 car, used-car, motorcycle, truck and RV dealers in
  Germany locally (about 12 MB, SQLite FTS5). Location search merges them with
  the live OSM results; a dealer both sources know is listed once, and each
  suggestion shows its source. Filters: Overture `basic_category`
  `auto_dealer`/`vehicle_dealer` (road vehicles only), confidence ≥ 0.5, not
  closed, country DE. Data: Overture Maps Foundation, CDLA Permissive 2.0;
  contains Foursquare data (Apache 2.0). Methodology: `docs/dealer-directory.md`.
- Map pin hover now shows the hail risk (spelled out, with level) and the
  vehicle count; the popup no longer lists a second "top peril" score.
- Boundary review banner explains how to resolve it and opens boundary
  editing directly. A flagged boundary can be confirmed from the pin popup
  ("Confirm boundary"); the confirmation timestamp is stored on the boundary
  and recorded as a limitation ("confirmed by visual review, not a cadastral
  survey").
- Automatic aerial imagery per location: the newest of Esri World Imagery and
  the official state orthophoto (14 German states, open services) is used for
  both the map and vehicle detection. A sharper source may be up to 6 months
  older. The choice, capture date and alternatives are stored with every
  detection and shown in the detail dialog. Methodology:
  `docs/imagery-sources.md`.
- Map legend (expanded) shows the satellite image's metadata at the map
  centre: capture date (flagged from 2 years), source, sensor, resolution,
  positional accuracy, zoom range, Esri release, attribution and the
  selection reason.
- Natural hazard data sources per peril: a primary source for all perils plus
  per-peril choices (e.g. flood from a flood specialist), with fallback along
  chosen source → imported ZÜRS data → primary source → screening, recorded
  in the evidence. "Reset to default" returns every peril to the Open-Meteo
  screening. Methodology and deterministic fixtures:
  `docs/risk-model.md` ("Source routing per peril"), `natcat-routing.test.ts`.
- Provider catalog in the settings (Swiss Re CatNet, Munich Re, Moody's RMS,
  Verisk, JBA, Fathom, custom API; ZÜRS Geo import; JRC flood maps planned)
  with coverage, license and connection status, plus per-provider connectors
  (HTTPS endpoint, keychain-stored key, connection test).
- AI setup flow: chat, dashboard assistant, executive summary and underwriting
  memo show a "Set up AI" prompt that links to the AI settings instead of
  failing with `LLM 401`. The main process refuses requests before any network
  call when no model or key is configured (`LLM_NOT_CONFIGURED`).
- AI settings: "Test connection" (one minimal request over the chat's streaming
  path, with a specific hint for rejected keys, unknown models and unreachable
  servers) and "Load models", which reads the model list live from the
  provider (OpenAI, Anthropic, local runtime), so new models need no app
  update.
- Local model provider with Ollama, LM Studio and llama.cpp presets. Restricted
  to loopback URLs, never sends an API key, and uses a longer timeout for the
  first request that loads the model.
- Hugging Face model browser for local models: live search of GGUF
  text-generation repositories (trending, downloads, likes) and one-click
  install of a quantization into Ollama (`ollama pull hf.co/<repo>:<quant>`)
  with progress and cancel.

- Boundary benchmark: `npm run benchmark:boundary` scores lot detection against
  a committed set of 17 real OpenStreetMap dealership areas across nine states
  (`resources/benchmarks/boundary-public-fixtures.json`, ODbL). Results are
  reported for tuning and geographic hold-out strata separately, and the
  pre-rewrite baseline is recorded in `boundary-baseline.json`.
- `scripts/export-boundary-groundtruth.mjs` turns saved manual boundary
  corrections into a second, local-only evaluation set. It refuses to write
  anywhere inside the git working tree, and `*.local.json` is gitignored,
  because that data is customer-derived.
- Metric evidence raster for the boundary fusion engine
  (`src/main/services/boundary/{grid,rasterize,region-grow}.ts`): polygon,
  polyline, disk and watertight barrier rasterization with morphology, a 0.5 m
  raster IoU, and hysteresis seeded region growing with area and radius caps.
  Barriers are rasterized as 4-connected chains and growth is 4-connected, so a
  one-cell fence is provably watertight.
- Address-matched lot geometry from Nominatim (`polygon_geojson=1`), gated on
  proximity to the geocoded point so a same-named branch in another city cannot
  be matched.
- Evidence-fusion boundary engine, behind the new `boundaryEngine` setting and
  **off by default**. Instead of ranking candidate polygons and keeping one, it
  rasterizes every source into one 0.5 m metric grid, grows the site out of the
  combined evidence from the anchor, and vectorizes the result — contour
  tracing, simplification, and squaring up against the site's own dominant
  axis. A dealership lot is normally the union of things several sources each
  describe only partly, which is a shape no amount of choosing between sources
  can produce. It stays off until it beats the candidate chain on the hold-out
  stratum of the public benchmark; compare with `npm run benchmark:boundary`
  and `npm run benchmark:boundary:fused`.
- Fences and walls act as hard cuts that region growing cannot cross, and are
  rasterized as 4-connected chains to match 4-connected growth, so a one-cell
  barrier is watertight rather than leaking diagonally.
- The cadastre now reinforces rather than originates: the anchor parcel adds
  weight only where operational evidence already exists. A parcel is a legal
  unit, routinely larger or smaller than the lot, and as a plain positive it
  floods the region out to its own edges.
- `docs/boundary-model.md` documents the method, the measured baseline and the
  model's limitations.

### Changed

- **Risk model `screening-0.4.0`: hail-only EAL** —
  `EAL = N × λ_z × (p_S·S_S + p_M·S_M + p_L·S_L)` with the vehicles parked in
  the open (N), damaging hail events per year by hail zone (λ_z), and the
  share (p) and per-vehicle loss (S) of small, medium, and large events. The
  defaults are uncalibrated placeholders and editable under Parameters → Hail
  EAL. Wind, flood, lightning, snow, and heat no longer contribute to the EAL;
  their scores remain in the detail view. Methodology: `docs/risk-model.md`.
- The critical review note now fires from hail zone 5 (`alertHailZone`)
  instead of a 0–100 score of 75.
- German is the default language for new installations; the dashboard no
  longer mixes German and English.

### Removed

- Dashboard tiles for the PML, peril coverage and concentration, the seasonal
  risk profile, the risk-level donut, "extreme risks", and the statistical
  outlier list (z-scores). The PML is still available to the AI assistant.

- The CatNet adapter is now the generic hazard API adapter
  (`hazard-api.service.ts`, contract in `docs/risk-model.md`); CatNet settings
  and its stored key migrate automatically.
- Boundary overlap is now measured on a 0.5 m raster. The previous
  `approximatePolygonIoU` clamps to a 200x200 sample grid, which over a 400 m
  site is 2 m per cell — too coarse to resolve the 2 m outline tolerance it was
  reported alongside. It remains in use for the cheaper in-pipeline source
  agreement signal.
- Aerial tile requests are capped at 8 concurrent fetches instead of being
  fired all at once, so a wide capture box cannot flood the imagery provider.
- Overpass requests now retry once with a 30 s timeout. `fetchWithResilience`
  defaults POST to zero retries because POST is not generally idempotent, but
  an Overpass query is a read, and both mirrors failing at once previously
  discarded all vector evidence for a site.
- Cadastral and OSM vector responses use dedicated cache lifetimes (30 d and
  7 d). Re-fetching fences, roads and parcels at the 1 h Overpass TTL was pure
  latency.
- OSM evidence is collected in one cached Overpass round trip instead of two
  separate queries, and now also returns fences and walls, public roads,
  internal parking aisles, railways, watercourses, vegetation and address
  nodes. Multipolygon relations are resolved, so buildings and land use mapped
  that way are visible for the first time; the building search radius went from
  60 m to 300 m, which previously missed showrooms set back from the road.
- Cadastral lookup returns every parcel within 250 m rather than the single
  parcel containing the geocoded point, and detects a truncated WFS response.
  Dealerships routinely occupy several adjacent parcels.
- A third Overpass mirror was added, and mirrors are now tracked by the shared
  circuit breaker so a failing one is skipped rather than retried on every
  request.

### Added

- Cadastral snapping: when the grown region and the cadastre agree, the fused
  outline is replaced by the union of the parcels the site actually occupies.
  Assembly anchors on parcels containing the reference point or covering the
  mapped footprint, then expands along shared boundaries onto parcels carrying
  their own evidence — never onto unevidenced neighbours, however adjacent.
  Adjacency is measured as shared boundary length, because `@turf/intersect`
  returns null for abutting parcels (a shared edge has zero area) and would
  report every neighbour as non-adjacent while appearing to work.
- Cadastral lookups now report whether the reference point actually falls
  inside a returned parcel (`containsAnchor`). A parcel containing the point
  identifies the property; the nearest parcel is a guess that happens to be
  close, and the two were previously indistinguishable.

### Fixed

- Locations added from search no longer look identical to an existing branch
  of the same dealer group: when the name is already in the portfolio at a
  different site (Overture lists e.g. four branches of one dealer under the same name)
  or is only a brand ("Opel"), the street — or the town — is appended. The
  same site picked again keeps its name, so the duplicate check still skips it.
- Location search finds more businesses: legal forms ("GmbH & Co. KG") are
  dropped from the query because OSM names rarely carry them and Photon then
  returned other dealerships; a second query restricted to car dealerships
  (`shop=car`) is merged in; results are biased towards the visible map area
  (or Germany) and up to 8 are shown. Photon is limited to two concurrent
  requests.
- CSV/Excel import recognises "Dealership Name" and other common name
  headers (umlaut aliases such as "Händler"/"Länge" never matched before), no
  longer names locations after an ID column, and joins split Street / House
  Number / Postal Code / City columns into the address so the postal-code
  hail zone is found.
- Large imports no longer stall the app: vehicle dots are drawn only for the
  selected location (and every location in view from zoom 15), markers are
  added in bulk, and pending pins are inserted in one update.
- Batch analysis runs three locations in parallel, shows a progress bar with
  a remaining-time estimate, and saves a checkpoint every 25 locations. Main
  paces Nominatim to 1 request/s and caps Overpass at two concurrent requests
  per mirror, per the services' fair-use policies.
- Saving a manual boundary edit now clears the review flag; previously the
  edited boundary kept `reviewRequired` and the warning never went away.
- Vehicle detection no longer runs on Esri's grey "Map data not yet
  available" placeholders where Esri has no z20 imagery; such tiles now count
  as missing and the capture falls back a zoom level.
- API natural hazard values (CatNet) were stored like an import and re-used on
  every re-analysis, so later settings changes never took effect. Imports are
  now kept separately (`natCatImport`) and API sources are re-queried.
- The OSM lookup that finds dealership lots never returned anything. Its
  Overpass query ended in `out geom center tags;`, which yields elements with no
  `geometry` array at all, so every element was discarded by the caller's
  geometry-length check. Queried directly, that statement returned 38 elements
  around a test site — including the very way used as a benchmark reference —
  and not one carried geometry. It now uses `out geom;`. This was the single
  largest cause of poor lot detection: outside the seven states with a cadastre
  service, detection fell straight through to a drawn 100 m circle.
- A source that could not be reached was cached as "this site has nothing".
  `cached()` stores whatever its fetcher returns, so one unreachable moment
  persisted an empty result for the whole TTL — seven days for OSM evidence,
  thirty for cadastral parcels — leaving the engine blind to a site long after
  the service recovered. Reachability failures are no longer written to the
  cache; a genuinely empty answer still is, because that is a real result.
- Overpass rate limiting (HTTP 429) is handled as its own case. The generic
  retry policy retried after 250 ms, which burns the remaining quota and
  extends the block. The mirror is now stood down for the period its
  `Retry-After` header asks for, capped at 30 minutes.
- The boundary review rule existed in two copies, in the main process and in
  the renderer store, and had already drifted. Both now use
  `src/shared/boundary-review.ts`, so changing a review threshold can no longer
  silently clear a flag that detection had set.
- The endpoint circuit breaker never opened. A circuit that had recorded
  failures but had not yet tripped carried `openUntil = 0`, which the expiry
  check read as "already elapsed" and deleted — and callers ask before every
  attempt, so the failure count could never reach the threshold.
- Candidate geometry was accepted up to 2,000,000 m² while the plausibility
  score returned 0 above 250,000 m², so an implausibly large polygon scored
  zero there yet still collected points from every other ranking term. Both now
  share one set of per-role area bounds.
- `boundary:detect` now accepts session parameters. Detections triggered from
  the renderer previously ran on defaults and ignored every boundary threshold
  configured on the parameters page.

## [0.2.1] – 2026-09-13

### Added

- Added a shared HTTP resilience layer with bounded timeouts and retries for
  safe idempotent provider requests.
- Added stale-if-offline cache fallback and versioned SQLite migrations with a
  pre-migration backup.
- Batch analysis can now be stopped after the active location, and failures
  are retained per location while the remaining portfolio continues.
- Expanded automated coverage to 121 tests, including tile mosaics, temporal
  changes, settings/keychain fallbacks, detector fallbacks, boundary/hull
  geometry, and UI risk mappings; raised the global coverage gates.

### Changed

- Replaced the convex hull used for the aerial paved-surface boundary
  candidate with a concave ("digging") hull, so non-convex sites (common on
  industrial estates) no longer get a straight bridging edge across a
  missing corner that silently swallows neighbouring land, roads, or
  vegetation.
- Raised the vehicle-detection capture resolution (`DETECTION_ZOOM` 19→20)
  to better separate closely parked vehicles in dense/industrial lots, with
  automatic one-zoom-level fallback when a region doesn't publish imagery
  that sharp. Vehicle size sanity-checks now use real-world meters instead
  of a fixed pixel threshold, so they stay correct at any capture zoom.
- Removed the per-class van/truck/bus vehicle value parameters from
  Settings — the detector reports one underwriting category (every vehicle
  counted as a car; see `detection.service.ts`), so those fields never fed
  into any calculation and only implied a distinction the app doesn't make.

## [0.2.0] – 2026-09-13

### Added

- Repository hardening: pinned GitHub Actions, dependency review, release
  checksums/SBOM/provenance, community issue forms, and agent instructions.
- Added a source-aware natural-catastrophe provider architecture with
  automatic ZÜRS Geo CSV/XLSX import, encrypted CatNet credentials, HTTPS API
  lookup, provider evidence, and risk-score overrides with screening
  fallbacks.

### Changed

- Hardened local persistence against damaged settings, session, conversation,
  dashboard, and cache records.
- Deferred Keychain decryption until an API key is actually needed, avoiding a
  macOS credential prompt during normal startup.
- Made settings writes safer by persisting WMS templates on blur and showing
  recoverable errors in the settings page.

## [0.1.0] – 2026-08-20

### Added

- Electron desktop app (3-process model: Main / Preload / Renderer).
- CSV import and manual location entry with geocoding (Nominatim).
- Lot boundary detection with a fallback chain
  (ALKIS → OSM → Overture → MS Buildings → synthetic circle) and manual
  polygon correction (Geoman).
- AI vehicle detection via YOLOv26 ONNX (sliding window + soft-NMS) with a
  stub fallback.
- Risk scoring across 5 perils (wind, lightning, snow, flood, hail),
  including EAL, PML, cluster risk, and scenario simulation.
- Map visualisation (Leaflet) with peril, boundary, detection, and cluster
  layers.
- Dashboard: KPIs, charts, sortable/filterable table, detail dialog,
  portfolio comparison.
- LLM layer (Ollama / OpenAI / Claude / Gemini) for memos, executive
  summaries, portfolio chat, and natural-language queries with streaming.
- Local persistence (SQLite) + persistent API cache.
- Export as PDF, Excel, CSV, plus portfolio file (`.drm`).
- i18n (de / en / fr).

[Unreleased]: https://github.com/JanisKre/DealerShipRiskMappingApp/compare/v0.9.1...HEAD
[0.9.1]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.9.1
[0.9.0]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.9.0
[0.8.2]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.8.2
[0.8.1]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.8.1
[0.8.0]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.8.0
[0.7.0]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.7.0
[0.6.0]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.6.0
[0.5.0]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.5.0
[0.4.0]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.4.0
[0.3.0]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.3.0
[0.2.1]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.2.1
[0.2.0]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.2.0
[0.1.0]: https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.1.0
