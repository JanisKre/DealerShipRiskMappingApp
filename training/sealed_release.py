"""release_candidate.py <run> --sealed --version <date>: a release scored on the sealed test set.

The same command is run two or three times; each run goes as far as it can:

1. Exports the run once, chooses the base confidence on the validation sites (as
   release_candidate.py does), marks the sealed set as used, counts it with this model and the
   shipped one, and writes the places to look at again for the studio. Exit code 3.
2. Once the owner has answered them: the result, the release checks and the Hub folder
   export/candidates/<version>/hub with model card, data card (DATA.md), score files and
   checksums, plus export/candidates/<version>/pin with the app's model pin, its notices and a
   changelog text. Prepared, not switched: nothing here changes the app or publishes anything.

Site names in the published files are neutral (T001, V001). The key for the validation sites stays
in export/candidates/<version>/site-keys.json. `--site-keys osm` publishes the state and the public
OpenStreetMap id instead; whoever does that gives the test set away for good.

Every sentence about the total comes from `claim_lines`, so the card can only say what the
interval supports; hub_publish.py verify checks that again on its own.
"""

from __future__ import annotations

import datetime as dt
import json
import random
import re
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

import passport
import release_candidate as rc
import sealed
import sealed_score as score
import stats
from app_benchmark import app_benchmark, choose_threshold, per_site
from common import ROOT, RUNS, sha256_file, write_json_atomic
from licences import IMAGERY, SOURCES

MODEL = rc.MODEL
VERSION = re.compile(r"\d{4}-\d{2}-\d{2}(\.\d+)?")
WAITING = 3  # exit code while questions are open
TARGET_SITE_ERROR = 0.10
DATA_CARD, SCORES = "DATA.md", "eval/sealed-test.json"
FILES = {
    f"{MODEL}.onnx": "the model as ONNX",
    f"{MODEL}.json": "settings for the ONNX file: class, resolution, threshold",
    "best.pt": "the model as an Ultralytics checkpoint, for fine-tuning",
    "args.yaml": "training arguments",
    "passport.json": "training record: start weights, data sources, code commit",
    DATA_CARD: "data card: what the model was trained, tuned and tested on",
    rc.EXAMPLE: "the example picture",
    rc.SAMPLE: "the example picture without boxes",
    "eval/app-val.json": "threshold choice on the validation sites",
    SCORES: "counts per test site and section",
    "eval/report.json": "all results and release checks",
    "LICENSE": "AGPL-3.0",
    "NOTICE": "attribution of every data source",
    "CITATION.cff": "how to cite",
}


def percent(v: float) -> str:
    return rc.pct(v)


def span(interval: list[float]) -> str:
    return f"{rc.signed(interval[0])} to {rc.signed(interval[1])}"


# --- neutral names ---------------------------------------------------------------------------


def neutral_keys(sites: list[str]) -> dict[str, str]:
    """V001, V002, … in a random order that nobody can recompute from the public list."""
    order = sorted(sites)
    random.SystemRandom().shuffle(order)
    return {s: f"V{i:03d}" for i, s in enumerate(order, 1)}


def rename_sites(value, keys: dict[str, str]):
    """Site ids replaced wherever they are a key or a whole text."""
    if isinstance(value, dict):
        rows = [(keys.get(k, k), rename_sites(v, keys)) for k, v in value.items()]
        if any(k in keys for k in value):
            rows.sort(key=lambda r: r[0])
        return dict(rows)
    if isinstance(value, list):
        return [rename_sites(v, keys) for v in value]
    return keys.get(value, value) if isinstance(value, str) else value


# --- checks and texts --------------------------------------------------------------------------


