# Vehicle detector training

This folder trains the app's vehicle detector on **nadir orthophotos**. The
model the app ships with (`dealer_vehicles.onnx`, YOLO11s-OBB) was trained
with this pipeline on dealership orthophotos. The detector it replaced was
trained on VisDrone, which is low-altitude and often oblique drone video,
and under-counted tightly parked rows on dealership lots. The pipeline
below fine-tunes a DOTA-pretrained **oriented-box** YOLO model on
dealership tiles at 0.10 m/px. It runs
locally on a MacBook Air M4 with 16 GB.

Nothing produced here is committed: `data/`, `runs/`, `export/`, and all
weights are git-ignored. Imagery and labels can reveal dealership locations.

## Quick start

```bash
training/start_studio.sh            # sets up what is missing, then opens the studio
training/start_studio.sh --check    # only lists what is missing
```

The script creates `.venv` (Python 3.11 or 3.12), installs the locked
packages, also when the lock changed since the last start, runs `npm ci` and `npm run build:studio` in
`desktop-app/` when needed, and starts `studio.py`; extra options such as
`--port 8771` are passed through. With Claude Code, saying "start the
training studio" does the same (see `.claude/skills/training-studio`).

`TRAINING_DATA_DIR` and `TRAINING_APP_MODELS_DIR` point all scripts at
another data folder and model folder, for example a copy to try the studio
on without touching the real labels or the app's installed model.

**Sandbox mode.** With `TRAINING_DATA_DIR` set, everything the scripts write
stays in that folder: `runs/`, `export/` and `dataset.yaml` are created
inside it (`common.WORK`) instead of in `training/`. Start weights
(`yolo*-obb.pt`) are looked up there first, then in `training/` (read only).
The studio shows a "Sandbox" badge and refuses what would reach outside:
"Installiertes Modell ausliefern" (it edits the tracked
`desktop-app/src/shared/model-release.json`), "Korrekturen aus der App
übernehmen" unless `TRAINING_APP_MODELS_DIR` is also set (the app database
is then read from next to that folder), and "Installieren" without
`TRAINING_APP_MODELS_DIR`. Without the variables nothing changes:
`training/data`, `training/runs`, `training/export`, `training/dataset.yaml`.

### Your own data

A fresh clone has no imagery or labels. The studio's Übersicht walks you
through the first steps ("Einrichten"), one button each; the same steps
work on the command line:

1. Take a dealer list, for example
   `car_dealerships_germany_100.csv` from
   [`datasets/data/`](../datasets/README.md) in this repository
   (OSM, ODbL 1.0).
2. **Standortliste anlegen**: upload the CSV in the studio (stored as
   `data/dealers.csv`; it needs the columns `ID`, `OSM ID`, `Latitude`,
   `Longitude`, `Federal State`, `Dealership Name`, `City`), or run
   `.venv/bin/python select_sites.py ../datasets/data/car_dealerships_germany_100.csv --count 80`.
   Either writes `data/sites.csv`.
3. **Kacheln laden**: the studio's button, or
   `.venv/bin/python fetch_tiles.py data/sites.csv`, loads the tiles from
   the open state orthophoto services.
4. **Startgewichte laden**: downloads `yolo11s-obb.pt` (DOTA, about 20 MB)
   from Ultralytics' GitHub release into `training/` (in a sandbox: into
   the data folder) and checks its SHA-256. This is the only studio step that goes online.
5. **Erste Vorschläge berechnen**: `autolabel.py --weights yolo11s-obb.pt
   --dota` fills the Labeln queue (`data/autolabel/`) with the start
   weights' vehicle boxes (DOTA classes 9/10 only, tiles shrunk to 448 px).
   This is the same queue later rounds refresh with your own model, so
   there is one labelling path. (`prelabel.py` still writes YOLO files to
   `data/labels/` for X-AnyLabeling; the studio does not read those.)
6. Label in the studio, finish whole sites, build the dataset and start the
   first full training from the DOTA weights in the Training tab (it needs
   at least 5 finished sites; 40+ are better). Later rounds use
   "Speichern & neu trainieren".

## Setup

```bash
cd training
python3.12 -m venv .venv && source .venv/bin/activate
pip install --require-hashes --only-binary :all: -r requirements.lock.txt   # Python 3.11: requirements.lock-py311.txt

# Labelling GUI X-AnyLabeling in its own venv (it needs its own Qt; GPL-3.0, local tool only)
python3.12 -m venv .venv-label
.venv-label/bin/pip install --require-hashes --only-binary :all: -r requirements-label.lock.txt
```

The locks pin every package, also the indirect ones, with its version and
hashes, for macOS, Linux and Windows. pip then refuses anything else, so a
new or swapped release on PyPI does not reach the machine by itself.
`start_studio.sh` installs the lock again when it changed; to get rid of
packages that are no longer in it, delete `.venv` first. The ranges are in
`requirements.txt` and `requirements-label.txt`; each lock names the command
that compiles it. Dependabot raises `requirements.lock.txt`. Afterwards
recompile the lock for Python 3.11, and after a torch or ultralytics update both.
`check_locks.sh` (needs uv) says whether every lock can still be installed on
Linux, Windows and macOS 15 or newer; CI runs it on every pull request.

The scripts turn off Ultralytics' habit of installing packages by itself
(`YOLO_AUTOINSTALL`, `common.py`). On macOS its export check would otherwise
replace `onnx` with an old, vulnerable version.

`evaluate.py --prompt` (open-vocabulary models) needs CLIP, which is not on
PyPI and so has no hash to pin. Install it by its commit when you need it:

```bash
pip install --no-deps "clip @ git+https://github.com/ultralytics/CLIP.git@7ffa84b3bfa40c42ecc1c77147a855e69cb2dd40"
```

### Model files from elsewhere

A `.pt` file is a Python pickle, and loading one normally can run any code in
it. `checkpoints.py` therefore stands between every script and such a file:

