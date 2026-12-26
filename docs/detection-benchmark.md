# Detection benchmark

The vehicle detector is evaluated separately from the risk model. This keeps
model quality measurable when changing the ONNX weights, imagery provider,
tile size, or confidence threshold.

Use `evaluateDetectionBenchmark` from
`desktop-app/src/main/services/imagery/detection-benchmark.ts` with a small labelled
set of real dealership aerial images. Each sample should contain the manually
verified total and, where possible, class counts for car, van, truck, and bus.

Track at least:

- mean absolute error (MAE) of the total vehicle count
- signed count bias (over-/under-counting)
- share of samples within 10% of the labelled count
- class-level MAE

The benchmark output should be stored alongside the model version and imagery
provider. Public datasets such as VisDrone or CARPK are useful for initial
model comparisons, but they are not a substitute for dealership-specific
validation.

**Acceptance target for a new model:** per-site count MAE ≤ 10 % of the
labelled count and |bias| ≤ 5 % on held-out sites. Record the run below.

## Methodology (detection pipeline, 2026-10)

The pipeline works in these steps:

1. Capture the site as a tile mosaic.
2. Resample the mosaic to the model's training ground resolution (`gsdM` in
   the model manifest, 0.10 m/px for current models).
3. Slice it into full-size windows (model input size, 30 % overlap, but at
   least the longest plausible vehicle of 16 m and at most half a window).
   Every vehicle is therefore fully inside at least one window. Edge windows
   are pulled inside the mosaic. Mosaics smaller than one window are padded,
   never upscaled.
4. Run the model and decode its output: axis-aligned boxes (`detect`) or
   oriented boxes (`obb`).
5. Keep a detection only if both of these hold:
   - Its score is at least the user's base confidence plus a per-class offset
     from the manifest.
   - Its real-world size is plausible: at least 1.2 m wide, at most 16 m
     long, aspect ratio at most 5.
6. Remove duplicates with class-agnostic hard NMS. A box is suppressed when
   either of these holds:
   - IoU ≥ 0.5 (oriented boxes) or ≥ 0.6 (axis-aligned boxes).
   - Intersection-over-smaller ≥ 0.7 or ≥ 0.8 respectively. This catches
     vehicles cut off at window seams.