def gates(p: dict, r: dict, margin: float, states: set[str], minimum: int) -> list[dict]:
    lo, hi = r["biasInterval"]
    top = max(score.CLAIM_LIMITS)
    d = r["paired"]
    return [
        *rc.origin_gates(p, states),
        {"gate": "sealed-complete", "passed": r["sites"] >= minimum, "detail": f"{r['sites']} sites, {r['sections']} sections, {r['vehicles']} vehicles (at least {minimum} sites)"},
        {"gate": "total-bias", "passed": -top <= lo and hi <= top, "detail": f"total {rc.signed(r['bias'])}, 95 % {span([lo, hi])} (inside ±{top:.0%})"},
        {"gate": "error-per-site", "passed": r["perSiteError"] <= TARGET_SITE_ERROR, "detail": f"estimated {percent(r['perSiteError'])} (target ≤ {TARGET_SITE_ERROR:.0%})"},
        {
            "gate": "baseline",
            "passed": bool(d) and d["interval"][1] <= margin,
            "detail": f"paired |error| difference {d['meanAbsErrorDifference']:+.2f} vehicles per site, 95 % up to {d['interval'][1]:+.2f} (margin {margin:+.2f})" if d else "no comparison with the shipped model",
        },
    ]


def claim_lines(r: dict) -> list[str]:
    """What may be said about the total, and the error per site right after it, always."""
    s = r["sealed"]
    lo, hi = s["biasInterval"]
    first = (
        f"**The total count is within {s['claim'] * 100:g} %** (measured {rc.signed(s['bias'])}, 95 % interval {span([lo, hi])})."
        if s["claim"]
        else f"**The total count is off by {rc.signed(s['bias'])}** (95 % interval {span([lo, hi])}). That is too uncertain to name a limit."
    )
    if hi < 0 or lo > 0:
        first += f" The model counts too {'few' if hi < 0 else 'many'} vehicles, and this does not average out over many lots."
    return [first, f"**A single lot is less certain:** expect its count to be off by about {percent(s['perSiteError'])} on average, because errors of single lots cancel in a sum."]


def architecture(r: dict) -> tuple[str, str]:
    name = r["passport"]["parent"]["name"].removesuffix(".pt")
    m = re.match(r"yolo(\d+)([a-z])", name)
    return (f"YOLO{m[1]}{m[2]}-OBB" if m else name), (f"Ultralytics/YOLO{m[1]}" if m else "Ultralytics/YOLO11")


