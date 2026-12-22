"""From a trained run to a release candidate: export once, choose on val, score once on test, gate.

    python release_candidate.py cand-2026-12-s1                       # full check → export/candidates/<version>/
    python release_candidate.py cand-2026-12-s1 --baseline export/release-model-dealer-vehicles-2026-11-19-round-02/dealer_vehicles.onnx
    python release_candidate.py cand-2026-12-s1 --partial-test        # dry run while test sites are open (never publishable)

Steps (docs/detection-benchmark.md, "Evaluation protocol (2026-12)"):

1. The run needs a passport (passport.py): its lineage decides what may be published.
2. Export once into export/candidates/<version>/app (immutable: an existing folder
   is refused, so a candidate cannot be re-exported and re-scored until it passes).
3. Validation: the app's own mosaic pipeline (`npm run benchmark:detection`,
   split val) at every threshold; the base confidence is the threshold with the
   lowest |bias| among those within 5 % of the lowest WAPE. Written into the manifest.
4. Test, once: the same pipeline on the test sites at that one threshold. Refused
   while test sites are open (unless --partial-test) and when this ONNX file was
   scored on test before (test ledger). The baseline (default: the model the app
   ships) is scored on the same sites, and the two are compared site by site.
5. Gates — every one must pass for a publishable candidate:
   lineage (no research-only data, no unknown ancestry), complete test split,
   WAPE ≤ 10 % and |bias| ≤ 5 % on test, not worse than the baseline by more than
   --margin vehicles per site (upper end of the paired 95 % interval), a passing
   blind gold check of the test labels (gold.py), no app-harvested sites in the
   training data, every imagery licence verified (licences.py).
6. The Hub folder export/candidates/<version>/hub: model card (README.md) written
   from the measured numbers, ONNX + manifest, best.pt, args.yaml, passport,
   evaluation JSONs, LICENSE, NOTICE (attribution), CITATION.cff and SHA256SUMS.
   Local paths are removed from the metadata of these copies (scrub.py). Publish the
   files in hub/, not those in app/.

Exit code 0 only when every gate passed. The folder is written either way, with
the failed gates in report.json and at the top of the card.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import gold as gold_labels
import passport
import scrub
import stats
import test_ledger
from common import DATA, EXPORT, RAW, ROOT, RUNS, native_gsd, sha256_file, site_of, test_sites, write_json_atomic
from licences import IMAGERY, SOURCES, attribution, research_only

DESKTOP_APP = ROOT.parent / "desktop-app"
CANDIDATES = EXPORT / "candidates"
MODEL = "dealer_vehicles"
TARGET_WAPE = 0.10
TARGET_BIAS = 0.05
# Fixed on 2026-12-22, before any candidate was scored on test (docs/detection-benchmark.md,
# "Analysis fixed before scoring"): this gate may fail without blocking publication, but only
# with a measured label error, and the report and the card must show the failure.
WAIVERS = {"gold-labels": "the label error was measured on the gold sites and is published with the results; the owner accepts it for a screening model"}
FLAT_OPTIMUM = 1.05  # thresholds within 5 % of the lowest validation WAPE count as equally good
RELEASE_PIN = ROOT.parent / "desktop-app" / "src" / "shared" / "model-release.json"


# --- running the app benchmark ---------------------------------------------------------


def app_benchmark(onnx: Path, split: str, out: Path, thresholds: list[float] | None, run: str) -> dict:
    npm = shutil.which("npm")
    if npm is None or not (DESKTOP_APP / "node_modules").exists():
        raise SystemExit("npm or desktop-app/node_modules missing — the app benchmark runs in desktop-app/ (npm ci)")
    env = {
        **os.environ,
        "DETECTION_SWEEP_MODEL": str(onnx),
        "DETECTION_SWEEP_TILES": str(DATA / "dataset"),
        "DETECTION_SWEEP_JSON": str(out),
        "DETECTION_SWEEP_RUN": run,
        "DETECTION_SWEEP_SPLIT": split,
    }
    if thresholds:
        env["DETECTION_SWEEP_THRESHOLDS"] = ",".join(f"{t:g}" for t in thresholds)
    out.parent.mkdir(parents=True, exist_ok=True)
    print(f"→ app benchmark on {split} ({onnx.name})", flush=True)
    subprocess.run([npm, "run", "benchmark:detection"], cwd=DESKTOP_APP, env=env, check=True, stdout=subprocess.DEVNULL)
    return json.loads(out.read_text())


def per_site(report: dict, conf: float) -> tuple[dict[str, int], dict[str, int]]:
    rows = report["mosaic"]["perSite"]
    key = next(k for k in next(iter(rows.values()))["predicted"] if abs(float(k) - conf) < 1e-9)
    return {s: v["expected"] for s, v in rows.items()}, {s: v["predicted"][key] for s, v in rows.items()}


def choose_threshold(val: dict) -> tuple[float, list[dict]]:
    rows = []
    for t in val["thresholds"]:
        expected, predicted = per_site(val, t["conf"])
        m = stats.metrics([(expected[s], predicted[s]) for s in sorted(expected)])
        rows.append({"conf": t["conf"], "wape": round(m["wape"], 4), "bias": round(m["bias"], 4), "mae": round(m["mae"], 2)})
    best = min(r["wape"] for r in rows)
    flat = [r for r in rows if r["wape"] <= best * FLAT_OPTIMUM + 1e-9]
    pick = min(flat, key=lambda r: (abs(r["bias"]), r["conf"]))
    return pick["conf"], rows


# --- strata, gates, card ----------------------------------------------------------------


def strata(expected: dict[str, int], predicted: dict[str, int]) -> dict:
    groups: dict[str, dict[str, list[str]]] = {"state": defaultdict(list), "nativeGsd": defaultdict(list), "lotSize": defaultdict(list)}
    sizes = sorted(expected.values())
    cuts = (stats.quantile(sizes, 1 / 3), stats.quantile(sizes, 2 / 3))
    for s in expected:
        groups["state"][s.split("-", 1)[0]].append(s)
        gsd = native_gsd(s)
        groups["nativeGsd"][f"{gsd:.2f} m" if gsd else "unknown"].append(s)
        size = "small" if expected[s] <= cuts[0] else "medium" if expected[s] <= cuts[1] else "large"
        groups["lotSize"][size].append(s)
    out = {}
    for name, by in groups.items():
        out[name] = {}
        for key, sites in sorted(by.items()):
            m = stats.metrics([(expected[s], predicted[s]) for s in sites])
            out[name][key] = {"sites": len(sites), "vehicles": sum(expected[s] for s in sites), **{k: round(m[k], 4) for k in ("wape", "bias", "mae", "within10")}}
            if len(sites) >= 5:
                out[name][key]["wapeInterval"] = [round(v, 4) for v in stats.bca_interval([(expected[s], predicted[s]) for s in sites], lambda ps: stats.metrics(ps)["wape"])]
    return out


def training_sites() -> set[str]:
    return {site_of(p) for p in (DATA / "dataset" / "images" / "train").glob("*.jpg")}


def fetch_years() -> dict[str, set[str]]:
    years: dict[str, set[str]] = defaultdict(set)
    meta = DATA / "tile_meta.csv"
    if meta.exists():
        with meta.open(newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                years[r["state"]].add(r["fetched"][:4])
    return years


def gold_gate(gold: dict | None, tests: set[str], relabelled: set[str]) -> dict:
    """Passes when the blind gold check passed, or when every test site carries labels
    from a blind pass and an adjudication (gold.py adopt) because the check failed."""
    before = (
        f"assisted labels: miss {gold['assistedVsGold']['missRate']:.2%}, bias {gold['assistedVsGold']['countBias']:+.2%} ({gold['decision']})"
        if gold
        else "no blind gold check (gold.py)"
    )
    if gold and gold.get("passed"):
        return {"gate": "gold-labels", "passed": True, "detail": before}
    if tests and tests <= relabelled:
        return {"gate": "gold-labels", "passed": True, "detail": f"all {len(tests)} test sites relabelled blind and adjudicated (gold.py adopt); before: {before}"}
    covered = len(tests & relabelled)
    return {"gate": "gold-labels", "passed": False, "detail": before + (f"; {covered} of {len(tests)} test sites relabelled" if covered else "")}


def apply_waivers(rows: list[dict], gold: dict | None) -> list[dict]:
    """Marks failed gates that have a documented exception. They stay failed. Without a
    measured label error (gold.py compare) there is nothing to disclose, so no exception."""
    measured = bool((gold or {}).get("assistedVsGold"))
    return [{**g, "waived": WAIVERS[g["gate"]]} if not g["passed"] and g["gate"] in WAIVERS and measured else g for g in rows]


def publishable(rows: list[dict]) -> bool:
    return all(g["passed"] or g.get("waived") for g in rows)


def primary_sites(tests: set[str]) -> set[str]:
    """The random gold sample whose labels were reconciled (gold.py adopt): the headline sites."""
    if not gold_labels.GOLD_SITES.exists():
        return set()
    return set(gold_labels.gold_sites(gold_labels.GOLD)) & gold_labels.relabelled_test_sites() & tests


def subset_summary(expected: dict[str, int], predicted: dict[str, int], sites: set[str]) -> dict | None:
    rows = sorted(sites & set(expected))
    return stats.summary(expected, predicted, rows) if rows else None


def primary_gates(primary: dict | None) -> list[dict]:
    if not primary:
        return [{"gate": g, "passed": False, "detail": "no reconciled gold sites were scored"} for g in ("wape-gold-sites", "bias-gold-sites")]
    n = primary["sites"]
    return [
        {"gate": "wape-gold-sites", "passed": primary["wape"] <= TARGET_WAPE, "detail": f"WAPE {primary['wape']:.2%} on {n} gold sites (target ≤ {TARGET_WAPE:.0%})"},
        {"gate": "bias-gold-sites", "passed": abs(primary["bias"]) <= TARGET_BIAS, "detail": f"bias {primary['bias']:+.2%} on {n} gold sites (target |bias| ≤ {TARGET_BIAS:.0%})"},
    ]


def gates(p: dict, test_sum: dict, primary: dict | None, partial: bool, paired: dict | None, margin: float, states: set[str]) -> list[dict]:
    lineage = p["lineageSources"]
    bad = research_only(lineage) + [s for s in lineage if s == "unknown-ancestry"]
    gold = None
    gold_file = DATA / "gold" / "report.json"
    if gold_file.exists():
        gold = json.loads(gold_file.read_text())
    app_sites = sorted(s for s in training_sites() if "-app" in s)
    unverified = sorted(s for s in states if s in IMAGERY and not IMAGERY[s][3])
    out = [
        {"gate": "lineage", "passed": not bad, "detail": f"research-only or unknown: {', '.join(bad)}" if bad else "open data only"},
        {"gate": "test-complete", "passed": not partial, "detail": "partial test split (dry run)" if partial else f"{test_sum['sites']} test sites"},
        {"gate": "wape", "passed": test_sum["wape"] <= TARGET_WAPE, "detail": f"WAPE {test_sum['wape']:.2%} (target ≤ {TARGET_WAPE:.0%})"},
        {"gate": "bias", "passed": abs(test_sum["bias"]) <= TARGET_BIAS, "detail": f"bias {test_sum['bias']:+.2%} (target |bias| ≤ {TARGET_BIAS:.0%})"},
        *primary_gates(primary),
        {
            "gate": "baseline",
            "passed": paired is None or paired["interval"][1] <= margin,
            "detail": "no baseline given" if paired is None else f"paired |error| difference {paired['meanAbsErrorDifference']:+.2f} vehicles per site, 95 % up to {paired['interval'][1]:+.2f} (margin {margin:+.2f})",
        },
        gold_gate(gold, test_sites(), gold_labels.relabelled_test_sites()),
        {"gate": "no-app-sites", "passed": not app_sites, "detail": f"{len(app_sites)} app-harvested sites in training" if app_sites else "none"},
        {"gate": "licences-verified", "passed": not unverified, "detail": f"unverified imagery licences: {', '.join(unverified)}" if unverified else "all verified"},
    ]
    return apply_waivers(out, gold)


def audited_tiles(sites: set[str]) -> int:
    """Finished tiles of these sites that went through an audit (review.py --audit)."""
    return sum(bool(json.loads(f.read_text()).get("auditMerged")) for f in RAW.glob("*.json") if site_of(f) in sites)


def test_label_summary() -> dict:
    """How the test labels were made: counts per provenance method (gold.py adopt)."""
    prov = gold_labels.provenance()
    tests = test_sites()
    methods: dict[str, int] = defaultdict(int)
    for site in tests:
        methods[prov[site]["method"] if site in prov else "assisted (model proposals confirmed by a person)"] += 1
    return {"sites": len(tests), "methods": dict(sorted(methods.items())), "auditedTiles": audited_tiles(tests - set(prov))}


def pct(v: float) -> str:
    return f"{v * 100:.1f} %"


def bias_note(t: dict) -> str:
    lo, hi = t["intervals"]["bias"]
    if lo <= 0 <= hi:
        return f"- No clear count bias on the {t['sites']} headline sites ({t['bias'] * 100:+.1f} %, 95 % {lo * 100:+.1f} % to {hi * 100:+.1f} %); single sites can still be far off."
    word = "undercounts" if t["bias"] < 0 else "overcounts"
    return (
        f"- The model {word}: {t['bias'] * 100:+.1f} % on the {t['sites']} headline sites (95 % {lo * 100:+.1f} % to {hi * 100:+.1f} %). "
        "This does not average out over a portfolio. Model-assisted labels hide part of it, because they miss similar vehicles."
    )


def metric_table(t: dict) -> list[str]:
    iv = t["intervals"]
    return [
        f"| Metric ({t['sites']} sites, {t['vehicles']} vehicles) | Value | 95 % interval |",
        "|---|---|---|",
        f"| Pooled relative count error (WAPE) | {pct(t['wape'])} | {pct(iv['wape'][0])} – {pct(iv['wape'][1])} |",
        f"| Mean per-site relative error (MAPE) | {pct(t['mape'])} | {pct(iv['mape'][0])} – {pct(iv['mape'][1])} |",
        f"| Pooled count bias | {t['bias'] * 100:+.1f} % | {iv['bias'][0] * 100:+.1f} % – {iv['bias'][1] * 100:+.1f} % |",
        f"| Per-site MAE (vehicles) | {t['mae']:.1f} | {iv['mae'][0]:.1f} – {iv['mae'][1]:.1f} |",
        f"| Sites within 10 % | {pct(t['within10'])} | {pct(iv['within10'][0])} – {pct(iv['within10'][1])} |",
        "",
    ]


def render_card(r: dict, repo_id: str) -> str:
    t = r["test"]
    head = r["testPrimary"] or t
    others = r["testOther"]
    failed = [g for g in r["gates"] if not g["passed"] and not g.get("waived")]
    waived = [g for g in r["gates"] if g.get("waived")]
    lines = [
        "---",
        "license: agpl-3.0",
        "library_name: ultralytics",
        "pipeline_tag: object-detection",
        "base_model: Ultralytics/YOLO11",
        "base_model_relation: finetune",
        "language: [en]",
        "tags: [ultralytics, yolo11, obb, oriented-object-detection, onnx, aerial-imagery, orthophoto, remote-sensing, vehicle-detection, vehicle-counting, germany]",
        "model-index:",
        f"- name: {MODEL}-{r['version']}",
        "  results:",
        "  - task: {type: object-detection, name: Vehicle counting per site}",
        f"    dataset: {{name: German dealership orthophotos ({head['sites']} held-out test sites), type: dealership-orthophotos, split: test}}",
        "    metrics:",
        f"    - {{type: wape, name: Pooled relative count error (WAPE), value: {head['wape']}}}",
        f"    - {{type: mae, name: Per-site count MAE (vehicles), value: {head['mae']}}}",
        f"    - {{type: bias, name: Pooled count bias, value: {head['bias']}}}",
        "---",
        "",
        f"# Dealership vehicle detector {r['version']}",
        "",
    ]
    if failed:
        lines += ["> **Not a release:** these gates failed: " + "; ".join(f"{g['gate']} ({g['detail']})" for g in failed) + ".", ""]
    if waived:
        lines += ["> **Documented exception:** published although this gate failed: " + "; ".join(f"{g['gate']} ({g['detail']}). Reason: {g['waived']}" for g in waived) + ".", ""]
    lines += [
        "One-class oriented-box vehicle detector for nadir orthophotos at 0.10 m/px, used by the",
        "Dealership Risk Mapping app to count vehicles on car-dealership lots for hail-exposure screening.",
        "It is a screening tool: not a basis for engineering, legal or insurance decisions.",
        "",
        modification_notice(r["passport"]),
        "",
        "## Files",
        "",
        "| File | What | SHA-256 |",
        "|---|---|---|",
    ]
    for name, sha in r["files"].items():
        lines.append(f"| `{name}` | {FILE_ROLES.get(name, '')} | `{sha}` |")
    lines += [
        "",
        "`best.pt` is a PyTorch pickle (Ultralytics format); prefer the ONNX file if you do not need to fine-tune.",
        "",
        "## Usage",
        "",
        "```python",
        "from huggingface_hub import hf_hub_download",
        "from ultralytics import YOLO",
        "",
        f'model = YOLO(hf_hub_download("{repo_id}", "best.pt"))',
        f'results = model.predict("tile.jpg", imgsz=640, conf={r["conf"]})  # 640 px tiles at 0.10 m/px',
        "```",
        "",
        "Input must be resampled to 0.10 m/px. The app cuts larger images into overlapping 640 px windows",
        "and merges them with oriented-box NMS; `dealer_vehicles.json` describes the ONNX output layout.",
        "",
        "## Lineage",
        "",
        f"- Start weights: {r['passport']['parent']['name']} ({r['passport']['parent']['kind']}), SHA-256 `{r['passport']['parent'].get('sha256')}`",
        f"- Data sources through the whole lineage: {', '.join(SOURCES.get(s, {'name': s})['name'] for s in r['passport']['lineageSources'])}",
        f"- Label snapshot `{(r['passport'].get('dataset') or {}).get('labelSnapshot')}`, code commit `{(r['passport'].get('code') or {}).get('commit')}`",
        f"- Training: {r['trainSummary']}",
        "",
        "## Training data",
        "",
        f"- {r['trainSites']} dealership sites from an OpenStreetMap list, spread over German federal states, at least 400 m apart, nine 64 m tiles each.",
        "- Open state orthophotos, rendered at 0.10 m/px (native 0.10 m in NRW and Bremen, 0.20 m elsewhere); sharp tiles also as degraded copies.",
        "- One class (`vehicle`). Labels by one annotator, who confirmed or corrected model suggestions; an independent second model",
        "  and a blind gold check measure how much that anchors the labels (see Evaluation).",
        "",
        "## Evaluation",
        "",
        f"Held-out test sites: {t['sites']} sites, {t['vehicles']} vehicles, never used for training, checkpoint or threshold choice.",
        f"Scored through the app's own pipeline (mosaic of the site, overlapping windows, oriented NMS) at base confidence {r['conf']},",
        "which was chosen on the validation sites. Intervals: 95 %, bootstrap over sites (BCa); within-10 %: exact Clopper–Pearson.",
        f"The test ledger holds {r['testLooks']} scoring run(s) on the test sites; this model was scored in a single release run (sites and tiles).",
        "",
    ]
    if r["testPrimary"]:
        lines += [
            f"**Headline result: {head['sites']} gold sites.** They are a random sample of the test sites, stratified by state and lot size, and their labels are the best we have:",
            "labelled blind by one person and then reconciled with the earlier, model-assisted labels. The two passes are not independent.",
            "",
            *metric_table(head),
        ]
        if others:
            lines += [
                f"**The other {others['sites']} test sites** have model-assisted labels, whose measured error is given under label quality below. Read these numbers as secondary:",
                "",
                *metric_table(others),
            ]
        lines += [f"**All {t['sites']} test sites** (mixed label quality):", ""]
    lines += [
        *metric_table(t),
        f"Per-site relative error on the {head['sites']} headline sites: median {pct(head['relMedian'])}, 80th percentile {pct(head['relP80'])}, 95th percentile {pct(head['relP95'])}, maximum {pct(head['relMax'])}",
        f"(all {t['sites']} sites: {pct(t['relMedian'])}, {pct(t['relP80'])}, {pct(t['relP95'])}, {pct(t['relMax'])}).",
        f"Use ±{pct(head['relP80'])} (80 %) and ±{pct(head['relP95'])} (95 %) as a rough prediction interval for one site's count.",
        "",
    ]
    if r.get("scoredAs"):
        lines += [f"The files in `eval/` name this model by its working title `{r['scoredAs']}`.", ""]
    if r.get("tileQuality"):
        q = r["tileQuality"]
        lines += [f"Detection quality on the test tiles (probIoU 0.5): precision {pct(q['precision'])}, recall {pct(q['recall'])}.", ""]
    if r.get("paired"):
        pr = r["paired"]
        lines += [
            f"Against the baseline ({r['baselineName']}, same sites, paired): mean |error| difference {pr['meanAbsErrorDifference']:+.2f} vehicles per site",
            f"(95 % {pr['interval'][0]:+.2f} to {pr['interval'][1]:+.2f}, sign-flip p = {pr['pSignFlip']}). Negative means this model counts better.",
            "",
        ]
    if r.get("gold"):
        g = r["gold"]["assistedVsGold"]
        adj = r["gold"].get("adjudication")
        if adj and not adj.get("independent", True):
            how = (
                "labelled blind by one person and then reconciled with the assisted labels box by box "
                "(not an independent second pass: vehicles both missed are not counted)"
            )
        elif adj:
            how = f"labelled blind by two people ({adj['a']}, {adj['b']}) and adjudicated"
        else:
            how = f"labelled blind ({r['gold']['gold']})"
        tl = r["testLabels"]
        lines += [
            f"Label quality: on {g['sites']} test sites {how}, the assisted test labels missed {pct(g['missRate'])}",
            f"of the vehicles and had a count bias of {g['countBias'] * 100:+.1f} % (95 % {g['countBiasInterval'][0] * 100:+.1f} % to {g['countBiasInterval'][1] * 100:+.1f} %).",
            "Our own limit for both is 1 %. Labels used for scoring: " + "; ".join(f"{n} sites: {m}" for m, n in tl["methods"].items()) + ".",
        ]
        if tl.get("auditedTiles"):
            lines.append(f"On {tl['auditedTiles']} tiles of the assisted sites a person also checked vehicles that a public model proposed as missing, before the model was scored.")
        lines += ["Vehicles every pass missed are missing from all labels.", ""]
    lines += ["### By stratum", "", "| Stratum | Sites | Vehicles | WAPE | Bias |", "|---|---|---|---|---|"]
    for name, groups in r["strata"].items():
        for key, row in groups.items():
            lines.append(f"| {name}: {key} | {row['sites']} | {row['vehicles']} | {pct(row['wape'])} | {row['bias'] * 100:+.1f} % |")
    lines += [
        "",
        "Strata with few sites are anecdotes, not estimates.",
        "",
        "## Limitations and out-of-scope use",
        "",
        "- Germany only, state orthophotos of particular flight years and seasons; other sensors (satellite, Esri World Imagery) are not evaluated.",
        "- Sites are a convenience sample from OpenStreetMap; every state in the test set also appears in training, so this is in-distribution error.",
        "- Known failure modes: large vehicles (vans, trucks, buses), vehicles cut by the image edge, yellow vans, rows of rooftop solar panels,",
        "  burned-in attribution text of some services. Vehicles under roofs, carports or trees are not counted.",
        bias_note(head),
        "- Not for tracking people or vehicles, not for engineering, legal or insurance decisions.",
        "",
        "## Licence and attribution",
        "",
        "- Weights: AGPL-3.0 (Ultralytics YOLO, fine-tuned). The app that uses them is AGPL-3.0 too.",
        "- Start weights were pretrained by Ultralytics on DOTA v1, whose images and annotations are for academic use only.",
        "  Ultralytics reads that restriction as binding the dataset, not trained weights; that reading is not settled. Not legal advice.",
        "- Training imagery: see `NOTICE` for the attribution each state requires. Site list © OpenStreetMap contributors, ODbL 1.0.",
        "",
        "## Citation",
        "",
        "See `CITATION.cff`.",
        "",
    ]
    return "\n".join(lines)


FILE_ROLES = {
    f"{MODEL}.onnx": "ONNX model (opset 17), what the app runs",
    f"{MODEL}.json": "app manifest: output layout, classes, resolution, base confidence",
    "best.pt": "Ultralytics checkpoint (pickle)",
    "args.yaml": "training arguments",
    "passport.json": "lineage: start weights, data sources, label snapshot, code commit, environment",
    "eval/app-val.json": "validation sweep through the app pipeline",
    "eval/app-test.json": "test score through the app pipeline",
    "eval/baseline-test.json": "baseline on the same test sites",
    "eval/ultralytics-test.json": "tile-level precision and recall on test",
    "eval/report.json": "everything above plus the gates",
    "LICENSE": "AGPL-3.0",
    "NOTICE": "attribution of every data source",
    "CITATION.cff": "how to cite",
}


def notice(states: set[str]) -> str:
    years = fetch_years()
    lines = [
        "Attribution",
        "",
        "Model weights: modified (fine-tuned) from Ultralytics YOLO11 OBB (AGPL-3.0), pretrained on DOTA v1 (academic use only).",
        "Date and start weights of the modification: see README.md and passport.json. Not an official Ultralytics model.",
        "Site list: © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).",
        "",
        "Training imagery (resampled to 0.10 m/px, some tiles degraded on purpose):",
    ]
    for s in sorted(states):
        if s in IMAGERY:
            lic, _, url, verified = IMAGERY[s]
            lines.append(f"- {s}: {attribution(s, years.get(s))} — {lic}, {url}{'' if verified else ' (licence to be confirmed)'}")
    return "\n".join(lines) + "\n"


def citation(version: str, repo_id: str) -> str:
    return (
        "cff-version: 1.2.0\n"
        "message: If you use this model, please cite it as below.\n"
        f'title: "Dealership vehicle detector {version}"\n'
        "type: software\n"
        "license: AGPL-3.0\n"
        f"version: {version}\n"
        f"date-released: {dt.date.today().isoformat()}\n"
        f"repository-artifact: https://huggingface.co/{repo_id}\n"
        "authors:\n"
        "  - name: Dealership Risk Mapping contributors\n"
    )


def rename_version(hub: Path, report: dict, version: str) -> None:
    """Gives a scored candidate its public version number: manifest and report. The raw
    evaluation files keep the name they were scored under, and the card says so."""
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{0,40}", version):
        raise SystemExit(f"invalid version {version!r}")
    report.setdefault("scoredAs", report["version"])
    report["version"] = version
    path = hub / f"{MODEL}.json"
    path.write_text(json.dumps({**json.loads(path.read_text()), "version": version}, indent=2) + "\n")


def modification_notice(p: dict) -> str:
    """What was changed, from what, and when (AGPL-3.0, section 5a)."""
    parent = p["parent"]["name"].removesuffix(".pt")
    return f"Modified version of Ultralytics `{parent}`: fine-tuned on German dealership orthophotos on {p['created'][:10]}. Not an official Ultralytics model."


def write_hub_texts(hub: Path, report: dict, repo_id: str) -> None:
    """Citation, report, card and checksums of the Hub folder. Uses the stored scores only."""
    (hub / "CITATION.cff").write_text(citation(report["version"], repo_id))
    for name in ("README.md", "SHA256SUMS", "eval/report.json"):
        (hub / name).unlink(missing_ok=True)
    report.pop("files", None)
    files = {str(f.relative_to(hub)): sha256_file(f) for f in sorted(hub.rglob("*")) if f.is_file()}
    report["files"] = {k: v for k, v in files.items() if k in FILE_ROLES}
    write_json_atomic(hub / "eval" / "report.json", report, indent=1)
    report["files"]["eval/report.json"] = sha256_file(hub / "eval" / "report.json")
    card = render_card(report, repo_id)
    (hub / "README.md").write_text(scrub.add_readme_note(card, report["scrubbed"]) if report.get("scrubbed") else card)
    scrub.write_sums(hub)


# --- main -------------------------------------------------------------------------------


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("run")
    ap.add_argument("--baseline", help="ONNX of the model to beat (default: the release the app pins, if found in export/)")
    ap.add_argument("--margin", type=float, default=1.0, help="vehicles per site the candidate may be worse than the baseline (upper 95 % bound)")
    ap.add_argument("--partial-test", action="store_true", help="dry run on the finished test sites; never publishable")
    ap.add_argument("--repo-id", default="<owner>/dealer-vehicles-obb", help="Hugging Face repo id written into the card")
    ap.add_argument("--version", help="default: <date>-<run>")
    ap.add_argument("--render-only", action="store_true", help="rewrite card, notice, citation and checksums of the scored --version (e.g. new --repo-id); scores nothing")
    ap.add_argument("--rename", metavar="VERSION", help="with --render-only: give the candidate this public version (folder, manifest, report, card)")
    args = ap.parse_args()

    if args.rename and not args.render_only:
        ap.error("--rename needs --render-only")
    if args.render_only:
        out = CANDIDATES / (args.version or "")
        if not args.version or not (out / "report.json").exists():
            ap.error("--render-only needs the --version of a scored candidate")
        # The Hub copy, not out/report.json: its local paths are gone and it names the scored hashes.
        report = json.loads((out / "hub" / "eval" / "report.json").read_text())
        if report["run"] != args.run:
            ap.error(f"{args.version} was made from {report['run']}")
        # The states the notice already names: the dataset on disk may have changed since.
        named = set(re.findall(r"^- ([A-Z]{2}): ", (out / "hub" / "NOTICE").read_text(), re.M))
        (out / "hub" / "NOTICE").write_text(notice(named))
        if args.rename and args.rename != args.version:
            target = CANDIDATES / args.rename
            if target.exists():
                ap.error(f"{target} exists")
            rename_version(out / "hub", report, args.rename)
            out = out.rename(target)
        write_hub_texts(out / "hub", report, args.repo_id)
        (out / "hub-bundle.tar.gz").unlink(missing_ok=True)  # packed from the old texts
        print(f"card rewritten → {out / 'hub'}; bundle it again")
        return

    p = passport.load(args.run)
    if p is None:
        raise SystemExit(f"{args.run} has no passport — train it with train.py, or `passport.py backfill {args.run}` if you know its lineage")
    weights = RUNS / args.run / "weights" / "best.pt"
    version = args.version or f"{dt.date.today().isoformat()}-{args.run}"
    out = CANDIDATES / version
    if out.exists():
        raise SystemExit(f"{out} exists — a candidate is exported and scored once; train a new run or pick a new --version for a new candidate")
    present = {site_of(x) for x in (DATA / "dataset" / "images" / "test").glob("*.jpg")}
    have, missing = test_ledger.finished_test_sites(present)
    if not test_sites():
        raise SystemExit("no data/test_sites.txt — there is nothing held out to score on")
    if missing and not args.partial_test:
        raise SystemExit(f"{len(missing)} of {len(have) + len(missing)} test sites are not in the dataset (unfinished, or make_dataset.py not run): finish them, or --partial-test for a dry run")

    if not primary_sites(have) and not args.partial_test:
        raise SystemExit("no reconciled gold sites among the test sites (gold.py adopt): the headline result needs them, and test is scored only once")

    app_dir, eval_dir, hub = out / "app", out / "eval", out / "hub"
    subprocess.run([sys.executable, str(ROOT / "export.py"), "--weights", str(weights), "--version", version, "--out-dir", str(app_dir)], check=True, cwd=ROOT)
    onnx = app_dir / f"{MODEL}.onnx"
    onnx_sha = sha256_file(onnx)
    if test_ledger.looks(onnx_sha, "release-candidate"):
        raise SystemExit("this ONNX file was scored on test as a release candidate before")

    val = app_benchmark(onnx, "val", eval_dir / "app-val.json", None, args.run)
    conf, val_rows = choose_threshold(val)
    manifest_path = app_dir / f"{MODEL}.json"
    manifest = json.loads(manifest_path.read_text())
    manifest["defaultConfidence"] = conf
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"base confidence {conf} (validation: lowest |bias| within {FLAT_OPTIMUM - 1:.0%} of the best WAPE)")

    test = app_benchmark(onnx, "test", eval_dir / "app-test.json", [conf], args.run)
    test_ledger.record(sha256=onnx_sha, weights=str(onnx), purpose="release-candidate", sites=test["mosaic"]["sites"], partial=bool(missing), pipeline="app-mosaic", extra={"version": version})
    expected, predicted = per_site(test, conf)
    sites = sorted(expected)
    test_sum = stats.summary(expected, predicted, sites)

    # Tile-level precision/recall of the same weights on test (Ultralytics), for the card.
    tile_quality = None
    pr_json = eval_dir / "ultralytics-test.json"
    res = subprocess.run(
        [sys.executable, str(ROOT / "evaluate.py"), "--weights", str(weights), "--split", "test", "--sweep", "--thresholds", f"{conf:g}", "--no-map", "--purpose", "release-candidate-tiles", "--json", str(pr_json), *(["--partial-test"] if missing else [])],
        cwd=ROOT, stdout=subprocess.DEVNULL,
    )
    if res.returncode == 0 and pr_json.exists():
        row = json.loads(pr_json.read_text())["thresholds"][0]
        tile_quality = {"precision": row["precision"], "recall": row["recall"], "f1": row["f1"]}

    paired = baseline_name = None
    baseline = Path(args.baseline) if args.baseline else default_baseline()
    if baseline and baseline.exists():
        bman = json.loads(baseline.with_suffix(".json").read_text())
        bconf = float(bman.get("defaultConfidence") or 0.3)
        bjson = app_benchmark(baseline, "test", eval_dir / "baseline-test.json", [bconf], "baseline")
        test_ledger.record(sha256=sha256_file(baseline), weights=str(baseline), purpose="baseline", sites=bjson["mosaic"]["sites"], partial=bool(missing), pipeline="app-mosaic")
        bexp, bpred = per_site(bjson, bconf)
        common_sites = sorted(set(sites) & set(bexp))
        paired = stats.paired_difference(expected, predicted, bpred, common_sites)
        baseline_name = f"{bman.get('version')} at {bconf}"

    states = {s.split("-", 1)[0] for s in training_sites()}
    primary_ids = primary_sites(set(expected))
    primary = subset_summary(expected, predicted, primary_ids)
    gate_rows = gates(p, test_sum, primary, bool(missing), paired, args.margin, states)
    gold_file = DATA / "gold" / "report.json"
    t = p.get("train") or {}
    report = {
        "version": version,
        "run": args.run,
        "date": dt.datetime.now().isoformat(timespec="seconds"),
        "conf": conf,
        "validation": val_rows,
        "test": test_sum,
        "testPrimary": primary,
        "testOther": subset_summary(expected, predicted, set(expected) - primary_ids) if primary else None,
        "testPartial": bool(missing),
        "testLooks": len(test_ledger.entries()),
        "tileQuality": tile_quality,
        "strata": strata(expected, predicted),
        "paired": paired,
        "baselineName": baseline_name,
        "gold": json.loads(gold_file.read_text()) if gold_file.exists() else None,
        "testLabels": test_label_summary(),
        "gates": gate_rows,
        "publishable": publishable(gate_rows),
        "passport": p,
        "trainSites": len(training_sites()),
        "trainSummary": f"recipe {t.get('recipe', 'unknown')}, {t.get('epochs', '?')} epochs, seed {t.get('seed', '?')}, imgsz {t.get('imgsz', '?')}, device {t.get('device', '?')}",
    }

    # The Hub folder.
    hub.mkdir(parents=True)
    (hub / "eval").mkdir()
    shutil.copy2(onnx, hub / f"{MODEL}.onnx")
    shutil.copy2(manifest_path, hub / f"{MODEL}.json")
    shutil.copy2(weights, hub / "best.pt")
    if (RUNS / args.run / "args.yaml").exists():
        shutil.copy2(RUNS / args.run / "args.yaml", hub / "args.yaml")
    shutil.copy2(passport.path_of(args.run), hub / "passport.json")
    for f in eval_dir.glob("*.json"):
        shutil.copy2(f, hub / "eval" / f.name)
    shutil.copy2(ROOT.parent / "LICENSE", hub / "LICENSE")
    (hub / "NOTICE").write_text(notice(states))
    write_hub_texts(hub, report, args.repo_id)
    scrub.scrub_hub(hub)  # local paths out of the metadata; the scored weights stay the same
    scrub.write_sums(hub)
    write_json_atomic(out / "report.json", report, indent=1)

    print(f"\ntest ({test_sum['sites']} sites, {test_sum['vehicles']} vehicles, conf {conf}): WAPE {test_sum['wape']:.2%} "
          f"(95 % {test_sum['intervals']['wape'][0]:.2%}–{test_sum['intervals']['wape'][1]:.2%}), bias {test_sum['bias']:+.2%}, MAE {test_sum['mae']:.1f}")
    if paired:
        print(f"vs baseline {baseline_name}: {paired['meanAbsErrorDifference']:+.2f} vehicles/site (95 % {paired['interval'][0]:+.2f} … {paired['interval'][1]:+.2f})")
    for g in gate_rows:
        print(f"  {'PASS' if g['passed'] else 'EXC ' if g.get('waived') else 'FAIL'}  {g['gate']:18} {g['detail']}")
    print(f"→ {out}")
    if not report["publishable"]:
        sys.exit(1)
    tag = f"model-{MODEL.replace('_', '-')}-{version}"
    print("publishable. Next steps (each one is public and cannot be taken back — check the tag first):")
    print(f"  python hub_publish.py verify {hub}")
    print(f"  python hub_publish.py bundle {hub}            # → {out / 'hub-bundle.tar.gz'}")
    print(f"  git ls-remote --tags origin refs/tags/{tag}   # must print nothing")
    print(f'  gh release create {tag} "{hub / (MODEL + ".onnx")}" "{hub / (MODEL + ".json")}" "{out / "hub-bundle.tar.gz"}" --target "$(git rev-parse origin/main)" --latest=false')
    print(f"  then run the 'Publish model to Hugging Face' workflow with tag {tag}, and pin the release in desktop-app/src/shared/model-release.json")


def default_baseline() -> Path | None:
    """The ONNX of the release the app pins, if its folder is in export/."""
    try:
        tag = json.loads(RELEASE_PIN.read_text())["tag"]
    except (FileNotFoundError, KeyError, ValueError):
        return None
    path = EXPORT / f"release-{tag}" / f"{MODEL}.onnx"
    return path if path.exists() else None


if __name__ == "__main__":
    main()