7. Drop detections on building roofs (`detection/roof-mask.ts`): a box centre
   at least 2 m inside a building footprint is removed. A wall shared by two
   adjoining footprints is no edge: there the roof has to go on for 2 m in
   every direction. The footprints are
   the union of OSM buildings and the official ones (nationwide building
   tiles and the state's building service, official-buildings.md). Solar
   panel rows and roof fixtures otherwise read as vehicles. Multi-storey and
   rooftop car parks are exempt. Without footprints (services unreachable,
   building unmapped) nothing is removed. The number removed is recorded in
   the detection's `limitations`.
8. Keep the detections whose box centre lies inside the site boundary.

The map shows the selected site's vehicles over the image they were counted
on (state orthophoto or archived Esri version), not over the newest basemap.
Dots drawn over another capture land on roofs and empty stalls.

The model, version, training resolution and any resampling factor are
recorded in the detection evidence (`source`, `dataVersion`, `method`).
Manifest limitations are added to `limitations`.

**Models.** A model is chosen from `userData/models` or the app resources, in
this order:

1. `dealer_vehicles.onnx` with its manifest `dealer_vehicles.json`, produced
   by `training/` (DOTA-pretrained YOLO-OBB fine-tuned on dealership
   orthophotos). Release installers bundle the shipped version (see
   [Shipped model](#shipped-model-december-2026)); `training/export.py --install`
   puts a locally trained one into `userData/models`, which wins.
2. A manually placed `yolov26s_aerial_vehicles.onnx` (VisDrone, built-in
   manifest) is no longer loaded: it has no checksum (see below). The app
   no longer downloads it either.

**Checksums.** A model is loaded only when its manifest carries a `sha256`
and the ONNX file matches it, checked before every load (once per file
version). A manifest without a checksum, or a file that does not match it,
is refused with a logged error, and the next candidate (or the area
estimate, labelled as such) is used. The pinned release model
(`model-release.json`) counts as verified. Any other model that matches its
own manifest, typically one installed by the training studio
(`training/export.py --install` always writes the hash), is loaded but
every count it makes carries the limitation "Custom vehicle model, not the
app's release model; not verified" (UI: "Eigenes Modell, nicht geprüft").

**Inference processes.** Each model runs in utilityProcesses. If a process
ends or fails to load the model (for example `onnxruntime-node` not rebuilt
for the current Electron), the count fails with an error that names the
model, and the site shows an analysis error instead of waiting. A window
gets 120 s and a model load 120 s (`INFERENCE_TIMEOUT_MS`,
`WORKER_START_TIMEOUT_MS`): far above the normal sub-second window time,
so only a hung process hits it. On a timeout the process is killed and the
next count starts a fresh one.

**Fixes in this revision** (they change counts for the existing model too):

- **Ground resolution.** It is now computed from the mosaic's own extent.
  Previously it came from the requested bbox divided by the larger mosaic
  width. That underestimated the resolution by up to about 2×, so the 1.2 m
  minimum width rejected ordinary cars, most of all on zoom 19 and on small
  boundaries.
- **Confidence setting.** It now raises and lowers the per-class thresholds.
  Before, it could only lower them.
- **NMS.** Soft-NMS was replaced by hard NMS. Soft-NMS let seam duplicates
  survive with damped scores.
- **Edge crops.** Small edge crops are no longer upscaled up to 10×.
  Upscaling produced phantom detections.
- **Window overlap (2026-10).** Lowered from 50 % to 30 % (with the 16 m
  minimum above). A 1920 px mosaic needs 16 instead of 25 windows, about a
  third less inference time. Seam duplicates are still caught by the
  intersection-over-smaller rule in step 6.

**Data sources.**

- Esri World Imagery (zoom 19/20) or state orthophotos (DOP, 0.1–0.2 m/px)
  for inference.
- State open-data DOPs and DLR 3K Munich for training (see
  `training/README.md` for licences).

**Limitations.**

- Counts show vehicles visible on the imagery capture date, not today's
  stock.
- Vehicles under roofs, carports or dense trees are not visible.
- Resolution varies by source. Upsampled zoom-19 or DOP20 imagery carries
  less detail than true 0.1 m imagery.
- The result is a screening estimate for underwriting triage, not an
  inventory count or an insurance decision. Use map review (add or remove
  points) to correct individual sites.

## Model default threshold (2026-11)

A model can carry the base confidence its counts were calibrated at
(`defaultConfidence` in its manifest, written by
`training/export.py --default-conf`). The app uses it while the
detection-confidence parameter is still the global default (0.22); a value
the user set always wins. The threshold used is recorded in the detection
evidence (`method`, "base confidence … (model default)").

**Why.** The global default was tuned for the VisDrone model. The
fine-tuned dealership model scores differently: at 0.22 it over-counted by
12.5 % on held-out sites.

**Measurement.** The app's own window inference (`inferWindow`: decoding,
per-class offsets, size filter, hard NMS) with `dealer_vehicles` 2026-10-10
(YOLO11s-OBB) on the 99 validation tiles of the training split, 11 held-out
dealership sites at 0.10 m/px, compared with the corrected labels per site.

| Base confidence | Count MAE | Bias       | Within 10 % |
| --------------- | --------- | ---------- | ----------- |
| 0.15            | 26.3      | +17.8 %    | 18 %        |
| 0.22            | 18.5      | +12.5 %    | 36 %        |
| 0.30            | 12.0      | +8.1 %     | 64 %        |
| 0.40            | 8.1       | +3.4 %     | 73 %        |
| **0.45**        | **8.5**   | **+0.9 %** | **73 %**    |
| 0.50            | 8.4       | −0.5 %     | 73 %        |
| 0.55            | 9.2       | −2.2 %     | 82 %        |
| 0.60            | 10.4      | −4.5 %     | 64 %        |

0.45 is chosen for the smallest bias in the flat optimum between 0.40 and
0.50.

**Limitations.**

- 11 sites, and the threshold was chosen on the same sites it is reported
  on; the true error on new sites is likely somewhat higher.
- Tiles are scored whole, without the boundary clip and the roof mask. Both
  remove further detections in the app, so the in-app optimum may be a
  little lower.
- The value belongs to this model version. A retrained model needs its own
  sweep before `--default-conf` is set; without it the global default
  applies.

## Comparison with public models and a test split (2026-11-19)

**Question.** How does our dealer model compare with public aerial vehicle
detectors under the same conditions, and how sure are the numbers?

**Method.** `training/compare_models.py` runs every model through
`training/evaluate.py` on the same tiles. It reports count MAE, bias and
the share of sites within 10 %, each with a 95 % bootstrap interval over
sites. It also reports precision and recall at probIoU 0.5, because a site
count can come out right when misses and false detections cancel. Public
models get every input size they could reasonably use (448/640/1024 for
DOTA) and thresholds down to 0.02. We count only their vehicle classes:
DOTA "small/large vehicle", VisDrone "car/van/truck/bus", and the YOLOE
prompt "car, van, truck". Each model's input size and threshold are picked
by MAE on val and scored on the test split.

**Test split.** On 2026-11-19, 120 new sites were added from the 500-dealer
list (`datasets/data/`, OSM, ODbL). Each new site is at least
400 m from every existing site. 60 of them (half per state, seed 7) are
test sites in `training/data/test_sites.txt`: they never go into train or
val, and no threshold or checkpoint is chosen on them. The other 60 are
for training. No model has seen any of the 120.

**Results on the 20 val sites so far** (3,093 vehicles; tuned and scored on
the same sites, which flatters every model, and the public ones more
because they had more settings to choose from):

| Model               | Source                           | Size | Conf | MAE (95 %)        | Bias    | Within 10 % | Precision | Recall |
| ------------------- | -------------------------------- | ---- | ---- | ----------------- | ------- | ----------- | --------- | ------ |
| round-02 (shipped)  | ours, DLR 3K lineage             | 640  | 0.30 | 4.9 (3.2–6.7)     | −0.7 %  | 100 %       | 94.7 %    | 94.1 % |
| scratch-01          | ours, own labels only            | 640  | 0.30 | 5.8 (3.5–8.2)     | −0.8 %  | 85 %        | 93.8 %    | 93.0 % |
| round-01            | ours                             | 640  | 0.35 | 6.5 (4.2–9.1)     | −3.0 %  | 80 %        | 94.8 %    | 92.0 % |
| dealer-obb          | ours                             | 640  | 0.45 | 8.6 (5.2–12.7)    | −3.0 %  | 70 %        | 93.4 %    | 90.6 % |
| YOLO26x-OBB         | Ultralytics, DOTA v1             | 448  | 0.02 | 16.9 (8.7–29.0)   | −4.5 %  | 60 %        | 88.7 %    | 84.7 % |
| YOLO26m-OBB         | Ultralytics, DOTA v1             | 448  | 0.02 | 21.9 (11.8–33.8)  | −5.9 %  | 55 %        | 88.3 %    | 83.2 % |
| YOLO26s-OBB         | Ultralytics, DOTA v1             | 448  | 0.05 | 23.4 (8.7–43.0)   | −13.6 % | 65 %        | 91.8 %    | 79.4 % |
| YOLO11x-OBB         | Ultralytics, DOTA v1             | 640  | 0.02 | 24.2 (13.2–37.9)  | −3.6 %  | 60 %        | 87.4 %    | 84.2 % |
| YOLO11m-OBB         | Ultralytics, DOTA v1             | 448  | 0.10 | 26.1 (9.9–48.6)   | −14.3 % | 65 %        | 93.2 %    | 80.0 % |
| YOLO11s-OBB         | Ultralytics, DOTA v1             | 448  | 0.05 | 32.6 (14.6–55.1)  | −12.1 % | 45 %        | 90.5 %    | 79.6 % |
| YOLO26s VisDrone    | app default before dealer models | 640  | 0.20 | 36.5 (23.8–50.5)  | −15.8 % | 30 %        | 80.3 %    | 67.6 % |
| YOLOE-11L zero-shot | Ultralytics, text prompt         | 1024 | 0.02 | 90.1 (67.0–116.3) | −42.9 % | 0 %         | 51.0 %    | 29.1 % |

Even tuned on the very sites it is scored on, the best public model has
about three times our MAE and roughly 10 points less recall. With 20 sites
the intervals are wide (round-02 3.2–6.7, scratch-01 3.5–8.2), so these
data cannot rank round-02 above scratch-01. round-02 also trained on 9 of
the 20 sites.

**Limitations.**

- The labels began as suggestions, first from DOTA YOLO11s-OBB and later
  from our own models, and were corrected by one person. Where a box is
  ambiguous, the labels may lean towards those models.
- Only German state orthophotos at 0.10–0.20 m, and only dealership lots.
- On Hugging Face we found few public nadir vehicle detectors that can be
  loaded without running a third-party pickle. Those checkpoints are not
  part of this comparison yet.

**Next.** Once the 60 test sites are labelled, run `compare_models.py`
again: it then tunes on val and reports on test.

## Shipped model (December 2026)

**What ships.** The app recommends Dealer Vehicles OBB `2026-12-22.2`
(YOLO11s-OBB, one class `vehicle`, base confidence 0.55 from its manifest).
`desktop-app/src/shared/model-release.json` pins the SHA-256 of the ONNX
file and its manifest, and names two copies of them: the Hugging Face repo
`JanisKre/dealer-vehicles-obb` at a fixed commit, and the GitHub release
`model-dealer-vehicles-2026-12-22.2` (not marked latest). How it was trained
and measured is in [Evaluation protocol](#evaluation-protocol-2026-12) below and in the
model card.

- The release build (`npm run fetch:model`) bundles the files from the
  GitHub release, as before.
- The installation wizard (Settings → Vehicle detection) installs the
  recommended model. A build that came with it only removes the copy in
  `userData/models`; any other build downloads both files, from the Hugging
  Face commit first and from the GitHub release if that fails or serves
  other bytes. Every file must match its pinned hash, whatever the source.
- "Load own model…" takes over an ONNX file with its manifest
  (`<name>.json` next to it, as `training/export.py` writes them). The main
  process asks for the file, requires a valid manifest whose `sha256`
  matches the file, and copies both into `userData/models`. Counts made
  with it carry "Custom vehicle model, not the app's release model; not
  verified".
- The settings name the active model and its version. A model whose hash is
  listed under `previous` in `model-release.json` is shown as an earlier
  version with the recommended one on offer, not as an own model. Its
  counts still carry the "not verified" line, because the app no longer
  vouches for it.

**What changes for counts.** On the 60 test sites the new model counts
7,899 vehicles where round 02 counted 8,092 (−2.4 %; labelled: 8,006).
39 sites get fewer vehicles, 16 more, 5 the same; the median change per
site is 3.3 %, 90 % of the sites change by at most 10.4 %, the largest
change is 18.5 %. Saved counts stay until a site is reanalysed; the hail
EAL follows the count. Counts remain a screening estimate.

**Why this model.** Its lineage has no research-only DLR 3K imagery; round
02 descends from weights trained on it. It is not shown to count better:
see the paired comparison under Evaluation protocol.

## Models to choose from (December 2026)

The installation wizard lists the recommended model first and public models
as alternatives (`desktop-app/src/shared/model-catalog.ts`). An alternative
is pinned by commit and SHA-256; its manifest is part of the app.

**Method.** App mosaic pipeline (`npm run benchmark:detection`), the same 60
test sites and labels (8,006 vehicles) for both models. The harness now
resamples the 0.10 m/px tiles to the manifest's `gsdM`, as the detector does.
YOLO26s-OBB runs at 0.143 m/px, the pixel size of its best input size in the
[earlier comparison](#comparison-with-public-models-and-a-test-split-2026-11-19)
(448 px per tile). Its base confidence was chosen on the 28 validation sites
from 0.05 to 0.40, then it was scored once on test (recorded in the ledger).

| Model                                               | Conf | MAE  | WAPE   | Bias    | Within 10 % |
| --------------------------------------------------- | ---- | ---- | ------ | ------- | ----------- |
| Dealer Vehicles OBB 2026-12-22.2 (recommended)      | 0.55 | 5.2  | 3.9 %  | −1.3 %  | 87 %        |
| YOLO26s-OBB, DOTA v1 (`Younicorn/yolo26s-obb-ONNX`) | 0.05 | 21.0 | 15.7 % | −12.1 % | 52 %        |

**Limitations.** 0.05 is the lowest threshold a manifest allows; a lower one
might miss fewer vehicles. Most test labels are model-assisted and may lean
towards our models (see Evaluation protocol). The ONNX file is a third
party's export of the Ultralytics weights; Ultralytics publishes none that
we found. Counts, and with them the hail EAL, are lower with YOLO26s; every
count made with it says so.

### Before and after fine-tuning (2026-12-22)

**Question.** What did the training on dealership orthophotos change?
Dealer Vehicles OBB was fine-tuned from Ultralytics' public YOLO11s-OBB
(DOTA v1), so the unchanged start weights are the baseline.

**Method.** Same app mosaic pipeline, 60 test sites and labels (8,006
vehicles) as above. The official `yolo11s-obb.pt` was exported to ONNX
(opset 17, 640 px input). Its resolution and base confidence were chosen on
the 28 validation sites (4,146 vehicles) by the rule of the
[evaluation protocol](#evaluation-protocol-2026-12), from 0.143 and
0.10 m/px and 0.05 to 0.40: 0.143 m/px at 0.10 (WAPE 20.5 %, bias −11.7 %).
Then it was scored once on test (recorded in the ledger).

| Model                                    | Conf | MAE  | WAPE   | Bias   | Within 10 % |
| ---------------------------------------- | ---- | ---- | ------ | ------ | ----------- |
| YOLO11s-OBB, DOTA v1 (before)            | 0.10 | 18.7 | 14.0 % | −8.6 % | 52 %        |
| Dealer Vehicles OBB 2026-12-22.2 (after) | 0.55 | 5.2  | 3.9 %  | −1.3 % | 87 %        |

On the 20 best-labelled test sites (2,880 vehicles) the WAPE is 12.0 %
before and 4.9 % after, the bias −9.3 % and −3.7 %.

**Limitations.** Most test labels are model-assisted and may lean towards
our models; on the 20 best-labelled sites the gap is smaller. The result
holds for German state orthophotos of dealership lots only. YOLO11s-OBB is
not offered in the installation wizard. The counts per site were not kept, so
the model card shows these figures without an interval. On 2026-12-23 the
validation result was reproduced from a new export (28 sites: WAPE 20.5 %,
bias −11.7 %); the test sites were not scored again.

## Previous shipped model (2026-11-19, round 02)

**What shipped.** From v0.6.0 to v0.7.0, release installers contained `dealer_vehicles`
2026-11-19-round-02 (YOLO11s-OBB, one class `vehicle`, base confidence
0.30) from the GitHub release `model-dealer-vehicles-2026-11-19-round-02`
(not marked latest). `model-release.json` pinned its tag and both hashes.
That release and the v0.7.0 installers were withdrawn on 2026-12-23: the
model descends from one trained on DLR 3K Munich images, which DLR provides
for research, and its manifest did not say so. The tags remain.

**How it was trained.** All 80 sample sites (14 federal states, state
orthophotos at 0.10 or 0.20 m/px) were labelled completely, then audited in
the studio: the model's extra detections on finished sites were shown as
questions (456 vehicles added, 82 suggestions and 29 labels rejected, 202
labels confirmed). Round 01 fine-tuned the two-class 2026-10-10 weights on
the one-class dataset for 20 epochs; round 02 fine-tuned round 01 on the
audited labels for another 20 epochs. No DLR 3K tiles, no pseudo-labels.

**Validation set.** `make_dataset.py --val-share 0.25 --grow-val` grew the
held-out set from 11 to 20 sites (180 tiles, 3,093 labelled vehicles; every
federal state, 3 sites at 0.10 m/px). The 9 added sites were train sites
before, so the 2026-10-10 model and both rounds have seen them. Only
`scratch-01`, trained from the DOTA start weights on the other 60 sites,
never saw any of the 20.

**Measurement.** App pipeline (`npm run benchmark:detection`), 20 sites,
labels after the audit. Cells are count MAE / bias / share of sites within
10 %:

| Base confidence | dealer_vehicles 2026-10-10 | round 01             | **round 02**             | scratch-01           |
| --------------- | -------------------------- | -------------------- | ------------------------ | -------------------- |
| 0.30            | 8.1 / +1.6 % / 70 %        | 7.0 / −2.2 % / 85 %  | **5.7 / −2.0 % / 100 %** | 6.5 / −2.2 % / 85 %  |
| 0.35            | 8.1 / −1.0 % / 85 %        | 7.2 / −3.9 % / 75 %  | 7.1 / −3.4 % / 80 %      | 7.4 / −3.4 % / 75 %  |
| 0.40            | 8.9 / −3.6 % / 80 %        | 9.4 / −6.0 % / 70 %  | 8.6 / −4.8 % / 75 %      | 8.2 / −4.3 % / 70 %  |
| 0.45            | 11.2 / −5.8 % / 70 %       | 11.5 / −7.4 % / 55 % | 9.6 / −5.9 % / 70 %      | 9.0 / −5.3 % / 70 %  |
| 0.50            | 13.1 / −7.5 % / 65 %       | 13.3 / −8.6 % / 50 % | 11.2 / −7.0 % / 60 %     | 10.2 / −6.2 % / 70 % |

On the 11 original validation sites, which no model trained on
(`evaluate.py` per site, best of 0.25–0.50), all four models lie within
about one vehicle of each other (MAE 3.8–5.0); round 02 is the only one with
all 11 sites within 10 %. The public DOTA start weights (`yolo11s-obb.pt`,
`yolo26s-obb.pt`) miss 17–27 % of the vehicles on the same sites (MAE 25.7
and 40.6 at their best threshold).

**Why this model.** Round 02 has the lowest error and every site within
10 % at 0.30, where the shipped model at its threshold 0.45 is 11.2 vehicles
off on the audited labels. 0.30 is the lowest threshold of the app sweep;
the Ultralytics sweep is flat between 0.25 and 0.30, so the optimum is not
cut off by much.

**Limitations.**

- 9 of the 20 validation sites were in round 02's training data; on unseen
  sites the error is likely closer to scratch-01's 6.5. The threshold was
  chosen on the same sites it is reported on.
- 15 of the 20 validation sites were audited with suggestions of the
  2026-10-10 model, so the labels lean slightly towards that model family.
- Tiles are scored whole, without boundary clip and roof mask; German state
  orthophotos only.
- A new shipped model changes vehicle counts and therefore the hail EAL of
  every location. Counts remain a screening estimate.

## Shipped model (2026-11)

**What shipped in v0.5.0.** Release installers contained `dealer_vehicles` 2026-10-10
(YOLO11s-OBB fine-tuned on state DOP tiles of dealership sites and DLR 3K
Munich, base confidence 0.45). It comes from the GitHub release
`model-dealer-vehicles-2026-10-10`, which holds only the ONNX model and its
manifest and is not marked as the latest release (the app updater reads the
latest one). `desktop-app/src/shared/model-release.json` pins the tag and the
SHA-256 of both files:

- The release build runs `npm run fetch:model` before `electron-builder`. It
  downloads both files into `resources/models/`, checks both hashes and fails
  the build on a missing asset or a mismatch.
- The installation wizard downloads the same two files when a build has no
  model (development builds). It checks both pinned hashes and that the
  manifest names the same ONNX hash, then installs them into
  `userData/models`. Before this change the wizard pointed at a
  `latest/download/yolov26s_aerial_vehicles.onnx` asset that no release had,
  so a fresh install ran without a model and fell back to the area heuristic.

**Why this model.** Two newer runs were measured against it on 2026-11-14
with the app's own window inference (`npm run benchmark:detection`, the
11 held-out sites, 99 tiles, 1,638 labelled vehicles):

| Base confidence | dealer_vehicles 2026-10-10 | Pseudo-label run (YOLO11s) | YOLO26s run             |
| --------------- | -------------------------- | -------------------------- | ----------------------- |
| 0.30            | 11.0 / +7.4 % / 64 %       | 12.5 / +7.3 % / 55 %       | **7.8 / −1.2 % / 73 %** |
| 0.35            | 9.1 / +5.3 % / 64 %        | 11.2 / +5.4 % / 73 %       | 8.5 / −4.0 % / 82 %     |
| 0.40            | **7.5 / +2.7 % / 73 %**    | 8.9 / +3.5 % / 82 %        | 10.9 / −6.1 % / 73 %    |
| 0.45            | 8.0 / +0.2 % / 73 %        | 8.9 / +2.0 % / 73 %        | 13.6 / −8.6 % / 64 %    |
| 0.50            | 8.1 / −1.2 % / 82 %        | **8.6 / +0.7 % / 82 %**    | 17.6 / −11.8 % / 45 %   |
| 0.55            | 8.9 / −2.8 % / 82 %        | 9.3 / −1.2 % / 82 %        | 22.3 / −15.0 % / 36 %   |

Cells are count MAE / bias / share of sites within 10 %. The pseudo-label run
(`make_dataset.py --pseudo`, 24 unreviewed sites added from model labels) and
the YOLO26s run reach the same accuracy at their best threshold. Neither beats
the installed model by more than the noise of 11 sites, so the measured and
documented model ships unchanged. Its manifest threshold 0.45 stays: it has
the smallest bias in the flat optimum (0.40–0.50).

**Licences.** The model weights derive from Ultralytics (AGPL-3.0) and were
pretrained on DOTA and fine-tuned with DLR 3K Munich tiles, both released for
research (`training/README.md`, "Licences"). The app itself is AGPL-3.0 as
well. Check the training data's terms before any commercial use of the model.

**Publishing a new model.** Train and evaluate it (`training/studio.py`
does every step), measure it with `npm run benchmark:detection`, export it
with `--default-conf`, then upload `dealer_vehicles.onnx` and
`dealer_vehicles.json` to a new `model-dealer-vehicles-<version>` release
with `--latest=false`, and update the tag and both hashes in
`model-release.json` (the studio's "Release-Modell" buttons write the file and
print the commands). Add the run to the table below. A new shipped model
changes vehicle counts and therefore the hail EAL of every location.

**Limitations.** Same as above: 11 validation sites, tiles scored whole
without boundary clip and roof mask, and German state orthophotos only.

## One vehicle class (2026-11)

**Change.** From 2026-11-14, `training/make_dataset.py` trains a single
class `vehicle` instead of `car` and `large_vehicle`, and the training
studio no longer asks for a class. Labels keep their class in the tile
files, so `--classes car-large` rebuilds the old dataset.

**Why.** The app is class-blind where it matters: the hail EAL uses the
sum of all classes (`hailVehicleBasis` in `src/shared/risk-math.ts`), and
the size filter and NMS ignore the class. A second class therefore only
cost labelling time (a class decision per box) and added class confusion;
large vehicles are rare (156 of 1,638 validation vehicles) and were missed
24 % of the time at base confidence 0.45.

**Effect on models.** The shipped model `dealer_vehicles` 2026-10-10 keeps
its two classes; its manifest maps both to app vehicle classes and the
counts are summed as before. A one-class model gets the manifest
`classes {0: vehicle}`, `vehicleClasses {0: car}` and no class offset (the
two-class model raised the threshold for large vehicles by 0.05). Its first
fine-tuning round starts from the two-class weights with a new
classification head. Whether one class counts better is decided by the
app-pipeline benchmark of that round, not assumed; until then nothing
changes for users.

## App pipeline on mosaics (2026-11-21)

Until now the sweep scored each 640 px validation tile on its own. The app
does something else: it stitches the tiles of a site into one mosaic, cuts
it into overlapping windows (`planCrops`, `windowStride`) and merges the
windows with the mosaic NMS, so a vehicle on a seam is counted once. In the
tile scoring that vehicle was a clipped label in two tiles and could be a
detection in both. `npm run benchmark:detection` now scores both pipelines
on the same sites:

- **tiles**: as before, every tile alone.
- **mosaic**: the n × n tiles of a site stitched together and run through
  the detector's own window plan and NMS. Its ground truth counts a vehicle
  cut by a seam once (`countMosaicLabels`: two clipped boxes in
  neighbouring tiles that both reach the shared edge and overlap along it).

Each MAE carries a 90 % percentile bootstrap interval over sites with a
fixed seed (`bootstrapMaeInterval`), so a rerun gives the same interval.

**Measurement.** round 02 (shipped), 20 validation sites, 0.10 m/px state
orthophotos, 3 × 3 tiles per site.

| Base confidence    | tiles: MAE (90 %) | tiles: bias | mosaic: MAE (90 %) | mosaic: bias | mosaic: within 10 % |
| ------------------ | ----------------- | ----------- | ------------------ | ------------ | ------------------- |
| **0.30** (shipped) | 5.7 (4.2–7.3)     | −2.0 %      | 7.7 (5.5–9.9)      | +3.4 %       | 90 %                |
| 0.35               | 7.0 (5.2–9.1)     | −3.4 %      | 7.7 (5.8–9.7)      | +2.5 %       | 85 %                |
| 0.40               | 8.6 (6.5–10.8)    | −4.8 %      | 7.2 (5.5–9.0)      | +1.3 %       | 90 %                |
| 0.45               | 9.6 (7.3–12.0)    | −5.9 %      | 7.2 (5.7–8.8)      | +0.2 %       | 90 %                |
| 0.50               | 11.2 (8.9–13.4)   | −7.0 %      | 7.0 (5.5–8.7)      | −0.3 %       | 90 %                |
| 0.55               | 12.9 (10.7–15.3)  | −8.1 %      | 7.2 (5.5–8.9)      | −1.5 %       | 80 %                |
| 0.60               | 14.8 (12.4–17.2)  | −9.3 %      | 7.4 (5.5–9.4)      | −2.4 %       | 70 %                |

Ground truth: 3,093 labelled boxes on the tiles, 2,813 vehicles on the
mosaics (280 vehicles, 9 %, were cut by a seam and labelled twice).

**What it shows.**

- On the app's pipeline the shipped 0.30 over-counts by about 3 %, and the
  error barely depends on the threshold between 0.30 and 0.60: every
  interval overlaps every other. The tile scoring suggested a clear optimum
  at 0.30 because seam-cut vehicles counted twice in both labels and
  detections.
- The bias is closest to zero at 0.45–0.50. With these 20 sites that is
  not a demonstrated gain (MAE 7.0–7.2 against 7.7, intervals overlapping),
  so the shipped threshold stays; a change needs the test split
  (`training/data/test_sites.txt`), not these validation sites.

These mosaic numbers use the seam rule of November 2026, see
[Seam rule](#seam-rule-2026-12-26).

**Limitations.** round 02 trained on 9 of these 20 sites, so its errors
here are optimistic. Boundary clip and roof mask are not applied (no
boundary on training tiles). Only state orthophotos are measured; there is
still no number for Esri or Wayback imagery.

## Evaluation protocol (2026-12)

From December 2026 a model that is released (GitHub release, Hugging Face)
is scored by one fixed protocol. It exists because the earlier numbers had
three weaknesses: the test labels came from the same model-assisted process
they were meant to check, the headline number came from the tile pipeline
the app does not use, and the test split could be looked at as often as one
liked. The tools are in `training/`; `training/README.md` ("Release
pipeline") has the commands.

**Target.** The count error per site through the app's own mosaic pipeline
(`npm run benchmark:detection` with `DETECTION_SWEEP_SPLIT=test`). Reported
as WAPE (sum of absolute count errors divided by the sum of true counts)
with the target WAPE ≤ 10 % and |bias| ≤ 5 %, plus MAE, the share of sites
within 10 % and the 80th/90th/95th percentile of the relative error, so a
large and a small lot are judged alike.

**Intervals.** BCa bootstrap over sites (2,000 resamples, fixed seed,
`training/stats.py`), because vehicles on one site are not independent.
Precision-type rates get a Clopper–Pearson interval.

**Comparisons.** Two models are compared on the same sites: the mean
difference of their absolute errors with a paired bootstrap interval and a
sign-flip permutation test. Several candidates at once are corrected with
Holm. The report also gives the smallest difference the sites can show
reliably (`detectableDifference`, from the spread of the paired
differences); smaller gains are not claimed.

**Threshold.** The base confidence is chosen on the validation sites (the
lowest |bias| among thresholds whose WAPE is within 5 % of the best one)
and written into the manifest before the test split is opened.

**Test once.** `training/test_ledger.py` records every look at the test
split (`data/studio/test-ledger.json`). `release_candidate.py` scores a
model on test exactly once and refuses a second time, whatever file or
version the same weights (`best.pt`) are exported to; a new candidate
needs new weights. Every look is followed by a snapshot of the label
history. `compare_models.py` stays on the validation sites unless it is
given a reason to open the test split. Evaluation on test is refused while test sites are
unfinished unless the run is marked a partial dry run, which is never
publishable.

**Independent labels.** The assisted labels (model proposals confirmed by a
person) are checked against blind gold labels drawn without proposals on a
stratified sample of test sites (`training/gold.py`). Two passes by
different people are adjudicated; the assisted labels pass when the miss
rate and the absolute count bias against gold are both below 1 % (point
estimates; their bootstrap intervals are reported alongside).
Until that check exists the `gold-labels` gate fails and no model is
published.

_Reconciling with the assisted labels (2026-12)._ The first gold check
(20 test sites, 180 tiles, one blind pass) failed: against the blind pass
the assisted labels had a miss rate of 9.3 % and a count bias of +4.4 %.
A look at all 339 boxes only one pass had showed errors on both sides: the
assisted labels lacked dark vehicles in shadow and under trees (the
anchoring the check exists for), while the blind pass lacked clearly
visible vehicles in dense rows and most vehicles cut by the tile edge.
Neither pass alone is a reference. With no second person available,
`gold.py adjudicate a assisted` merges the blind pass with the assisted
labels: boxes both drew are accepted, every other box is decided on the
image. This is weaker than two blind passes: the assisted boxes are seen
while deciding, and vehicles both passes missed are neither found nor
estimated (no capture–recapture). The thresholds stay as they are; the
report records the adjudication (`adjudication.json`) and the model card
states it. The edge rule for every pass: a vehicle cut by the tile edge is
labelled when a recognisable part of it lies in the tile.

_Result and relabelling (2026-12)._ Against the reconciled labels (3116
vehicles on the 20 sites) the assisted labels had a miss rate of 7.9 %
and a count bias of −2.25 % (95 % −3.8 % to −1.1 %), so the check failed
again. At any overlap, about 100 vehicles (3.2 %, mostly dark vehicles in
shadow or under trees) were missing from the assisted labels and 30 of
their boxes were not vehicles; the rest of the miss rate is box geometry,
mostly at tile edges. The protocol therefore relabels every test site:
`gold.py adopt` replaces the assisted labels of the gold sample with the
reconciled ones, and the remaining test sites go through the same blind
pass and reconciliation in batches (`gold.py batch`). Each replaced site
is recorded with its method in `data/test_labels.json`, after a label
snapshot. The `gold-labels` gate passes when the gold check passes or when
every test site is recorded there; the measurement of the assisted labels
stays in the report and the model card, together with the remaining
limitation that vehicles every pass missed are still missing. The model
under test never trained on test sites, so replacing their labels needs no
new training.

_Targeted check of the remaining 40 test sites (2026-12-22)._ The owner
chose a cheaper step for these sites instead of the blind pass: the public
DOTA model YOLO26x, which never saw our labels, proposes vehicles that no
label covers (`autolabel.py --audit --missing-only 0.02`, eight passes at
448 px), and a person decides each one. Measured on the 20 gold sites, this
finds 28 of the 100 vehicles missing from the assisted labels, with 121
questions; adding a 640 px run and single passes raises that to 33 with 440
questions. The step therefore removes about a quarter of the gaps and does
not bring the assisted labels under the 1 % limits. It does not count as
relabelling: these sites are not recorded in `data/test_labels.json`, and
the `gold-labels` gate is unchanged.

_Analysis fixed before scoring (2026-12-22)._ The candidate has not been
scored on test yet (empty test ledger). The label limits of 1 % stay, and
the assisted labels fail them (7.9 % missed, count bias −2.25 %). The owner
stopped the targeted check after 24 of 144 tiles (6 sites, 30 vehicles
added) and accepts the label error as a documented exception. Fixed now:

- Headline result: the 20 gold sites, a stratified random sample with
  reconciled labels. The other 40 sites are reported separately, with the
  measured error of assisted labels; all 60 are reported as well.
- WAPE ≤ 10 % and |bias| ≤ 5 % must hold on all 60 sites, as before, and
  now also on the 20 gold sites. The baseline comparison stays on all 60.
- `gold-labels` stays a failed gate in the report and the card. It is the
  only gate that can have an exception, only with a measured error, and
  `hub_publish.py verify` refuses a card that does not state it.

Limits: one person labelled everything, the reconciliation was not
independent, and 20 sites give wide intervals. The 24 checked tiles make
those sites slightly better than the measured error suggests.

_Result of `cand-2026-12-s0` (public version `2026-12-22`; later card revisions such as `.1` share its weights; scored once, 2026-12-22, confidence 0.55
chosen on validation)._ Headline, 20 gold sites (2880 vehicles): WAPE 4.9 %
(95 % 3.1 to 7.4), count bias −3.7 % (−6.5 to −1.4), MAE 7.1 vehicles. Other
40 sites: WAPE 3.3 %, bias 0.0 %. All 60: WAPE 3.9 % (3.0 to 4.9), bias
−1.3 %, MAE 5.2. Against round-02, paired: −0.42 vehicles per site (−1.65 to
+0.82), so not worse by more than 1 vehicle, but no shown improvement. On
the 20 gold sites alone round-02 counted better (WAPE 3.9 %, bias −0.3 %;
paired +1.50 vehicles per site, −0.35 to +3.35), on the other 40 the new
model did (−1.38, −2.98 to +0.10); neither difference is certain. The reason
to publish it is its lineage without the research-only DLR 3K imagery
(its start weights are still DOTA-pretrained). All
gates pass except the documented `gold-labels` exception. The model
undercounts. That the assisted sites show no bias fits labels that miss the
same vehicles as the models, so their lower error should not be quoted
alone. Small lots are weakest (WAPE 8.1 %, bias −4.9 %).

**Release gates.** `release_candidate.py` writes `report.json` with these
gates, all of which must pass (documented exception: gold labels, see
above): open-data lineage (no research-only or
unknown source in the model passport), complete test split, WAPE and bias
(on all test sites and on the gold sites), not
worse than the shipped model (paired upper bound ≤ 1 vehicle per site),
gold labels, no app-harvested sites in training, and verified imagery
licences for every state in the training data.

**Limitations.** 60 test sites in the states with open 0.10–0.20 m
orthophotos; nothing here measures Esri or Wayback imagery, other countries
or other seasons. Capture dates are recorded per tile
(`data/tile_meta.csv`) but not yet stratified. The gold sample covers a part
of the test sites only. A passing model is a screening estimate of vehicle
counts, not an inventory.

## Seam rule (2026-12-26)

**Why.** Labels are drawn tile by tile, the app counts on the stitched site.
The benchmark therefore has to join the parts of a vehicle that a tile seam
cuts, or it would count it twice. The rule of November 2026 joined two boxes
when both came near the seam and overlapped along it. In a slanted parking row
the boxes of neighbouring cars overlap along the seam as well, so different
cars were joined and the true count came out too low.

**Rule now** (`geometry.seam_groups` in `training/`, `groupMosaicLabels` in the
app's benchmark):

1. Every box is cut to its tile.
2. For each seam, the rule measures the stretch of the seam line the box
   covers. A box that ends up to 4 px (0.4 m) before the seam still reaches it,
   because people do not draw to the pixel.
3. Two boxes on either side are one vehicle when their stretches share at least
   half of the shorter one.
4. A box joins at most one box across each seam, the best fit first.

Both implementations are tested on the same cases
(`training/tests/fixtures/seam-cases.json`, made up).

**Two label corrections come with it**, applied when the dataset is built; the
label files stay as they are:

- Older label files moved each corner outside the tile onto its edge on its
  own, which bent slanted boxes. Such boxes are restored, and cut at the edge
  properly (three to eight corners).
- A second label on the same vehicle (IoU above 0.5 in the same tile) is left
  out. Cars parked side by side or bumper to bumper stay far below that, at
  every angle. Pairs between 0.3 and 0.5 are kept and listed for a look.

**Check with known truth** (`training/seam_selftest.py`). Whole boxes are cut
by a tile grid the way a person labels, joined again and counted. Allowed: 0.3 %
off. Measured: at most 0.16 % on made-up lots with rows at all angles, at most
0.10 % on the vehicles of the 140 labelled train and validation sites with the
grid moved to new places.

A second rule, written independently for the label check in the training studio
(two parts are one vehicle when they fill 70 % of the box around both), finds
4,251 vehicles on the 28 validation sites where this one finds 4,254. The two
disagree on 27 pairs of boxes.

| Labels drawn                                     | Made-up lots | Labelled sites, grid moved |
| ------------------------------------------------ | ------------ | -------------------------- |
| exactly the visible part                         | −0.07 %      | −0.04 %                    |
| 1 px and 2° of scatter, some whole over the edge | −0.16 %      | −0.10 %                    |
| twice that scatter                               | −0.04 %      | 0.00 %                     |

**One number for decisions.** The mosaic WAPE on the validation sites now also
chooses between seeds (`train_candidates.py`), not only the threshold. The model
runs once for all thresholds, with the same counts as one run per threshold. The
sweep covers 0.20 to 0.60 (before: 0.30 to 0.60), so that a best threshold does
not sit at the edge unnoticed.

**What this means for older numbers.** Every mosaic number in this file and in
the model cards up to version `2026-12-22.4` was measured against labels joined
by the earlier rule. They are left as published and must not be compared with
numbers measured from now on. The shipped model, its base confidence and the
release gates are unchanged.

**Limitations.** The check covers the joining, not the labels: a vehicle nobody
labelled is still missing, and a box that is badly off at a seam can still be
joined wrongly. The labelled sites are all German state orthophotos in 3 × 3
tiles.

## Several views of one site (2026-12-26)

**Question.** Does the count get better when the app looks at a site more than
once: turned by quarter turns, mirrored, or cut into windows at other places?
No training needed, but every look costs a full pass of the model.

**Method.** The app's own pipeline ran on the 28 validation sites (4,254
labelled vehicles) for two models trained alike with different seeds
(`npm run benchmark:detection:boxes`, scored by `training/rescore.py`). Boxes of
several looks on the same place become one, with the mean score over all looks.
Each variant got its threshold by the usual rule. The main variant, four quarter
turns, and the bar were written down before the run: WAPE lower with an interval
that leaves out zero, or missed plus spurious boxes at least 0.5 points lower
with such an interval. More than four looks were ruled out for their cost.

| Counted from                           | WAPE, points          | Missed + spurious, points | Decision                 |
| -------------------------------------- | --------------------- | ------------------------- | ------------------------ |
| four quarter turns, fused (main)       | 0.00 (−0.40 … +0.40)  | −0.35 (−0.76 … +0.07)     | not adopted              |
| both models, fused                     | −0.20 (−0.67 … +0.26) | −0.48 (−0.93 … −0.07)     | not adopted              |
| one model with averaged weights        | finds nothing         |                           | not adopted              |
| four quarter turns, mean of the counts | −0.09 (−0.41 … +0.22) | not defined               | looked at only           |
| plain and shifted windows, fused       | −0.16 (−0.52 … +0.16) | −0.38 (−0.76 … −0.02)     | looked at only           |
| plain and mirrored, fused              | −0.12 (−0.44 … +0.21) | −0.19 (−0.48 … +0.12)     | looked at only           |
| all six looks, fused                   | −0.32 (−0.63 … +0.01) | −0.69 (−1.11 … −0.32)     | looked at only, too slow |

Differences against one plain look; a negative number is better. In brackets:
95 % interval over the sites. **The app keeps counting one plain look.** Six
looks clear the bar, but they were one of several variants tried out and exceed
the limit set before, so this is a lead and not a result.

**Cost.** One look at a 192 m site takes about 0.7 s on a MacBook Air M4 (16
windows), every further look the same again; shifted windows take 1.1 s.

**Where the remaining errors are.** Measured on the same sites with the lot
boundary and the roof mask the app would use:

- 70 % of the spurious boxes and 75 % of the missed vehicles lie outside the
  lot boundary, where the app does not count.
- Inside, off the roofs, 3.3 % of 1,924 vehicles are missed, and spurious
  boxes amount to 3.4 to 3.6 % of them; the WAPE there is 2.8 to 2.9 %, the bias 0 to +0.3 %.
- Vehicles in deep shadow are missed about twice as often as others (10 %
  against 5 %), long ones as well (10 to 11 %).
- The roof mask matters little for these models: at most 7 of about 230
  spurious boxes lie on a roof.

**Limitations.** The validation labels have not been checked by a person a
second time. In a look at 60 of the errors inside the boundary, a good part were
the labels': vehicles nobody labelled, and two cars parked bumper to bumper that
the seam rule had joined into one. At least 9 of the 293 joins are of that kind
(both models see two whole cars), which makes the labelled count 0.2 % too low.
28 sites show differences from about 1.7 points on.

## Benchmark runs

| Date       | Model                                                       | Imagery                    | Sites | Count MAE     | Bias    | Within 10 % |
| ---------- | ----------------------------------------------------------- | -------------------------- | ----- | ------------- | ------- | ----------- |
| 2026-11-13 | dealer_vehicles 2026-10-10, base conf 0.22                  | State DOP tiles, 0.10 m/px | 11    | 18.5          | +12.5 % | 36 %        |
| 2026-11-13 | dealer_vehicles 2026-10-10, base conf 0.45                  | State DOP tiles, 0.10 m/px | 11    | 8.5           | +0.9 %  | 73 %        |
| 2026-11-14 | dealer_vehicles 2026-10-10, base conf 0.45 (shipped)        | State DOP tiles, 0.10 m/px | 11    | 8.0           | +0.2 %  | 73 %        |
| 2026-11-14 | Pseudo-label run 2026-11-14, base conf 0.50                 | State DOP tiles, 0.10 m/px | 11    | 8.6           | +0.7 %  | 82 %        |
| 2026-11-14 | YOLO26s run 2026-11-14, base conf 0.30                      | State DOP tiles, 0.10 m/px | 11    | 7.8           | −1.2 %  | 73 %        |
| 2026-11-19 | dealer_vehicles 2026-10-10, base conf 0.45, audited labels  | State DOP tiles, 0.10 m/px | 20    | 11.2          | −5.8 %  | 70 %        |
| 2026-11-19 | round 02, base conf 0.30 (shipped from v0.6.0)              | State DOP tiles, 0.10 m/px | 20    | 5.7           | −2.0 %  | 100 %       |
| 2026-11-19 | scratch-01, base conf 0.30 (no validation site in training) | State DOP tiles, 0.10 m/px | 20    | 6.5           | −2.2 %  | 85 %        |
| 2026-11-21 | round 02, base conf 0.30, **mosaic (app pipeline)**         | State DOP tiles, 0.10 m/px | 20    | 7.7 (5.5–9.9) | +3.4 %  | 90 %        |
| 2026-11-21 | round 02, base conf 0.45, mosaic (app pipeline)             | State DOP tiles, 0.10 m/px | 20    | 7.2 (5.7–8.8) | +0.2 %  | 90 %        |
| 2026-12-22 | round 02, base conf 0.30, mosaic, **test sites**            | State DOP tiles, 0.10 m/px | 60    | 5.6           | +1.1 %  | 83 %        |
| 2026-12-22 | 2026-12-22, base conf 0.55, mosaic, **test sites**          | State DOP tiles, 0.10 m/px | 60    | 5.2           | −1.3 %  | 87 %        |