def render_card(r: dict, repo_id: str) -> str:
    s, v, m = r["sealed"], r["validationSites"], r["manifest"]
    arch, base = architecture(r)
    size, gsd = m["imgsz"], m["gsdM"]
    failed = [g for g in r["gates"] if not g["passed"]]
    test_sites = f"{s['sites']} test sites never used to train or tune a vehicle model"
    snippet = rc.COUNT_SNIPPET.replace("STEP, PAD = 448, 96  # 640 px window = 448 px core", f"STEP, PAD = {size - 192}, 96  # {size} px window = {size - 192} px core").replace("640", str(size))
    onnx_sha = r["files"][f"{MODEL}.onnx"]
    lab = s["labels"]
    d = s["paired"]
    rep = lab["repeat"]
    lines = [
        "---",
        "license: agpl-3.0",
        "library_name: ultralytics",
        "pipeline_tag: object-detection",
        f"base_model: {base}",
        "base_model_relation: finetune",
        "language: [en]",
        "tags: [ultralytics, obb, oriented-object-detection, onnx, aerial-imagery, orthophoto, remote-sensing, vehicle-detection, vehicle-counting, germany]",
        "model-index:",
        f"- name: {MODEL}-{r['version']}",
        "  results:",
        "  - task: {type: object-detection, name: Vehicle counting}",
        f"    dataset: {{name: German dealership orthophotos ({s['sites']} sealed test sites), type: dealership-orthophotos, split: test}}",
        "    metrics:",
        f"    - {{type: bias, name: 'Error of the total count in %, 0 is best', value: {s['bias'] * 100:.1f}}}",
        f"    - {{type: wape, name: 'Estimated count error per site in %, lower is better', value: {s['perSiteError'] * 100:.1f}}}",
        "---",
        "",
        "# Dealer Vehicles OBB",
        "",
        *(["> **Not a release:** these release checks failed: " + "; ".join(f"{g['gate']} ({g['detail']})" for g in failed) + ".", ""] if failed else []),
        "Finds and counts vehicles on car-dealership lots in aerial images. It draws one oriented box",
        "per vehicle and has a single class, `vehicle`.",
        "",
        f"Version {r['version']} · {arch} · ONNX and PyTorch · AGPL-3.0",
        "",
        *([f"![{r['example']['alt']}]({rc.EXAMPLE})", "", f"*{r['example']['caption']}*", ""] if r.get("example") else []),
        f"Made for German state orthophotos (aerial images taken straight down) at {gsd:.2f} m per pixel, and",
        f"developed for the open-source app [Dealership Risk Mapping]({rc.APP_REPO}), which screens",
        "dealership lots for hail exposure.",
        "",
        "## Results at a glance",
        "",
        "\n\n".join(claim_lines(r)),
        "",
        f"Measured once, on {test_sites}. A person counted first without any suggestion and then looked again at every place where person and models disagreed.",
        "",
        "## Model details",
        "",
        "| Property | Value |",
        "|---|---|",
        f"| Architecture | {arch}, fine-tuned |",
        "| Class | `vehicle` |",
        f"| Input | {size} × {size} px, 8-bit RGB, at {gsd:.2f} m per pixel |",
        f"| Confidence threshold | {r['conf']}, chosen on the validation sites |",
        f"| Trained on | {r['trainSites']} dealerships in Germany, {r['trainImages']} image tiles |",
        f"| Tested on | {s['sites']} other dealerships, {s['sections']} randomly chosen sections with {s['vehicles']} vehicles |",
        "",
        "## Usage",
        "",
        "```bash",
        "pip install ultralytics onnx onnxruntime huggingface_hub",
        "```",
        "",
        f"The image must be 8-bit and resampled to {gsd:.2f} m per pixel; at another scale the counts look plausible but are wrong.",
        f"This counts a whole lot with overlapping {size} px windows; each vehicle counts only in the window whose core area holds its centre:",
        "",
        "```python",
        snippet.format(repo=repo_id, onnx=f"{MODEL}.onnx", check=f'\nassert hashlib.sha256(Path(path).read_bytes()).hexdigest() == "{onnx_sha}"', conf=r["conf"], image='"lot.png"'),
        "```",
        "",
        "The published scores come from the app's pipeline, which merges the windows with oriented-box NMS, so counts can differ slightly.",
        "",
        "## Intended use and limits",
        "",
        "Screening estimates of how many vehicles stand on a lot. Not a basis for engineering, legal or",
        "insurance decisions, and not for tracking people or vehicles.",
        "",
        "- Germany only, and only current state orthophotos. Archive and satellite images were not part of this test.",
        f"- The test covers {s['stateCount']} of the 16 federal states (see [`{DATA_CARD}`]({DATA_CARD})).",
        "- Vehicles under roofs, carports or trees are not counted.",
        "",
        "## Evaluation",
        "",
        "The test sites, the sample size and the analysis were",
        f"[fixed in public]({rc.APP_REPO}/blob/main/docs/vehicle-model-sealed-test.md) before an image was loaded. No vehicle model ran on these images before this score, and only the",
        "person who counted looked at them. About half of the sites the draw was made from had been seen by an AI in December 2026, when plot outlines were checked, not vehicles.",
        "",
        "| | Result |",
        "|---|---|",
        f"| Error of the total count | {rc.signed(s['bias'])} ({span(s['biasInterval'])}) |",
        f"| Estimated count error of a whole site | {percent(s['perSiteError'])} |",
        f"| Count error per site on {v['sites']} whole validation sites | {percent(v['wape'])} ({percent(v['intervals']['wape'][0])} to {percent(v['intervals']['wape'][1])}) |",
        f"| Vehicles missed | {percent(s['missed'])} |",
        f"| Boxes without a vehicle, per vehicle | {percent(s['spurious'])} |",
        "",
        "Brackets: 95 % intervals over sites. The one for the total also allows for vehicles that neither the person nor the model saw",
        f"(estimated {percent(lab['unseenByBoth'])}); without that it is {span(s['samplingInterval'])}. In simulations such intervals held the truth in 91 to 92 % of the cases.",
        "The validation sites chose the threshold, so their number is no test result.",
        "",
        "### How the vehicles were counted",
        "",
        f"One person clicked every vehicle in two of nine sections per site, without seeing any suggestion. The {lab['questions']} places where person, model or previous",
        "model disagreed, and some where they agreed, were then shown again without saying who had found them.",
        "",
        f"- The blind clicks alone had missed {percent(lab['missedByBlindPass'])} of the vehicles, and {percent(lab['wrongClicks'])} of the clicks were no vehicle.",
        f"- Against these clicks alone, the total would seem to be off by {rc.signed(lab['biasAgainstBlindClicksOnly'])}.",
        f"- {lab['unsure']} places could not be told and are left out. Counted as vehicles, they would make the total {rc.signed(lab['biasIfUnsureWereVehicles'])}.",
        f"- A second blind pass over {len(rep_sections(r))} sections: {rep['first']} clicks the first time, {rep['second']} the second, {rep['both']} on the same vehicles.",
        f"- Of {lab['controlsRight'][1]} undisputed places shown again, {lab['controlsRight'][0]} were confirmed.",
        "",
        "### Comparison with the previous model",
        "",
        f"On the same sections, `{r['baselineName']}` is off by {rc.signed(s['baselineBias'])} in total. The average error per site differs by {d['meanAbsErrorDifference']:+.2f} vehicles"
        f" (95 % {d['interval'][0]:+.2f} to {d['interval'][1]:+.2f}); negative means the new model is closer." + (" The interval includes zero: no difference is shown." if d["interval"][0] <= 0 <= d["interval"][1] else ""),
        "",
        "## Training",
        "",
        rc.modification_notice(r["passport"]),
        "",
        f"- **Data behind the weights, start weights included:** {', '.join(SOURCES.get(x, {'name': x})['name'] for x in r['passport']['lineageSources'])}.",
        f"- **Recipe:** {r['trainSummary'].removeprefix('recipe ')}. Hashes, code commit and environment are in `passport.json`.",
        f"- **Images and labels:** see [`{DATA_CARD}`]({DATA_CARD}).",
        "",
        "## Licence and attribution",
        "",
        "- Weights: AGPL-3.0, like the Ultralytics YOLO weights they were fine-tuned from.",
        "- The start weights were pretrained by Ultralytics on DOTA v1, whose images and annotations are for academic use only.",
        "  Ultralytics distributes these weights under AGPL-3.0; whether DOTA's restriction extends to trained weights is not settled. Not legal advice.",
        "- Training images: `NOTICE` lists the attribution each state requires. Site list © OpenStreetMap contributors, ODbL 1.0.",
        "",
        "## Files",
        "",
        "| File | What |",
        "|---|---|",
        *(f"| `{name}` | {text} |" for name, text in FILES.items() if name in r["files"]),
        "",
        "`SHA256SUMS` holds the checksum of every file. `best.pt` is a Python pickle, and loading a pickle can run code: use the ONNX",
        "file unless you want to fine-tune, and compare the checksum before loading it.",
        "",
    ]
    return "\n".join(lines)