- All scripts load weights with `checkpoints.load_model`, which rebuilds known
  model classes only (Ultralytics' restricted loading) and refuses the rest.
- The start weights `yolo11s-obb.pt`, `yolo26s-obb.pt` and `yolo26x-obb.pt`
  are compared with the SHA-256 written down there before every use.
- `package_job.py import` and `hub_publish.py verify` accept a checkpoint only
  if it holds nothing but the exact names our own models need.

`python checkpoints.py check <file>` does the last check for a single file. If
a new Ultralytics version needs another name, the message says which; look it
up before adding it to the list.

## Studio: the whole pipeline in the browser

```bash
cd ../desktop-app && npm run build:studio   # once, and after studio UI changes
cd ../training && python studio.py          # opens http://127.0.0.1:8770
```

The studio is one page with four tabs. Its interface is in German, English
or French: the language switch is in the navbar (Deutsch / English /
Français), the choice is remembered in the browser, and without one the
studio follows the browser's language (German otherwise). Numbers and dates
follow the chosen language. The texts live in
`desktop-app/src/studio/locales/{de,en,fr}.json`; a test checks that the
three files have the same keys and that every code, stage and job title
`studio.py` sends has a translation.

- **Übersicht** – where every step stands (sites per state, open questions,
  rounds, installed model) and what to do next.
- **Labeln** – the labelling editor. Left: the open sites, each with its
  nine tiles (pink = open questions, green = done). Middle: the tile with
  the model's boxes. The toolbar holds the tools for new boxes (select,
  **set a vehicle with one click**, sized and turned like its neighbours,
  **drag a box**), undo/redo and fit; zoom with the mouse wheel, pan by
  dragging empty ground. A card at the tile shows what you can do with the
  selected box: "Ist das ein Fahrzeug?" Ja / Nein / Später for suggestions,
  turn 90° or delete for accepted boxes. Drag a box to move it, its corners
  to resize, the round handle to turn it. Changes save themselves; "Kachel
  fertig" finishes the tile (unanswered questions count as "no", as in
  `review.py`) and opens the next one. There is **one class**: every box
  is a vehicle (see below). The "Audit" tab does the same for finished
  sites. Seldom-used steps (new suggestions, audit questions, error
  analysis, site list, tiles, app corrections, Claude sheets) are in the
  "Werkzeuge" menu; a step that cannot run says why underneath.

  The neighbouring tiles are shown dimmed around the tile, so a vehicle cut
  at the edge is seen whole. Each part still gets its own box on its own
  tile, also when the other part has one already.

  **Schnellprüfung** (switch above the site list) asks the open questions of
  all tiles together: eight crops per page, one kind of question per page
  (labels no model sees, missing labels, found by the second model only, the
  two models disagree, unsure, weak hits). Mark the exceptions with a click or
  `1`–`8`, then `J` (all others are vehicles) or `N` (all others are not).
  The clock or Shift + digit leaves a crop open, `U` takes the last page back.
  Nothing counts as "no" unanswered here, and no tile is finished: in "Offene
  Standorte" look at every tile once afterwards (vehicles the model missed)
  and press "Kachel fertig". In the audit, "beantwortete Kacheln übernehmen"
  finishes all tiles without an open question together, including those that
  had none. Test and validation sites are left out of both; they stay a
  tile-by-tile job, because confirming whole pages hides what is missing
  (`quick_questions`, `save_answers` and `finish_answered_audit` in
  `studio.py`).

  Saving rules: a finished tile stays finished when you edit it again (the
  change goes into its labels at once). In the Audit tab, an unanswered
  "Ist dieses Label richtig?" keeps the label; only unanswered model
  suggestions count as "no". A finished audit tile is merged and read only.
  A save the server refuses is shown once and not retried; while new
  suggestions are being computed (or the studio is unreachable) saving
  pauses with a notice and resumes by itself, also for tiles you left
  meanwhile. Shortcuts (J, N, R, V, A, B, Entf/⌫, ⌘Z/Strg+Z, ⇧⌘Z/Strg+Y)
  act on the tile; Enter (Kachel fertig), Space (pan) and Tab (next
  question, only while the tile has focus) never override a focused
  button, field or dialog. The keyboard button in the toolbar (or "?")
  lists them all, and the buttons' tooltips name their key. "Später"
  leaves a question open (on the last one it just deselects it; "Kachel
  fertig" then counts it as "no").
- **Aufgaben** – everything only a person can decide, in one list and in the
  best order: checking the validation labels, open training questions, sealed
  test sites. Shows what is left and roughly how long it takes; see "Checking
  the validation labels" below.
- **Training** – rounds, mAP curves, dataset, and a full training from the
  DOTA weights.
- **Modelle** – count error per threshold (app pipeline and Ultralytics),
  a suggested default threshold, export, install (with backup) and the
  release pin.

**Rounds.** Label a batch (say 100 tiles), then press "Speichern & neu
trainieren". The studio runs, in the background:

1. `make_dataset.py` (finished sites only; pseudo-labels off by default),
2. `train.py` fine-tuning from the previous round (15 epochs, about
   25 minutes on the M4 Air),
3. `evaluate.py --sweep` and the app-pipeline benchmark on the 11
   validation sites,
4. `export.py` (not installed),
5. `autolabel.py` with the new model for the tiles still open.

You keep labelling meanwhile; only while step 5 rewrites the suggestions
are saves paused for a minute or two (they resume by themselves). A round
needs at least 5 finished sites and is refused before it starts otherwise.
The round runs unattended. If a step of 3 or 4 fails, the round goes on, so
the suggestions are ready afterwards; the round then shows which steps are
missing (`failedStages`), and "Messen" under "Modelle" repeats them. A step
that needs a failed one is skipped (the app benchmark without a fresh export
would measure the previous model). A failed dataset or training still ends the
round. On a Mac the job keeps the computer awake until it ends; closing the
lid still puts it to sleep.
Its outcome is kept in `data/studio/rounds.json`: a failed, cancelled or
interrupted round shows as such, with its stage, and does not reset the
"since the last round" counter. Nothing is installed automatically:
compare the round under "Modelle" and install it when it is better. Only
**complete** sites (all nine tiles done) enter the training set, so finish
sites rather than single tiles.

The studio binds to 127.0.0.1, refuses other hosts and origins and needs a
per-start token for every write; so does `review.py`. Job logs, rounds and evaluation results are
in `data/studio/` (git-ignored like all of `data/`). Steps run detached:
closing the page or stopping the studio does not stop a training run. If
the job driver itself dies, the job shows as "unterbrochen"; "Abbrechen"
then stops whatever of it still runs. A failed step shows its stage and the
last message it printed; the full log is one click further.

Refusals from `studio.py` are JSON `{"error", "code", "params"}`. The codes
are stable and listed in `studio.py` (`MESSAGES`), so the page can explain
them in its own words. Jobs carry stable keys the same way: every stage has
a `key` (`STAGES`) and every job a `titleKey` with `titleParams`
(`TITLES`); the German `name` and `title` stay for the log and the command
line. Confirmations (install, ship, cancel a step, download start weights)
use the studio's own dialog, not the browser's. Checks: `.venv/bin/python -m unittest discover -s
tests` (sandboxed, no torch, no network) and `npm test` in `desktop-app/`
(`src/studio/**/*.test.ts`). `review.py` still works on its own.

## Workflow

| Step | Command | Result |
|---|---|---|
| 0. Sites | `python select_sites.py dealers.csv --count 80` | `data/sites.csv`, spread over all states |
| 0b. Negatives (optional) | `python select_negatives.py --count 40`, then `python fetch_tiles.py data/negatives.csv` | One tile each of large rooftop solar arrays in `data/raw/` |
| 1. Tiles | `python fetch_tiles.py data/sites.csv` | 640 px tiles at 0.10 m/px in `data/raw/` |
| 2. Public data (experiments only) | `python convert_public.py --src <DLR 3K folder>` | `data/public/images` and `data/public/labels`. A model trained with DLR 3K, or from one that was, cannot be published (see [Licences](#licences)); build with `--no-public` otherwise |
| 3. Pre-label | `python prelabel.py` | Suggestions per tile in `data/labels/` |
| 3b. Check | `python preview.py data/raw` | Labels drawn into `data/preview/` |
| 4. Correct | `python label.py` | Corrections in `data/raw/*.json`; finished tiles ticked in the tool |
| 5. Dataset | `python make_dataset.py` | `data/dataset/` from finished sites, split **by site**, plus degraded copies of sharp tiles; second labels on one vehicle are left out (`label-report.json`), `manifest.json` records the build |
| 6. Baseline | `python evaluate.py --weights yolo11s-obb.pt --dota` | Pretrained model, unchanged |
| 7. Train | `caffeinate -i python train.py` | `runs/dealer-obb/weights/best.pt` |
| 8. Evaluate | `python evaluate.py` | mAP50 and per-site count MAE, bias, within-10 %, also per native resolution and false detections on negatives |
| 8a. Compare | `caffeinate -i python compare_models.py` | Our models against public ones (DOTA YOLO11/YOLO26 in three sizes, YOLOE zero-shot) on the validation sites |
| 8b. App benchmark | `python app_benchmark.py export/dealer_vehicles.onnx` (see below) | WAPE, bias and MAE per threshold through the app's own inference, and the threshold the release rule picks |
| 9. Install | `python export.py --install --default-conf <threshold from 8b>` | ONNX and manifest in the app's `userData/models`; the replaced model is kept in `backup-<time>/` |

From the second round on, steps 3–4 become `autolabel.py` + `review.py`
(you confirm instead of draw); see
[Confirm instead of draw](#confirm-instead-of-draw-round-2-onwards).

The app picks up `dealer_vehicles.onnx` with its manifest `dealer_vehicles.json`
after a restart. A model installed this way takes precedence over the one
the app ships with.

`--default-conf` stores the base confidence the app uses for this model while
its detection-confidence parameter is still the default. Omit it for a model
you have not measured; the app then keeps its global default.

**One number decides.** Thresholds, seeds and experiments are judged by the
app's own pipeline on whole validation sites, never by mAP or by single tiles:

```bash
python app_benchmark.py export/dealer_vehicles.onnx --json data/studio/evals/app-<run>-val.json
```

It runs `npm run benchmark:detection` in `desktop-app/`, with the model once
per window for all thresholds, and prints WAPE, bias and MAE with the
threshold the rule picks: the lowest |bias| among the thresholds whose WAPE is
within 5 % of the best. `evaluate.py --sweep` counts single tiles with
Ultralytics' post-processing instead. That is a diagnostic (recall,
precision); its counts must not be compared with these. Every result file
names its pipeline, its weights and its dataset.

The benchmark joins the labels of a vehicle that a tile seam cuts in two.
`python seam_selftest.py` checks that rule against made-up lots with a known
count (at most 0.3 % off), `--data` also against the labelled train and
validation sites. See
[docs/detection-benchmark.md](../docs/detection-benchmark.md#model-default-threshold-2026-11).

**`sites.csv`** has the columns `id,lat,lon,state[,radius_m]`. `state` is the
two-letter state code that picks the orthophoto service. `select_sites.py`
builds the file from an OSM dealer export (columns `ID`, `Dealership Name`,
`Federal State`, `Latitude`, `Longitude`, `OSM ID`):

- It drops non-dealers and sites closer than 400 m to another chosen site.
  Overlapping tiles would leak between the training and validation split.
- Hamburg is skipped: its open time series also carries Maxar imagery under
  a closed licence and gives no date per tile.
- Check the state of sites near state borders. A site placed in the wrong
  state gets empty tiles, which `fetch_tiles.py` reports.

Use 60–100 dealerships from several federal states. Hold out at least 15
sites; `make_dataset.py --val-share 0.2` does this per site.

### More sites and a test split

`select_sites.py --extend` keeps `data/sites.csv` (tiles and labels keep
their names) and appends new sites at least 400 m from every existing one;
`--test-share` holds a share of the new ones out as **test sites** in
`data/test_sites.txt`:

```bash
python select_sites.py ../datasets/data/car_dealerships_germany_500.csv --extend --count 120 --test-share 0.5
python fetch_tiles.py data/sites.csv      # loads only the missing tiles
```

Once finished, test sites go to `data/dataset/images/test`, never to train
or val, and no pseudo-labels come from them. Training picks its checkpoint
on val and thresholds are chosen on val, so test is the only score no
decision has looked at. It is sealed: `release_candidate.py` scores a finished
candidate on it, once, and nothing else needs it. The same weights are refused
a second time, also under another version or file name. A comparison meant for
publication can open it with a reason, which goes into the test ledger:

```bash
python compare_models.py --open-test "public comparison for the model card"
python test_ledger.py                     # every look so far
```

`evaluate.py` reports a 95 % interval for every count metric (bootstrap over
sites) and precision and recall at probIoU 0.5: a site count can be right
when misses and false detections cancel out; these two cannot. With 20 sites
the MAE interval is about ±40 %; at 60 test sites it is about 40 % narrower.

Label test sites with the same care as val, and check every box on the tile
check: the suggestions come from our own model, and confirming them without
looking would bias the test set towards it.

### The sealed test set for the next model

The test sites above are known by now: their ids are in the public report.
They stay a regression set. A new claim is tested on 60 new sites that no
model and no AI sees before the one final score. Method, sample size and
analysis are fixed in `docs/vehicle-model-sealed-test.md`:

```bash
python sealed.py draw ../datasets/data/car_dealerships_germany_500.csv --avoid avoid.csv
python sealed.py fetch && python sealed.py check
python sealed.py release-tasks            # the owner clicks them in the studio
python sealed.py status
```

The draw happens once and lands in `data/sealed/` (private, local). The
tiles are called `T001__0_0.jpg`; every script that trains, pre-labels,
previews or packs stops when it meets one, also under another name. AI
agents never open `data/sealed/raw`.

### Checking the validation labels

Thresholds are chosen on the validation sites, so a vehicle missing there
makes a correct detection look like an error. Showing model boxes cannot
reveal what the model missed as well. The studio's **Aufgaben** page
therefore looks three times, always at the nine tiles of a site as one picture:

1. **Kontrolle** – on every site you click each vehicle in one randomly drawn
   section (64 × 64 m), with nothing drawn in and no hint that labels exist.
2. **Suche** – the labelled vehicles are covered, and you click each one left,
   in six wide views per site.
3. **Fragen** – one crop at a time, without scores: model boxes without a
   label (own models from 0.15, a second model from 0.25), labels no model
   supports, two labels on one vehicle, slivers at the picture edge, disputed
   places (`extra.json`), and what the control and the labels disagree on.
   "Nicht erkennbar" is a third answer, never a silent "no". Similar questions
   come in a row; nothing is filled in or skipped.

Only questions that can change a count are asked: labels are read as
`make_dataset.py` reads them (its duplicates are already gone, and
`geometry.seam_groups` joins the halves of a vehicle at a tile seam), and a
model box that is only a sliver at the picture edge does not count anyway.

If the search finds less than 70 % of the unlabelled vehicles that the control
found, it is not good enough, and every site is clicked completely without
help. That decision and its figures are kept in `plan.json` the moment it is
reached, and nothing done later changes them. The clicks of the search still
count; a vehicle clicked in both passes is added once. Clicks of the control that you later judge not to be vehicles do not
count. One section on each of the 28 sites costs about half the clicks of six
whole sites and decides nearly as reliably (simulated). You have seen each
control section once before the search, so the search may look slightly better
than it is.

```bash
python site_proposals.py --weights runs/<a>/weights/best.pt --second yolo26x-obb.pt --second-dota
                                    # model boxes on whole sites; use models never trained on them
python site_check.py draw           # once: draws the control sections and the order
python site_check.py status         # progress and the control's result
python site_check.py apply          # shows what the answers change; --write changes the labels
python site_check.py finish         # after the last answer: everything below, in one go
```

`finish` applies the answers, rebuilds the dataset and measures the shipped
model (or `--models a.onnx b.onnx`) with the app's own code. Its report
(`data/site-check/result/finish.json`, `--json` for a copy) holds the numbers
before and after, and with every "cannot tell" counted as no vehicle and as a
vehicle. It exits with 3 and changes nothing while answers are missing, and it
can run again. It changes no threshold. It runs the model, so nothing else
heavy should run beside it.

Points and answers are kept in `data/site-check/<site>.json` in site pixels
(tile row r, column c starts at 640 c, 640 r), each with who, when and how. No
label changes before `apply --write` or `finish`, which take a label snapshot
first and keep the control's result. New labels carry `origin: site-check` and
where their box comes from (a model, or estimated from the vehicles around).
"Nicht erkennbar" becomes an entry in `ignore`: neither a vehicle nor empty
ground; a label there stays and is marked `difficult`. Two vehicles that touch
exactly at a tile seam can still count as one; `apply` names such sites. Old
test sites are refused everywhere here.

**Sealed sets on the same page.** `data/site-tasks/<name>/plan.json` (format:
`site_tasks.py`; for the new test sites `sealed.py release-tasks` writes it)
adds sites that are clicked with nothing drawn in, and a second look at some
sections. With `minSites`, that many sites from the top of the list are enough
for the second look, which ends the first one. After the one model run, `review.json` brings back the disputed
places as plain questions, without a hint who found them. There is no field for a proposal or score, only tile images are
served, and a set with other files beside its tiles is refused.

**Training questions** that would hardly change the count carry `skip` (the
reason) in the proposal; the page says how many and asks them on request.
`order` sorts the questions. Both are set by whoever writes the proposals;
nothing is skipped on validation and test sites.

**What counts as a vehicle** (the page shows these rules and asks for your
approval before the first click):

- Cars, vans, lorries, buses and motorhomes, anywhere in the picture. No
  motorcycles. One vehicle, one click, in the section that holds its middle.
- Cut by the edge of the picture: from about a third visible (1.5 m of a car).
- Hidden or in shadow: if a visible part shows a vehicle. If you only suppose
  it, for example from a gap in the row: "cannot tell".
- Moving vehicles count, blurred ones too; one that appears twice counts once.
- Caravans and closed trailers count (from above they look like vans), flat
  open trailers do not. A lorry with its trailer is one vehicle; cars on a
  transporter count one by one.
- Not: containers, pallets, boats, construction machines, forklifts, roof
  windows, air conditioners.

**Pre-labels:** The DOTA model with `--imgsz 448 --conf 0.15` (the default)
has high precision on dealership lots. It finds only about half of the
vehicles, mostly missing dark cars in shadow, vans and vehicles at tile
edges. Labelling therefore mostly means **adding** missed vehicles, not
deleting wrong ones.

## Hard negatives (rooftop solar)

Rows of solar panels on hall roofs look like parked cars from above. The app
removes detections on mapped roofs afterwards, but a model that has seen such
roofs in training makes fewer of these mistakes, including on roofs that OSM
has not mapped. `select_negatives.py` picks large rooftop PV arrays from OSM
(at least 25 m, at least 400 m from every dealership in `data/sites.csv`).
`fetch_tiles.py` then loads one tile per array.

Their site ids contain `neg`, for example `NW-negw123`. Pre-label them with
your own model, so the suggestions are exactly the mistakes it makes. In
`label.py`, delete the boxes on the roof, keep real vehicles in the yard, and
tick the tile. `label.py` never holds negatives back as a weak state.
`make_dataset.py` splits them by site like dealerships. `evaluate.py` keeps
them out of the count metrics and reports false detections per negative tile
instead.

## Degraded copies of sharp tiles

The app scales DOP20 and Esri zoom-19 imagery up to 0.10 m/px, which looks
softer than true 0.10 m imagery. Most state services are 0.2 m anyway, but the
NRW, Bremen and DLR 3K tiles are sharp. `make_dataset.py --degrade 0.5`
(default) therefore gives half of those train tiles a softer copy
(`<tile>__lr.jpg`, same labels): shrunk to 0.18–0.25 m/px and scaled back up
the way the app does it, then saved with stronger JPEG compression. The model
then sees the same lot both sharp and soft. Validation tiles stay unchanged,
so `evaluate.py` remains comparable. Use `--degrade 0` to switch it off.

## Correcting the suggestions

```bash
python label.py            # opens X-AnyLabeling with the suggestions already loaded
python label.py --status   # progress only
```

`label.py` converts the suggestions into the tool's own format, using the
tool's converter. It then opens the tool on the tiles of **unfinished sites
only**. There is no import, export or text file to maintain. Your
corrections are saved automatically next to each tile (`data/raw/*.json`)
and are never overwritten. `make_dataset.py` reads these JSON files directly
and keeps vehicles cut off at the tile edge (their boxes are clipped to the tile).

The tool starts with an empty canvas. Press `D` once to show the first
open tile.

**Per tile:**

1. Fix the boxes:
   - add missing vehicles
   - delete wrong boxes
   - straighten boxes that are off
2. Mark the tile as done with `⌘⌥K` (`Ctrl+Alt+K` on Windows/Linux; menu: *Mark as Checked*). The
   title bar then shows `[Checked]` and the circle in the file list turns
   green. The blue box in the file list only means "has a label file".
3. Press `D` for the next tile.

A site counts as done when all 9 of its tiles are ticked. Close the window
whenever you want; the next `python label.py` starts with the remaining
sites.

On macOS the tool's `Ctrl` shortcuts use **⌘ (Cmd)**, not the ctrl key.

| Key (macOS) | Action |
|---|---|
| `D` / `A` | Next / previous tile |
| `O` | New rotated box: drag a box, then rotate it |
| `Z` `X` / `C` `V` | Rotate the selected box (large/small, either direction) |
| `⌘D` | Duplicate the selected box. Turn the first car of a row once, then duplicate it and move it with the arrow keys |
| `Del` | Delete a wrong box |
| `⌘Z` | Undo |
| `⌘⌥K` | Mark the tile as done (again to undo) |
| `⌘M` | Show / hide the box fill |

Rules:

- Draw one rotated box per vehicle, tight around the body.
- The class does not matter: the app counts every box as one vehicle and
  `make_dataset.py` trains one `vehicle` class (`--classes car-large` for
  the old two-class split). New boxes reuse the last class.
- Label vehicles that are partly hidden or cut off at the tile edge.
- Leave out vehicles you cannot see, for example in garages, under roofs or
  carports, or completely under trees.
- A tile with no vehicles is valid. Just tick it.

Effort: with suggestions, expect about 1–2 minutes for a tile with a car lot
and a few seconds for an empty field or roof tile. You can train with 40–50
finished sites and add more later.

## Two rounds (bootstrapping)

The DOTA suggestions are good on most state orthophotos. On some they are
weak: in a test on 80 sites, Bavaria, Schleswig-Holstein, Saxony and
Thuringia gave few or no suggestions, for example on spring imagery with
hard shadows and on dense rows of vans. `label.py` holds back any state
whose sites get a median of fewer than 80 suggestions; `--all` shows them
anyway. Instead of drawing those by hand:

1. **Round 1:** Correct the sites that `label.py` shows.
2. **Train** once: run `make_dataset.py`, then `train.py`.
3. **Re-label the rest** with your own model:
   `python prelabel.py --model runs/dealer-obb/weights/best.pt --classes own --overwrite`.
   - Finished sites, and tiles you have edited, are never overwritten.
4. Run `python label.py` again. The new suggestions are loaded, and the
   formerly weak states now show up because they get enough suggestions.
   Correct them, then train again.

From round 2 on, the confirm-only pipeline below replaces steps 3 and 4.

## Confirm instead of draw (round 2 onwards)

Once you have a model of your own, you no longer correct boxes in
X-AnyLabeling. The model labels, you answer yes/no.

| Step | Command | Result |
|---|---|---|
| A. Pre-label | `python autolabel.py` | Each tile predicted 8× (4 rotations × mirrored), boxes merged and sorted into `sure` / `check` / `candidate` in `data/autolabel/` |
| B. Claude (optional) | `python claude_review.py sheets --buckets candidate`, ask Claude Code to answer the sheets, then `python claude_review.py apply` | Claude's answers as hints |
| C. Review | `python review.py` | Browser page on 127.0.0.1: J/L/N per question, then one look at the whole tile; Enter writes `data/raw/<tile>.json` (ticked) |
| D. Dataset | `python make_dataset.py [--pseudo]` | As before; validation sites stay where they were |

**Buckets** (`autolabel.Buckets`): `sure` = mean score over the 8 passes
≥ 0.55 in at least 7 passes, accepted without a question but shown on the
tile check; `check` = mean score ≥ 0.25; `candidate` = ≥ 0.12. Weaker hits
are dropped.

**Measured on the 11 validation sites** (2026-11-13, `python autolabel.py
--eval && python measure_autolabel.py --grid`; the model never trained on
them):

- 92 % of your labelled vehicles land in `sure`, 3.5 % in `check`, 1 % in
  `candidate`, 3.5 % are not found at all and need a click.
- `sure` boxes matched your labels 94 % of the time. Of the 90 that did not,
  Claude judged 65 to be real vehicles missing from the labels (many cut by
  the tile edge) and 7 to be wrong; true precision is likely about 98 %.
- Work per tile: about 4 yes/no answers plus 0.6 clicks for missed vehicles.
  On these sites round 1 (correcting DOTA suggestions) was cheap too, about
  1.6 edits per tile, because they are in states where DOTA works and the
  labels started from DOTA. The pipeline pays off where DOTA failed: on the
  24 unfinished BY/SH/SN/TH sites it gives 2580 `sure` boxes against 1394
  DOTA suggestions (BY-osm296363718: 150 against 11).

**review.py keys.** Questions: `J` car, `L` large vehicle (van, truck, bus),
`N` not a vehicle, `Backspace` back, `Tab` skip to the tile. Tile check:
click on a vehicle without a box to add one (oriented like its neighbours),
click on a wrong box to drop it, `R` / `[` / `]` turn the last added box,
arrows move it, `L` toggles its size, `U` undo, `Enter` tile done. Tiles
you have already started in X-AnyLabeling are left out; finish them there.

### Claude as second reviewer

`claude_review.py sheets` renders open questions as numbered crops, 20 per
sheet, in `data/claude/sheets/`. In Claude Code, ask for example "Prüf die
Sheets in training/data/claude/sheets/open-candidates_*.png" and let Claude
write one answer file per sheet (`data/claude/answers/<sheet>.txt`, lines
`<n> car|large|no|unsure`). `apply` stores the answers; review.py shows
them under the zoom.

Measured on 200 random questions of the validation sites
(`sheets --eval --sample 200`, `score --eval`): Claude's "no" on a weak
candidate matched your labels 59 of 61 times; its "no" on a `check` box 16
of 21; its "vehicle" 17 of 46 (partly vehicles missing from the labels).
None of these is proven to be right 95 % of the time (59 of 61 is at least
88.8 %), so `apply --auto` decides nothing and every question stays yours. The
crops leave the machine when Claude reads them (open state orthophotos of OSM
sites).

### Audit finished sites

`python autolabel.py --audit` then `python review.py --audit` asks about
finished sites: model boxes (score ≥ 0.55) that no label covers ("does this
vehicle miss a label?") and labels no model box supports at all ("is this
label right?"). Confirmed vehicles are appended to the tile JSON, rejected
labels removed. On the 56 finished sites it found 538 likely missing
vehicles and 236 doubtful labels, about 1.5 questions per tile. Audit the
validation sites first: their labels are what every score is measured
against.

### Checking the training labels

`train_check.py` compares the labels of the training sites with models that never
trained on them, and leaves you only the places worth a look. Validation and
test sites are refused.

| Step | Command | Result |
|---|---|---|
| A. Unseen models | `python train_proposals.py --weights <best.pt> --trained-on <list of sites>` | Boxes for every training site this model did not train on. Two models, each trained on a part of the sites, cover all of them |
| B. Compare | `python train_check.py collect` | Boxes without a label, labels without support, vehicles on a tile seam with a label on one side only |
| C. Claude (optional) | `python train_check.py sheets`, let Claude Code answer the sheets by `RULES.md` next to them | `vehicle+`, `vehicle`, `unsure`, `no`, `no+` per numbered crop. The images hold no site id |
| D. Questions | `python train_check.py sort`, then `sort --write` | Your questions in the studio, the ones with the most effect on the count first; doubtful places with little effect are put aside |
| E. Apply | `python train_check.py finish` | Your answers become labels, on both sides of a seam; a label snapshot is taken before |

Nothing here changes a label without your answer. Claude's answers only sort the
questions: on 448 places of 63 training sites where a person had answered, its
sure "vehicle" matched 133 of 139 times (at least 90.9 %) and its sure "no" 73 of
82 (at least 80.4 %). A rule may decide alone from 95 % on at the lower end of
the interval, measured on other sites than it was chosen on (`train_check.py
measure`). Some of the differences are slips in the stored answers, so these
places are asked again.

Places nobody can decide, and halves on a seam without a label, are painted
over in the training images (`make_dataset.py`, `data/train-check/ignore.json`), as
the open questions of pseudo-labelled tiles are: the model learns neither
"vehicle" nor "background" there. The counts of the sites do not change.

### Pseudo-labels (no human per tile)

`python make_dataset.py --pseudo` also puts autolabel tiles of unfinished
sites into **train**: `sure` boxes plus answered questions. Open questions
are painted over with the tile's mean colour, so the model learns neither
"vehicle" nor "background" there. Guard rails:

- Validation is 100 % human labels; pseudo tiles never go there.
- The validation split is stable: `make_dataset.py` keeps the previous val
  and train sites and adds new finished sites to val until there are at
  least 15. `--resplit` draws a fresh split (scores then stop being
  comparable). `--grow-val --val-share 0.25` keeps the previous val sites
  and moves train sites over, one federal state and imagery resolution at a
  time, until a quarter of the sites are in val. Train from the start
  weights afterwards (`train.py --model yolo11s-obb.pt`): models trained
  before have seen the moved sites, so compare them on the old val sites
  only.
- Keep a pseudo-label model only if it beats the current one on the
  validation sites: train it with `python train.py --name dealer-obb-pseudo`
  and compare `python evaluate.py --sweep` for both weights before
  `export.py --install`.

### Corrections from the app

Vehicle points you add or remove on the map in the app are labels too.
`python harvest_app.py sites` reads them from the app database (read-only)
for analyses on a state DOP, writes `data/app_sites.csv` with a hash instead
of a name as the site id, and `harvest_app.py apply` turns them into decisions
in `data/autolabel/` after `fetch_tiles.py` and `autolabel.py --sites $(python
harvest_app.py ids)`. An added point confirms the model box under it or
adds a box; a removed point rejects the box under it. Confirm in review.py
as usual. These sites stay on this computer, see [Licences](#licences).

### Where the model fails

`python analyze_errors.py --sheets` lists misses and false detections on
the validation sites by tag (edge, dark, large, small, dense) and writes
crop sheets to `data/errors/`. At the app's base confidence 0.45
(2026-11-13): 93 % of labelled vehicles found; large vehicles are missed
24 % of the time, small or cut ones 21 %, vehicles at the tile edge 13 %,
dense rows only 5 %. Yellow buses and vans are a visible gap. The crop
sheets also show labels on empty asphalt or shadows; fix those with the
audit. The burned-in attribution text of some state services
("© GeoBasis-DE/…") is sometimes detected as a vehicle; answer N.

## Release pipeline (2026-12)

The protocol behind these tools is in `docs/detection-benchmark.md`
("Evaluation protocol (2026-12)"). In order:

**Label history.** `python snapshot.py take "message"` commits the label
files (raw labels, autolabel queues, gold, split lists, `sites.csv`, tile
hashes, `tile_meta.csv`, rounds and the test ledger) to a private git
repository in `data/.label-history`. `make_dataset.py`, `autolabel.py
--audit` and `train.py` take a snapshot themselves; the id goes into the
model passport. `snapshot.py log` and `snapshot.py show <id>` read it back.

**Splits.** `data/val_sites.txt` is the canonical validation list (the copy
inside `data/dataset/` is only a convenience). `make_dataset.py` builds into
`data/dataset.building/` and swaps it in at the end, so an aborted build
leaves the old dataset intact. `--seam-crops` adds training crops centred on
the tile seams. `select_sites.py` refuses to overwrite `sites.csv` without
`--extend` or `--replace`; Sachsen-Anhalt (ST) is available.

**Imagery metadata and licences.** `fetch_tiles.py` appends one row per
tile to `data/tile_meta.csv` (service, layer, native resolution, licence,
fetch date); `fetch_tiles.py --backfill-meta` fills it for tiles fetched
earlier. `licences.py` lists the licence and attribution of every state
service and data source; entries marked unverified block a release until
someone has checked them against the provider's page.

**Blind gold labels.** `python gold.py draw` picks a stratified sample of
finished test sites, `gold.py prepare --annotator a` builds a copy folder
with empty label files and no model proposals (`autolabel.py` refuses to
run there). Label it with X-AnyLabeling, ideally twice by different people,
then `gold.py adjudicate a b` and `gold.py compare a [b]`, which writes
`data/gold/report.json` for the release gate. Without a second person,
`gold.py adjudicate a assisted` reconciles the blind pass with the assisted
test labels instead; that is weaker (see `docs/detection-benchmark.md`,
"Independent labels") and the report and model card say so. Vehicles cut
by the tile edge are labelled when a recognisable part of them lies in the
tile, in every pass. When the check fails, `gold.py adopt` replaces the
assisted labels of the gold sites with the adjudicated ones, and
`gold.py batch <name> --count 20` followed by `prepare --batch`,
`adjudicate --batch` and `adopt --batch` relabels the remaining test sites;
`data/test_labels.json` records each replaced site, and the gold gate
passes once it covers every test site. `autolabel.py --audit --missing-only`
is a cheaper check for missing vehicles that finds about a quarter of them
and does not count as relabelling.

**Second proposer.** `autolabel.py --second <weights>` runs a second,
independently trained model (for example `yolo26x-obb.pt` from Ultralytics)
over the same tiles. Boxes only the second model sees become questions; a
`sure` box needs its support. On test sites this strict rule always applies.
Every box keeps who proposed it and who decided it, and `review.py` writes
that into the X-AnyLabeling attributes.

**Vision-language models as reviewers.** `reviewers.toml` lists local
(Ollama, LM Studio) and hosted reviewers; keys come only from environment
variables, hosted ones need `--allow-remote`. `python vlm_review.py ask
<reviewer> --eval` asks on validation tiles, `score <reviewer>` compares the
answers with your labels, and only a "no" answer of a question kind with at
least 30 scored answers and a 95 % lower bound ≥ 95 % may decide anything
(`apply <reviewer> --auto`), never on validation or test sites. The app and
the pipeline work without any of them.

**Experiment log.** Before a release training, write down what it should
show. With fewer than 30 validation sites a point of WAPE can be chance, and a
rule picked after seeing the numbers will find an improvement in noise:

```bash
python experiment.py open --question "Do seam crops lower the count error?" \
  --change "make_dataset.py --seam-crops" --baseline <run> --seeds 0 1 2 \
  --expected "-0.5 points WAPE" --stop-if "mean of the seeds not better than the baseline"
python experiment.py close E-001 --decision rejected --lesson "one sentence"
python experiment.py list                 # also: verify, render (table without site ids)
```

`close` reads the measurements, compares every run with the baseline site by
site and records the decision; it refuses numbers measured on different
labels. The log (`data/studio/experiments.jsonl`) is append-only and part of the
label history. `train.py --recipe release` refuses to start without an open
entry; `--smoke` (3 epochs on a tenth of the tiles) needs none and is never
released. Labelling rounds from the studio need none either.

**Training a release model.** `python train_candidates.py --tag a --seeds 0 1 2`
trains the release recipe per seed (120 epochs with a cosine schedule from the
public start weights, never from a round that descends from research-only
data), measures every seed with the app's pipeline on the validation sites and
picks the one with the lowest WAPE. Every run gets a passport
(`runs/<run>/passport.json`: start weights and their lineage, data sources,
label snapshot, hash of the dataset manifest, code commit, arguments, chosen
optimizer, packages, experiment). It is written before the first epoch and
completed at the end; an aborted run keeps it, marked as failed, and cannot
become a candidate. `passport.py backfill <run> --start <weights> --data
state-dop` writes one for older runs.

**From the last answer to a measured model.** `python next_round.py --background`
applies your answers about validation and training sites, builds the dataset,
opens the experiment entry, trains three seeds with `release-full`, measures
them and the shipped model with the app's pipeline on the validation sites and
writes `data/studio/next-round/<tag>/bericht.md`. It goes on when the terminal or
the app it was started from is closed; `--status` shows what is done, `--stop`
ends it. Start it again after a crash, a restart or a flat battery: finished
steps are skipped and a training goes on from its last epoch. Without the charger
a training pauses; below 15 GB of free disk it stops. If answers are missing it
says so and changes nothing. It never opens the test sites, installs or publishes
a model. Do not update the Python packages while a round is open: its trainings
are compared with each other. `--rehearse` runs the whole chain with made-up
answers and tiny trainings, only on
a copy (`TRAINING_DATA_DIR`).

**Recipes under test.** `train.py` and `train_candidates.py` take `--recipe
<name>`; `package_job.py pack` too. A name stands for all settings, so a result
belongs to one recipe and not to a list of options. `release` is the default
and stays it until another recipe has passed its rule in the experiment log.

| Recipe | Against `release` |
|---|---|
| `steady` | 60 epochs that always run to the end. `release` usually stops early and so skips its last ten epochs, which show whole tiles (no mosaic) |
| `release-full` | `release` without the early stop: always 120 epochs, about 3.5 hours a seed on a MacBook Air M4 |
| `steady-photo` | `steady`, and part of the training tiles get shadow, contrast, blur or coarse pixels (`augment.py`) |
| `steady-960` | `steady` at 960 px; the app then needs about 2.25 times the computing |
| `steady-m` | `steady` from YOLO11m; about three times the computing. Its start weights are not downloaded by themselves |

None of the five has been trained yet (26 December 2026).

**Scoring everything again.** After the labels changed:

```bash
python make_dataset.py
python rescore.py            # add --ignore to leave out places marked "cannot tell"
```

This scores every stored model that never saw a validation site, and every way
of counting tried so far, then decides each closed experiment again and names
the ones that now come out differently. No training: the boxes a model finds are
kept in `data/studio/predictions/`, and only a model without them needs
computing (under a minute). `python rescore.py <run> --views r0,r90 --method
fuse` measures a way of counting. A comparison gives WAPE and, more sensitive,
missed and spurious boxes per vehicle, each with an interval over the sites.
With one seed a side the interval leaves out how much training itself scatters
(about 0.4 points of WAPE).

**Dataset manifest.** `make_dataset.py` writes `data/dataset/manifest.json`:
options, label snapshot, code commit, and per split the number of sites, tiles
and boxes with one hash over all files. `label-report.json` next to it lists the
labels left out because another label covers the same vehicle (IoU above 0.5)
and the pairs that overlap less clearly, which stay and are worth a look. The
label files themselves are not changed. If the image of a known tile is no
longer the one its labels were drawn on, the build stops and names it; look at
the tile, then pass `--accept-changed-tiles`.

**Rented GPU.** `package_job.py pack --tag a --seeds 0 1 2` bundles code, the
train and validation split, the start weights and the experiment entry (never
the test split, and it stops when the dataset holds sites from the app).
`package_job.py import` brings the runs back. The rented machine counts as
untrusted: lineage, dataset and code in the passport come from the job file on
this machine; seeds, start weights, dataset and the hash of `best.pt` must
match, checkpoints are checked before anything is copied, nothing is
overwritten and `last.pt` stays behind. Scores from there are kept apart in
`data/studio/evals/remote/` and choose nothing: `train_candidates.py --tag a
--seeds 0 1 2 --skip-trained` measures and picks here. Both machines install the
same lock.

**Release candidate.** `python release_candidate.py <run> --repo-id
<owner>/<repo>` exports the ONNX, chooses the base confidence on
validation, scores test once through the app pipeline, compares with the
shipped model on the same sites, checks the gates and writes
`export/candidates/<version>/hub/` with the ONNX, manifest, `best.pt`,
passport, evaluation JSONs, licence, NOTICE, CITATION.cff, a generated
model card and SHA256SUMS. It exits non-zero when a gate fails.
Ultralytics writes absolute paths, with the account name, into `best.pt`,
`args.yaml` and the ONNX metadata; `scrub.py` takes them out of the hub
folder after scoring. It stops if the weights or the ONNX graph changed,
and the card names the hash that was scored. Publish the files in `hub/`,
not those in `app/`. A hub folder written before this step:
`python scrub.py export/candidates/<version>/hub`; `hub_publish.py verify`
refuses any file that still holds a local path.
The one documented exception is `gold-labels`: with a measured label error
it does not block the release, but it stays marked as failed in the report
and the card (`docs/detection-benchmark.md`).
`--partial-test` is a dry run while test sites are open.

**Release on the sealed test set.** The next model is scored on the new
sites, not on the old ones. From 45 clicked sites on
(`python sealed.py status`), and only for a finished run chosen on the
validation sites:

```bash
python release_candidate.py <run> --sealed --version YYYY-MM-DD --repo-id <owner>/<repo>
```

The first call exports the run, chooses the confidence on validation, marks
the set as used and counts it with this model and the shipped one. It shows
no result, but puts the disputed places into the studio and ends with exit
code 3. Once they are answered, the same command computes the result, checks
the gates and writes `export/candidates/<version>/`:

- `hub/`: the files to publish, with a data card (`DATA.md`). Site names are
  neutral (`T001`, `V001`); `--site-keys osm` would publish the ids and use the
  test set up for good.
- `pin/`: `model-release.json`, the notices and a changelog text for the app,
  prepared and not switched. The commit id of the Hub copy is added after the
  upload.
- `site-keys.json`: which name is which site. Never publish it.

There is no second try: the set refuses another model, other clicks and
another confidence. The sentence about the total follows from the interval.

**Publishing.** Releases and their tags cannot be changed afterwards, so
check the tag first. `hub_publish.py verify` and `bundle` check and pack the
hub folder; the GitHub release gets the ONNX, the manifest and
`hub-bundle.tar.gz` in one go (`release_candidate.py` prints the commands).
The workflow "Publish model to Hugging Face"
(`.github/workflows/model-publish.yml`, run by hand on `main`) downloads the
bundle, verifies it, runs the ONNX once and uploads it with a one-hour
token from Hugging Face Trusted Publishing; the Hub repo gets the same tag.
The app keeps downloading from the GitHub release.

One-time setup for the Hub: create the model repo on huggingface.co, add
this repository, branch `main`, `model-publish.yml` and, where the form asks
for one, the environment `model-publish` under its Settings → Trusted
Publishers, and set the repository variable `HF_MODEL_REPO` to
`<owner>/<repo>`. The workflow runs in the GitHub environment
`model-publish`, which accepts only `main` and waits for the maintainer's
approval. The Trusted Publishing token
may not create Hub tags, so the run then reports the commit id, which names
the version. Only a newer version than the one on the Hub is uploaded. A
local upload (`hub_publish.py upload --repo-id … --tag
…`) takes a fine-grained write token from `HF_TOKEN` instead; it needs
`pip install --require-hashes -r requirements-publish.txt`. That file pins
every package with its hashes; the ranges live in `requirements-publish.in`,
which also gives the command to recompile it.

**Watching the Hub copy.** The Hub has no branch protection, so
`.github/workflows/model-watch.yml` compares the repo once a day with the
newest model release (`hub_watch.py`: file list and hashes, extra branches,
findings of the Hub's scanners) and fails on a difference. It also fails
while a new release is not mirrored yet; run the publishing workflow then.
If nothing was released, treat a failure as a possible break-in to the
Hugging Face account: check its tokens, Trusted Publishers and commits. Edit
the card only through a new release, not on the Hub.

The same workflow compares the browser demo (below) with
`space-files.json`, the hashes of the files that were uploaded.

**Browser demo.** `desktop-app/src/space` is a page that counts vehicles in
one image in the visitor's browser, made to be published by hand as a static
Hugging Face Space. Its [README](../desktop-app/src/space/README.md) has the
steps. With every upload, write the list the daily check compares with and
commit it: `python hub_watch.py list space-dist > space-files.json`.

## Training on the MacBook Air M4 (16 GB)

- Ultralytics trains on the Apple GPU with `device="mps"`. `batch 8` at 640 px
  fits comfortably in memory.
- Measured on an M4 Air: about 0.1 s per tile and epoch, 112 s per epoch for
  the 1,076 training tiles of December 2026. That is about 30 minutes for a
  labelling round of 15 epochs and up to 4 hours for the 120 epochs of the
  release recipe, before throttling.
- The Air has no fan and throttles on long runs. Keep it on the charger,
  start the run with `caffeinate -i`, and don't do other heavy work at the
  same time.
- If a run is interrupted, continue it with `python train.py --resume`.
- For a quick check, run `python train.py --smoke --name smoke`.
- Ops that MPS doesn't support fall back to the CPU
  (`PYTORCH_ENABLE_MPS_FALLBACK=1`, set by the scripts). If MPS still fails,
  use `--model yolo11n-obb.pt` or `--device cpu` as a smoke test.
- Training from scratch on the full DOTA dataset is not realistic on this
  machine. Fine-tuning from pretrained weights is.

**Texts of a scored model.** `release_candidate.py <run> --version <version>
--render-only` rewrites card, notice, citation and checksums without scoring
again; `--rename` gives a new version, because a published one never changes.
`--card-notes cards/<version>.json` adds facts no score file holds: why the model is published, label
proposers, the example picture (`hub/example.jpg`, never a test site, no
names or signs), the same picture without boxes for the usage example
(`hub/sample.jpg`, with the count the example prints) and the scores of the
unchanged start weights. The card explains the model; how to read the score
files is in the generated `hub/eval/README.md`. `hub_publish.py verify` accepts exactly the files of a
release, refuses site ids (from the next version on), coordinates, picture metadata and sentences that claim more than the
interval supports, and also local paths, e-mail
addresses and unexpected imports in `best.pt`.

## Licences

- **Ultralytics** code and weights are AGPL-3.0. This applies to the
  existing model too, and it is why the app itself is licensed under
  AGPL-3.0.
- **VisDrone** (the earlier default model, no longer loaded), **DOTA**
  (pretrained weights) and **DLR 3K Munich** are released for research.
  Check their terms before commercial use or before bundling a model
  trained on them with a release.
- **State orthophotos** in `fetch_tiles.py` are open data (dl-de/by-2-0,
  dl-de/zero-2-0, CC BY 4.0). Keep the attribution.
- **Esri World Imagery** tiles are deliberately not used for training data.
- `licences.py` holds the licence, attribution and verification state of
  each source; the model passport and `release_candidate.py` read it. A
  model whose lineage contains a research-only source (DLR 3K) or unknown
  ancestry is never published.
- **Sites from the app** (`harvest_app.py`) are somebody's customers. They
  train local models only: they are not packed for a rented GPU, not sent to a
  hosted reviewer and not put on sheets for Claude, and a model that saw them,
  or descends from one that did, is not published.

## How the app uses the model

The manifest (schema: `desktop-app/src/shared/model-manifest.ts`)
tells the app the following:

- the task (`obb` or `detect`) and the output layout
- the training resolution `gsdM` (0.10 m/px at `--imgsz 640`; a model trained at
  960 saw the same tiles at 0.067 m/px, and `export.py` writes that)
- the class mapping and per-class threshold offsets

The app resamples every capture to `gsdM` and slices it into full 640 px
windows. It then removes duplicates with oriented-box NMS. Methodology and
benchmark numbers are in `docs/detection-benchmark.md`.