def rep_sections(r: dict) -> list:
    return r["sealed"]["labels"]["repeatSections"]


def render_data_card(r: dict) -> str:
    s, v = r["sealed"], r["validationSites"]
    proposers = [rc.PROPOSER_NAMES.get(n, n) for n in r["passport"].get("labelProposers") or []]
    named = s["states"]
    return "\n".join([
        "# Data card",
        "",
        f"What version {r['version']} was trained, tuned and tested on. The images and the site list are not part of this repository.",
        "",
        "| Set | Sites | Used for | How the vehicles were labelled |",
        "|---|---|---|---|",
        f"| Training | {r['trainSites']} ({r['trainImages']} tiles) | learning | a person confirmed or corrected model suggestions |",
        f"| Validation | {v['sites']} ({v['vehicles']} vehicles) | choosing the run and the threshold | model suggestions, checked by a person |",
        f"| Sealed test | {s['sites']} ({s['sections']} sections, {s['vehicles']} vehicles) | the one published score | clicked by a person without suggestions, disputed places looked at twice |",
        "",
        "## Sites",
        "",
        "Car dealerships from a public OpenStreetMap list. Sites of different sets are at least 400 m apart. The sealed sites were drawn at random from what",
        "was left of the list, per state in proportion: " + ", ".join(f"{k} {n}" for k, n in named.items()) + ". The other states",
        "had no unused site left, or too few to be drawn. The result says nothing about them.",
        "",
        "Site names in `eval/` are neutral. Naming the sealed sites would let others train on them." if r["siteKeys"] == "neutral" else "Site names in `eval/` are the state and the public OpenStreetMap id.",
        "",
        "## Images",
        "",
        "Open state orthophotos, loaded at 0.10 m per pixel (native 0.10 m in North Rhine-Westphalia and Bremen, 0.20 m elsewhere), nine 64 m tiles per site.",
        "Attribution and licence per state: `NOTICE`. Licence plates and faces cannot be made out at this resolution.",
        "",
        "## Known weaknesses",
        "",
        "- One person did all the labelling.",
        *([f"- Suggestions for the training labels came from: {', '.join(proposers)}. Vehicles these models miss are missing more often from the labels too."] if proposers else []),
        "- Images are from one flight per site. Season, light and occupancy of other flights differ.",
        "- Vans, trucks, vehicles cut by the image edge and rows of rooftop solar panels are the known hard cases.",
        "",
    ])


def render_eval_readme(r: dict) -> str:
    return "\n".join([
        "# Evaluation files",
        "",
        "| File | What |",
        "|---|---|",
        *(f"| `{name.removeprefix('eval/')}` | {text} |" for name, text in FILES.items() if name.startswith("eval/") and name in r["files"]),
        "",
        "- " + ("Site names are neutral: `T…` are sealed test sites, `V…` validation sites." if r["siteKeys"] == "neutral" else "Sites are named by state and public OpenStreetMap id."),
        f"- `{Path(SCORES).name}` holds, for each site, the counted sections (0 to 8, row by row) with vehicles, boxes of this model and boxes of the previous one. Places nobody could tell are left out.",
        "- `app-val.json`: use the `mosaic` block. The other one scores single tiles, where a vehicle cut by a tile edge is counted twice.",
        "- A person clicked one site at a time without suggestions; the method was fixed beforehand: "
        f"[sealed test set]({rc.APP_REPO}/blob/main/docs/vehicle-model-sealed-test.md).",
        "",
    ])


def changelog_text(r: dict) -> str:
    claim, single = (line.replace("**", "") for line in claim_lines(r))
    return f"- **New vehicle model {r['version']}.** {claim} {single} Measured on {r['sealed']['sites']} sites never used for a vehicle model before (docs/vehicle-model-sealed-test.md).\n"


# --- folders ---------------------------------------------------------------------------------------


def write_pin(out: Path, report: dict) -> None:
    """The files the app needs to switch to this model, for the release commit. `huggingFace` is
    left out: the commit id exists only after the upload."""
    old = json.loads(rc.RELEASE_PIN.read_text())
    tag = f"model-dealer-vehicles-{report['version']}"
    previous = {"version": old["version"], "sha256": next(f["sha256"] for f in old["files"] if f["name"].endswith(".onnx"))}
    pin = {
        "label": old["label"],
        "version": report["version"],
        "repository": old["repository"],
        "tag": tag,
        "files": [{"name": n, "sha256": sha256_file(out / "hub" / n)} for n in (f"{MODEL}.json", f"{MODEL}.onnx")],
        "previous": [previous, *old.get("previous", [])],
    }
    folder = out / "pin"
    folder.mkdir(exist_ok=True)
    write_json_atomic(folder / "model-release.json", pin, indent=2)
    shutil.copy2(out / "hub" / "NOTICE", folder / f"{report['version']}.txt")
    (folder / "CHANGELOG.md").write_text(changelog_text(report))


def write_texts(hub: Path, report: dict, repo_id: str) -> None:
    """Everything that is written from the stored numbers. Scores nothing."""
    (hub / "CITATION.cff").write_text(rc.citation(report["version"], repo_id))
    for name in ("README.md", "SHA256SUMS", "eval/report.json", "eval/README.md"):
        (hub / name).unlink(missing_ok=True)
    (hub / DATA_CARD).write_text(render_data_card(report))
    report.pop("files", None)
    report["files"] = {str(f.relative_to(hub)): sha256_file(f) for f in sorted(hub.rglob("*")) if f.is_file() and str(f.relative_to(hub)) in FILES}
    write_json_atomic(hub / "eval" / "report.json", report, indent=1)
    report["files"]["eval/report.json"] = sha256_file(hub / "eval" / "report.json")
    (hub / "eval" / "README.md").write_text(render_eval_readme(report))
    (hub / "README.md").write_text(render_card(report, repo_id))
    rc.scrub.scrub_hub(hub)
    rc.scrub.write_sums(hub)


def render_only(out: Path, repo_id: str, notes: dict) -> None:
    hub = out / "hub"
    report = json.loads((hub / "eval" / "report.json").read_text())
    if unknown := set(notes) - {"example"}:
        raise SystemExit(f"unknown card notes: {', '.join(sorted(unknown))}")
    report.pop("example", None)
    report.update(notes)
    if report.get("example") and not (hub / rc.EXAMPLE).exists():
        raise SystemExit(f"the card notes describe a picture, but {hub / rc.EXAMPLE} is missing")
    write_texts(hub, report, repo_id)
    write_pin(out, report)
    (out / "hub-bundle.tar.gz").unlink(missing_ok=True)
    print(f"texts rewritten → {hub}; bundle it again")


def prepare(run: str, version: str, weights: Path, out: Path) -> dict:
    """The export and the confidence chosen on the validation sites, once per version."""
    state = out / "state.json"
    if state.exists():
        stored = json.loads(state.read_text())
        if stored["run"] != run or stored["weightsSha256"] != sha256_file(weights) or stored["onnxSha256"] != sha256_file(out / "app" / f"{MODEL}.onnx"):
            raise SystemExit(f"{out} belongs to another run or was changed")
        return stored
    if out.exists() and (any(out.glob("hub*")) or (out / "report.json").exists()):
        raise SystemExit(f"{out} exists — pick a new --version")
    shutil.rmtree(out, ignore_errors=True)  # an export that did not get as far as the state file
    subprocess.run([sys.executable, str(ROOT / "export.py"), "--weights", str(weights), "--version", version, "--out-dir", str(out / "app")], check=True, cwd=ROOT)
    onnx = out / "app" / f"{MODEL}.onnx"
    val = app_benchmark(onnx, "val", out / "eval" / "app-val.json", None, run, weights=weights)
    conf, rows = choose_threshold(val)
    path = onnx.with_suffix(".json")
    path.write_text(json.dumps({**json.loads(path.read_text()), "defaultConfidence": conf}, indent=2) + "\n")
    stored = {"run": run, "version": version, "weightsSha256": sha256_file(weights), "onnxSha256": sha256_file(onnx), "conf": conf, "validation": rows}
    write_json_atomic(state, stored)
    return stored


def finish(args, p: dict, weights: Path, out: Path, state: dict, baseline: tuple[Path, str], numbers: dict) -> dict:
    """Report, checks and the Hub folder from the answered questions."""
    conf = state["conf"]
    val = json.loads((out / "eval" / "app-val.json").read_text())
    expected, predicted = per_site(val, conf)
    training = {s.split("-", 1)[0] for s in rc.training_sites()}
    # Which federal states the model saw and was tested in; both need a verified licence.
    states = {s for s in training | {s["state"] for s in score.finished_sites()} if s in IMAGERY}
    draw = sealed.private()["draw"]
    numbers["labels"]["repeatSections"] = [r for r in draw["repeat"] if r[0] in numbers["perSite"]]
    numbers.update(commitment=sealed.private()["commitment"], states=score.states_covered(), stateCount=len({s["state"] for s in score.finished_sites()}))
    per_site_rows = numbers.pop("perSite")
    checks = gates(p, {**numbers}, args.margin, states, draw["minSites"])

    keys = neutral_keys(list(expected)) if args.site_keys == "neutral" else {s["key"]: f"{s['state']}-{s['id']}" for s in draw["sites"]}
    if args.site_keys == "neutral":
        write_json_atomic(out / "site-keys.json", keys)
        (out / "site-keys.json").chmod(0o600)
    t = p.get("train") or {}
    report = {
        "kind": "sealed",
        "siteKeys": args.site_keys,
        "version": state["version"],
        "run": args.run,
        "date": dt.datetime.now().isoformat(timespec="seconds"),
        "conf": conf,
        "validation": state["validation"],
        "validationSites": stats.summary(expected, predicted, sorted(expected)),
        "sealed": rename_sites(numbers, keys),
        "baselineName": baseline[1],
        "gates": checks,
        "publishable": rc.publishable(checks),
        "passport": p,
        "manifest": {k: json.loads((out / "app" / f"{MODEL}.json").read_text())[k] for k in ("imgsz", "gsdM", "task")},
        "trainSites": p["dataset"]["trainSites"],
        "trainImages": p["dataset"]["trainImages"],
        "trainSummary": f"recipe {t.get('recipe', 'unknown')}, {t.get('epochs', '?')} epochs, seed {t.get('seed', '?')}, imgsz {t.get('imgsz', '?')}, device {t.get('device', '?')}",
    }
    building = out / "hub.building"
    shutil.rmtree(building, ignore_errors=True)
    (building / "eval").mkdir(parents=True)
    shutil.copy2(out / "app" / f"{MODEL}.onnx", building)
    shutil.copy2(out / "app" / f"{MODEL}.json", building)
    shutil.copy2(weights, building / "best.pt")
    if (RUNS / args.run / "args.yaml").exists():
        shutil.copy2(RUNS / args.run / "args.yaml", building)
    shutil.copy2(passport.path_of(args.run), building / "passport.json")
    shutil.copy2(ROOT.parent / "LICENSE", building)
    years = rc.fetch_years()
    for state_code, seen in score.fetch_years().items():
        years[state_code] |= seen
    (building / "NOTICE").write_text(rc.notice(states, years=years, base=architecture(report)[0], what="Training and test imagery"))
    write_json_atomic(building / "eval" / "app-val.json", rename_sites(val, keys), indent=1)
    write_json_atomic(building / SCORES, {"set": sealed.set_name(), "commitment": numbers["commitment"], "conf": conf, "perSite": rename_sites(per_site_rows, keys)}, indent=1)
    write_texts(building, report, args.repo_id)
    building.rename(out / "hub")
    write_json_atomic(out / "report.json", report, indent=1)
    write_pin(out, report)
    return report


def main(args, p: dict, weights: Path) -> None:
    if not args.version or not VERSION.fullmatch(args.version):
        raise SystemExit("--sealed needs --version YYYY-MM-DD: the same command is run again after the questions are answered")
    out = rc.CANDIDATES / args.version
    if (out / "hub").exists():
        raise SystemExit(f"{out} is finished; --render-only rewrites its texts")
    baseline = Path(args.baseline) if args.baseline else rc.default_baseline()
    if baseline is None or not baseline.exists():
        raise SystemExit("the shipped model was not found in export/ — pass --baseline (the comparison is part of the fixed analysis)")
    base_manifest = json.loads(baseline.with_suffix(".json").read_text())
    base_conf = float(base_manifest.get("defaultConfidence") or 0.3)
    weights_sha = sha256_file(weights)
    score.ready(args.version, weights_sha)

    state = prepare(args.run, args.version, weights, out)
    onnx = out / "app" / f"{MODEL}.onnx"
    opened = score.open_set(version=args.version, weights=str(weights), weights_sha=weights_sha, onnx_sha=state["onnxSha256"], conf=state["conf"], baseline_sha=sha256_file(baseline))
    if not score.PLACES.exists():
        own = score.model_boxes(onnx, "candidate", opened["sites"])
        base = score.model_boxes(baseline, "baseline", opened["sites"])
        score.write_questions(score.build_places(own, base, state["conf"], base_conf))
    stored, answers, waiting = score.read_answers()
    if waiting:
        print(f"{len(waiting)} of {len(stored['questions'])} places wait for an answer in the studio; then run this command again. Nothing about the result is shown until then.")
        sys.exit(WAITING)
    report = finish(args, p, weights, out, state, (baseline, f"{base_manifest.get('version')} at {base_conf:g}"), score.result(stored, answers, True))

    print("\n".join(line.replace("**", "") for line in claim_lines(report)))
    for g in report["gates"]:
        print(f"  {'PASS' if g['passed'] else 'FAIL'}  {g['gate']:18} {g['detail']}")
    print(f"→ {out}")
    if not report["publishable"]:
        sys.exit(1)
    print("publishable. Nothing was published. Next steps: training/README.md, \"Release on the sealed test set\".")
