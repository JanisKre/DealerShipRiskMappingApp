"""From a trained run to a release candidate: export once, choose on val, score once on test, gate.

    python release_candidate.py cand-2026-12-s1                       # full check → export/candidates/<version>/
    python release_candidate.py cand-2026-12-s1 --baseline export/release-model-dealer-vehicles-2026-11-19-round-02/dealer_vehicles.onnx
    python release_candidate.py cand-2027-01-s0 --sealed --version 2027-01-15    # the sealed test set (sealed_release.py)
    python release_candidate.py cand-2026-12-s1 --partial-test        # dry run while test sites are open (never publishable)

Steps (docs/detection-benchmark.md, "Evaluation protocol (2026-12)"):

1. The run needs a passport (passport.py): its lineage decides what may be published.
2. Export once into export/candidates/<version>/app (immutable: an existing folder
   is refused, so a candidate cannot be re-exported and re-scored until it passes).
3. Validation: the app's own mosaic pipeline (`npm run benchmark:detection`,
   split val) at every threshold; the base confidence is the threshold with the
   lowest |bias| among those within 5 % of the lowest WAPE. Written into the manifest.
4. Test, once: the same pipeline on the test sites at that one threshold. Refused
   while test sites are open (unless --partial-test) and when these weights were
   scored on test before (test ledger): it is best.pt that counts, since every export
   of the same weights gives an ONNX file with another hash. The baseline (default: the model the app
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
from app_benchmark import FLAT_OPTIMUM, app_benchmark, choose_threshold, per_site
from common import DATA, EXPORT, RAW, ROOT, RUNS, is_app_site, native_gsd, sha256_file, site_of, test_sites, write_json_atomic
from licences import IMAGERY, SOURCES, attribution, private, research_only

CANDIDATES = EXPORT / "candidates"
MODEL = "dealer_vehicles"
TARGET_WAPE = 0.10
TARGET_BIAS = 0.05
# Fixed on 2026-12-22, before any candidate was scored on test (docs/detection-benchmark.md,
# "Analysis fixed before scoring"): this gate may fail without blocking publication, but only
# with a measured label error, and the report and the card must show the failure.
WAIVERS = {"gold-labels": "the label error was measured on the gold sites and is published with the results; the owner accepts it for a screening model"}
RELEASE_PIN = ROOT.parent / "desktop-app" / "src" / "shared" / "model-release.json"


# --- strata, gates, card ----------------------------------------------------------------


LINEAGE_OK = "no source classed research-only or unknown (DOTA pretraining of the start weights: see the card)"


def exact_strata(stored: dict, expected: dict[str, int], predicted: dict[str, int]) -> dict:
    """The stored strata with WAPE and bias at full precision where the groups can be rebuilt
    from the site names and counts, so the card rounds once."""
    sizes = sorted(expected.values())
    cuts = (stats.quantile(sizes, 1 / 3), stats.quantile(sizes, 2 / 3))
    keys = {
        "state": lambda s: s.split("-", 1)[0],
        "lotSize": lambda s: "small" if expected[s] <= cuts[0] else "medium" if expected[s] <= cuts[1] else "large",
    }
    out = {name: dict(rows) for name, rows in stored.items()}
    for name, key in keys.items():
        for group, row in stored.get(name, {}).items():
            sites = [s for s in expected if key(s) == group]
            if len(sites) == row["sites"] and sum(expected[s] for s in sites) == row["vehicles"]:
                m = stats.metrics([(expected[s], predicted[s]) for s in sites])
                out[name][group] = {**row, "wape": m["wape"], "bias": m["bias"]}
    return out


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


def origin_gates(p: dict, states: set[str]) -> list[dict]:
    """What the weights come from: lineage, sites from the app, image licences."""
    lineage = p["lineageSources"]
    bad = research_only(lineage) + [s for s in lineage if s == "unknown-ancestry"]
    # The passport says what the weights and their ancestors saw; the dataset on disk may
    # have been rebuilt since, so it can only add to that.
    app_sites = sorted(s for s in training_sites() if is_app_site(s))
    from_app = private(lineage)
    unverified = sorted(s for s in states if s in IMAGERY and not IMAGERY[s][3])
    return [
        {"gate": "lineage", "passed": not bad, "detail": f"research-only or unknown: {', '.join(bad)}" if bad else LINEAGE_OK},
        {
            "gate": "no-app-sites",
            "passed": not app_sites and not from_app,
            "detail": "the weights or their ancestors were trained on sites from the app" if from_app else f"{len(app_sites)} app-harvested sites in training" if app_sites else "none",
        },
        {"gate": "licences-verified", "passed": not unverified, "detail": f"unverified imagery licences: {', '.join(unverified)}" if unverified else "all verified"},
    ]


def gates(p: dict, test_sum: dict, primary: dict | None, partial: bool, paired: dict | None, margin: float, states: set[str]) -> list[dict]:
    lineage_gate, *other_origin = origin_gates(p, states)
    gold = None
    gold_file = DATA / "gold" / "report.json"
    if gold_file.exists():
        gold = json.loads(gold_file.read_text())
    out = [
        lineage_gate,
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
        *other_origin,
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
        return f"- No clear count bias on {t['sites']} test sites ({t['bias'] * 100:+.1f} %, 95 % {lo * 100:+.1f} % to {hi * 100:+.1f} %); single sites can still be far off."
    word = "undercounts" if t["bias"] < 0 else "overcounts"
    return f"- The model {word}, and this does not average out over many lots. Model-assisted labels hide part of it, probably because they miss similar vehicles."


APP_REPO = "https://github.com/JanisKre/DealerShipRiskMappingApp"

COUNT_SNIPPET = '''import hashlib
from pathlib import Path

import numpy as np
from huggingface_hub import hf_hub_download
from PIL import Image
from ultralytics import YOLO

path = hf_hub_download("{repo}", "{onnx}"){check}
model = YOLO(path, task="obb")
image = {image}

STEP, PAD = 448, 96  # 640 px window = 448 px core + 96 px margin on each side
rgb = np.asarray(Image.open(image).convert("RGB"))
h, w = rgb.shape[:2]
bgr = np.pad(rgb[..., ::-1], ((PAD, PAD + STEP), (PAD, PAD + STEP), (0, 0)), constant_values=114)

count = 0
for y in range(0, h, STEP):
    for x in range(0, w, STEP):
        window = np.ascontiguousarray(bgr[y:y + 640, x:x + 640])
        r = model.predict(window, imgsz=640, conf={conf}, verbose=False)[0]
        centre = r.obb.xywhr[:, :2]
        count += int(((centre >= PAD) & (centre < PAD + STEP)).all(1).sum())

print(count)'''


def signed(x: float) -> str:
    text = f"{x * 100:+.1f} %"
    return "0.0 %" if text in ("+0.0 %", "-0.0 %") else text


def results_table(groups: list[tuple[str, dict]]) -> list[str]:
    """One row per metric, one column per group of sites; brackets are 95 % intervals."""
    def rng(t: dict, key: str, f) -> str:
        lo, hi = t["intervals"][key]
        return f"({f(lo).removesuffix(' %')} to {f(hi).removesuffix(' %')})"

    rows = [
        ("Vehicles", lambda t: str(t["vehicles"])),
        ("Total count error (WAPE)", lambda t: f"{pct(t['wape'])} {rng(t, 'wape', pct)}"),
        ("Count bias", lambda t: f"{signed(t['bias'])} {rng(t, 'bias', signed)}"),
        ("Average error per site (MAE), vehicles", lambda t: f"{t['mae']:.2f} ({t['intervals']['mae'][0]:.1f} to {t['intervals']['mae'][1]:.1f})"),
        ("Average relative error per site (MAPE)", lambda t: f"{pct(t['mape'])} {rng(t, 'mape', pct)}"),
        ("Sites within 10 % of the label count", lambda t: f"{round(t['within10'] * t['sites'])} of {t['sites']}"),
    ]
    out = ["| | " + " | ".join(name for name, _ in groups) + " |", "|---|" + "---|" * len(groups)]
    return out + [f"| {label} | " + " | ".join(f(t) for _, t in groups) + " |" for label, f in rows] + [""]


def add_comparisons(hub: Path, report: dict) -> None:
    """Splits the stored scores by label quality: this model against the baseline, and tile
    precision and recall on the relabelled sites. Reads the files in eval/, scores nothing."""
    paths = [hub / "eval" / n for n in ("app-test.json", "baseline-test.json", "ultralytics-test.json")]
    primary = set((((report.get("gold") or {}).get("assistedVsGold")) or {}).get("perSite") or {})
    if not primary or not report.get("testPrimary") or not all(p.exists() for p in paths):
        return
    app, base, tiles = (json.loads(p.read_text()) for p in paths)
    expected, predicted = per_site(app, report["conf"])
    base_expected, base_predicted = per_site(base, base["thresholds"][0]["conf"])
    if expected != base_expected:
        raise SystemExit("this model and the baseline were scored against different labels")
    primary &= set(expected)
    groups = {"primary": primary, "other": set(expected) - primary, "all": set(expected)}
    report["comparison"] = {
        name: {"paired": stats.paired_difference(expected, predicted, base_predicted, sorted(ids)), "baseline": subset_summary(expected, base_predicted, ids)}
        for name, ids in groups.items() if ids
    }
    report["tileQualityPrimary"] = tile_quality_of(tiles, report["conf"], primary)
    report["strata"] = exact_strata(report.get("strata") or {}, expected, predicted)
    for g in report.get("gates", []):
        if g["gate"] == "lineage" and g["detail"] == "open data only":  # wording of earlier reports
            g["detail"] = LINEAGE_OK


def comparison_lines(r: dict) -> list[str]:
    c = r.get("comparison")
    if not c:
        return []
    names = {"primary": "{} best-labelled sites", "other": "Other {} sites", "all": "All {} sites"}
    own = {"primary": r["testPrimary"], "other": r["testOther"], "all": r["test"]}
    certain = [d for d in (row["paired"]["interval"] for row in c.values()) if d[0] > 0 or d[1] < 0]
    lines = [
        "### Comparison with the previous model",
        "",
        *([] if certain else ["This model has not been shown to count better than its predecessor.", ""]),
        f"Same sites, same pipeline, against `{r['baselineName'].split(' at ')[0]}`:",
        "",
        "| Sites | WAPE: this / previous | Bias: this / previous | Difference in error, vehicles per site (95 %) |",
        "|---|---|---|---|",
    ]
    for key, row in c.items():
        a, b, d = own[key], row["baseline"], row["paired"]
        lines.append(f"| {names[key].format(a['sites'])} | {pct(a['wape'])} / {pct(b['wape'])} | {signed(a['bias'])} / {signed(b['bias'])} | {d['meanAbsErrorDifference']:+.2f} ({d['interval'][0]:+.2f} to {d['interval'][1]:+.2f}) |")
    lines += [
        "",
        "The difference is this model's average count error per site minus the previous model's, with a percentile bootstrap interval;"
        " negative means this model has the smaller error." + ("" if certain else " All intervals include zero: no difference is shown."),
        "",
    ]
    if "primary" in c and c["primary"]["paired"]["interval"][1] > 0:
        text = f"On the {own['primary']['sites']} best-labelled sites alone, a disadvantage of up to {c['primary']['paired']['interval'][1]:.1f} vehicles per site cannot be excluded"
        lo, hi = c["primary"]["baseline"]["intervals"]["bias"]
        mine = own["primary"]["intervals"]["bias"]
        if lo <= 0 <= hi and not mine[0] <= 0 <= mine[1]:
            text += f", and the previous model shows no clear count bias there ({signed(c['primary']['baseline']['bias'])})"
        lines += [text + ".", ""]
    if r.get("whyPublished"):
        lines += [r["whyPublished"], ""]
    return lines


def start_weights_lines(r: dict) -> list[str]:
    """This model against its unchanged start weights, from the card notes: the scores are
    documented in docs/detection-benchmark.md, not in a file of the Hub folder."""
    sw = r.get("startWeights")
    if not sw:
        return []
    groups = [("the {} best-labelled sites", r["testPrimary"], sw.get("primary")), ("all {} sites", r["test"], sw.get("all"))]
    drops = [f"from {pct(before['wape'])} to {pct(after['wape'])} on {name.format(after['sites'])}" for name, after, before in groups if after and before]
    return [
        "### Comparison with the start weights",
        "",
        f"Fine-tuning lowered the WAPE {' and '.join(drops)}. The unchanged `{r['passport']['parent']['name'].removesuffix('.pt')}` ran through the same pipeline at the",
        f"resolution and confidence that suited it best on the validation sites ({sw['gsdM']:g} m per pixel, {sw['conf']:.2f}). Its counts per site were not kept, so there is",
        f"no interval, and model-assisted labels may lean towards our models. Method: [benchmark notes]({APP_REPO}/blob/main/docs/detection-benchmark.md#before-and-after-fine-tuning-2026-12-22).",
        "",
    ]


def label_quality_lines(r: dict, waived: list[dict]) -> list[str]:
    if not r.get("gold"):
        return []
    g, tl = r["gold"]["assistedVsGold"], r["testLabels"]
    adj = r["gold"].get("adjudication")
    if adj and not adj.get("independent", True):
        how = "We relabelled {n} test sites blind and reconciled the result with the original, model-assisted labels."
    elif adj:
        how = "Two people relabelled {n} test sites blind, and their labels were reconciled."
    else:
        how = "We relabelled {n} test sites blind."
    start = "**Documented exception:** this release fails one of our own release checks, which allows test labels an error of 1 %. " if waived else ""
    text = start + how.format(n=g["sites"]) + (
        f" The original labels had failed to match {pct(g['missRate'])} of the vehicles, with a count bias of {signed(g['countBias'])}"
        f" (95 % {signed(g['countBiasInterval'][0])} to {signed(g['countBiasInterval'][1])})."
    )
    if g.get("absentRate"):
        text += f" At least {pct(g['absentRate'])} of the vehicles had no label at all; most of the rest had a box that did not overlap enough."
    lines = ["### Label quality", "", text, ""]
    if r["testOther"]:
        lines += [
            f"The {g['sites']} relabelled sites use the corrected labels and give the headline result. The other {r['testOther']['sites']} keep model-assisted labels,",
            "so their lower error should not be quoted alone." + (f" On {tl['auditedTiles']} of their tiles a person also checked vehicles that a public model proposed as missing, before this model was scored." if tl.get("auditedTiles") else ""),
            "",
        ]
    return lines + ["One person did all the labelling. Vehicles missed in every pass are missing from all labels.", ""]


def model_index(r: dict, head: dict) -> list[str]:
    """The results for the Hub's sidebar, which shows bare numbers: units and direction go into the names."""
    dataset = f"    dataset: {{name: German dealership orthophotos ({head['sites']} held-out test sites), type: dealership-orthophotos, split: test}}"
    lines = [
        "model-index:",
        f"- name: {MODEL}-{r['version']}",
        "  results:",
        "  - task: {type: object-detection, name: Vehicle counting per site}",
        dataset,
        "    metrics:",
        f"    - {{type: wape, name: 'Count error (WAPE) in %, lower is better', value: {head['wape'] * 100:.1f}}}",
        f"    - {{type: bias, name: 'Count bias in %, 0 is best', value: {head['bias'] * 100:.1f}}}",
        f"    - {{type: mae, name: 'Vehicles off per site, lower is better', value: {head['mae']}}}",
    ]
    q = r.get("tileQualityPrimary") or (None if r["testPrimary"] else r.get("tileQuality"))
    if q:
        lines += [
            "  - task: {type: object-detection, name: Vehicle detection on single image tiles}",
            dataset,
            "    metrics:",
            f"    - {{type: precision, name: 'Precision in %, higher is better', value: {q['precision'] * 100:.1f}}}",
            f"    - {{type: recall, name: 'Recall in %, higher is better', value: {q['recall'] * 100:.1f}}}",
        ]
    return lines


def glance_table(r: dict, head: dict) -> list[str]:
    start = (r.get("startWeights") or {}).get("primary" if r["testPrimary"] else "all")
    rows = [
        ("Total count error (WAPE)", f"**{pct(head['wape'])}**", f"{pct(head['intervals']['wape'][0])} to {pct(head['intervals']['wape'][1])}", start and pct(start["wape"])),
        ("Count bias", f"**{signed(head['bias'])}**", f"{signed(head['intervals']['bias'][0])} to {signed(head['intervals']['bias'][1])}", start and signed(start["bias"])),
        ("Sites within 10 % of the label count", f"**{round(head['within10'] * head['sites'])} of {head['sites']}**", "", "–"),
    ]
    names = ["Metric", "This model", "95 % interval", *(["Before fine-tuning"] if start else [])]
    return ["| " + " | ".join(names) + " |", "|---" * len(names) + "|", *("| " + " | ".join(row[: len(names)]) + " |" for row in rows)]


def details_table(r: dict) -> list[str]:
    size = r.get("fileSizes") or {}
    mb = lambda name: f" ({size[name] / 1e6:.0f} MB)" if name in size else ""  # noqa: E731
    images = (r["passport"].get("dataset") or {}).get("trainImages")
    rows = [
        ("Architecture", "YOLO11s-OBB, fine-tuned"),
        ("Class", "`vehicle`"),
        ("Input", "640 × 640 px, 8-bit RGB, at 0.10 m per pixel"),
        ("Confidence threshold", f"{r['conf']}, chosen on the validation sites"),
        ("Files", f"`{MODEL}.onnx`{mb(f'{MODEL}.onnx')}, `best.pt`{mb('best.pt')}"),
        ("Trained on", f"{r['trainSites']} dealerships in Germany" + (f", {images} image tiles" if images else "")),
        ("Tested on", f"{r['test']['sites']} other dealerships, {r['test']['vehicles']} vehicles"),
    ]
    return ["| Property | Value |", "|---|---|", *(f"| {k} | {v} |" for k, v in rows)]


def render_card(r: dict, repo_id: str) -> str:
    t = r["test"]
    head = r["testPrimary"] or t
    failed = [g for g in r["gates"] if not g["passed"] and not g.get("waived")]
    waived = [g for g in r["gates"] if g.get("waived")]
    best = f"{head['sites']} best-labelled test sites" if r["testPrimary"] else f"{head['sites']} test sites"
    proposers = [PROPOSER_NAMES.get(n, n) for n in r["passport"].get("labelProposers") or []]
    onnx_sha = r["files"].get(f"{MODEL}.onnx")
    check = f'\nassert hashlib.sha256(Path(path).read_bytes()).hexdigest() == "{onnx_sha}"' if onnx_sha else ""
    image = f'hf_hub_download("{repo_id}", "{SAMPLE}")  # or the path of your own image' if r.get("sample") else '"lot_10cm.png"'
    lines = [
        "---",
        "license: agpl-3.0",
        "library_name: ultralytics",
        "pipeline_tag: object-detection",
        "base_model: Ultralytics/YOLO11",
        "base_model_relation: finetune",
        "language: [en]",
        "tags: [ultralytics, yolo11, obb, oriented-object-detection, onnx, aerial-imagery, orthophoto, remote-sensing, vehicle-detection, vehicle-counting, germany]",
        *([f"thumbnail: https://huggingface.co/{repo_id}/resolve/main/{EXAMPLE}"] if r.get("example") else []),
        *model_index(r, head),
        "---",
        "",
        "# Dealer Vehicles OBB",
        "",
    ]
    if failed:
        lines += ["> **Not a release:** these release checks failed: " + "; ".join(f"{g['gate']} ({g['detail']})" for g in failed) + ".", ""]
    lines += [
        "Finds and counts vehicles on car-dealership lots in aerial images. It draws one oriented box",
        "per vehicle and has a single class, `vehicle`.",
        "",
        f"Version {r['version']} · YOLO11s-OBB · ONNX and PyTorch · AGPL-3.0",
        "",
    ]
    if r.get("example"):
        lines += [f"![{r['example']['alt']}]({EXAMPLE})", "", f"*{r['example']['caption']}*", ""]
    lines += [
        "Made for German state orthophotos (aerial images taken straight down) at 0.10 m per pixel, and",
        f"developed for the open-source app [Dealership Risk Mapping]({APP_REPO}), which screens",
        "dealership lots for hail exposure.",
        "",
        "## Results at a glance",
        "",
        f"Vehicle counts on {best}, never used for training or for choosing the threshold:",
        "",
        *glance_table(r, head),
        "",
        "WAPE is the sum of all count errors divided by all vehicles."
        + (" \"Before fine-tuning\" is the unchanged YOLO11s-OBB from Ultralytics on the same sites." if r.get("startWeights") else ""),
        "",
        first_screen_caveat(r, head),
        "",
        "## Model details",
        "",
        *details_table(r),
        "",
        "## Usage",
        "",
        "```bash",
        "pip install ultralytics onnx onnxruntime huggingface_hub",
        "```",
        "",
        "Tested with Python 3.12.",
        "",
        "The image must be 8-bit and resampled to 0.10 m per pixel; at another scale the counts look plausible but are wrong.",
        "This counts a whole lot with overlapping 640 px windows; each vehicle counts only in the window whose core area holds its centre:",
        "",
        "```python",
        COUNT_SNIPPET.format(repo=repo_id, onnx=f"{MODEL}.onnx", check=check, conf=r["conf"], image=image),
        "```",
        "",
        *([f"It prints {r['sample']['count']}: `{SAMPLE}` is the example picture above without the boxes. For your own lot, set `image` to the path of your file.", ""] if r.get("sample") else []),
        "The published scores come from the app's pipeline, which merges the windows with oriented-box NMS, so counts can differ slightly.",
        "",
        "**Without Ultralytics:** the input `images` is float32 of shape 1×3×640×640, RGB, values 0 to 1. The output `output0` has shape",
        "1×6×8400: each of the 8400 columns holds `cx, cy, w, h` in pixels, the score and the angle in radians. Keep columns with a score",
        f"of at least {r['conf']}, then apply rotated NMS (Ultralytics uses ProbIoU with threshold 0.7).",
        "",
        "Hugging Face's \"Use this model\" button shows a generic snippet: replace `<weights>.pt` with `best.pt`, or use the example above.",
        "",
        "## Intended use and limits",
        "",
        "Screening estimates of how many vehicles stand on a lot. Not a basis for engineering, legal or",
        "insurance decisions, and not for tracking people or vehicles.",
        "",
        bias_note(head),
    ]
    small = (r["strata"].get("lotSize") or {}).get("small")
    if small:
        lines.append(f"- Small lots are the hardest: WAPE {pct(small['wape'])}, bias {signed(small['bias'])} on the {small['sites']} smallest test sites.")
    lines += [
        "- Germany only, and only state orthophotos of particular years and seasons. Satellite images and Esri World Imagery were not tested.",
        "- Test sites come from the same states and the same OpenStreetMap list as the training sites. Expect larger errors elsewhere.",
        "- Known errors: vans, trucks and buses, vehicles cut by the image edge, yellow vans, rows of rooftop solar panels and",
        "  attribution text burned into some images. Vehicles under roofs, carports or trees are not counted.",
        "",
        "## Evaluation",
        "",
        f"{t['sites']} test sites with {t['vehicles']} vehicles, scored through the app's own pipeline at confidence {r['conf']}, which was chosen",
        "on the validation sites." + (" The test sites were scored once for this model and once for the previous one; neither result was used to change a model." if r.get("paired") else " The test sites were scored once.")
        + (f" {r['startWeights']['otherScorings']}" if (r.get("startWeights") or {}).get("otherScorings") else ""),
    ]
    if r.get("gold"):
        lines += ["The confidence was chosen for a small count bias on validation labels, which are model-assisted too; that probably adds to the undercount."]
    lines += [""]
    if r["testPrimary"]:
        lines += [
            f"The {head['sites']} best-labelled sites are a random sample of the test sites, stratified by state and native image resolution (one or two sites per state). They give the headline",
            "result because their labels were corrected in a second pass (see [Label quality](#label-quality)).",
            "",
        ]
        groups = [(f"{head['sites']} best-labelled sites (headline)", head)]
        if r["testOther"]:
            groups.append((f"Other {r['testOther']['sites']} sites", r["testOther"]))
        groups.append((f"All {t['sites']} sites", t))
    else:
        groups = [(f"{t['sites']} sites", t)]
    lines += [
        *results_table(groups),
        "Brackets: 95 % bootstrap intervals over sites (BCa).",
        f"On 80 % of the {head['sites']} {'headline' if r['testPrimary'] else 'test'} sites the count was within {pct(head['relP80'])} of the labels, on 95 % within {pct(head['relP95'])}; the largest error was {pct(head['relMax'])}.",
        "",
    ]
    q = r.get("tileQualityPrimary") or r.get("tileQuality")
    if q:
        where = f"the {head['sites']} best-labelled sites" if r.get("tileQualityPrimary") else f"all {t['sites']} sites"
        lines += [
            f"On single image tiles of {where}: precision {pct(q['precision'])}, recall {pct(q['recall'])} (probIoU 0.5, confidence {r['conf']}).",
            "None of these numbers is comparable with an mAP or with results on other datasets.",
            "",
        ]
    if r["strata"]:
        lines += ["Results by state, image resolution and lot size are in [`eval/README.md`](eval/README.md).", ""]
    lines += start_weights_lines(r)
    lines += comparison_lines(r)
    lines += label_quality_lines(r, waived)
    lines += [
        "## Training",
        "",
        modification_notice(r["passport"]),
        "",
        f"- **Sites:** {r['trainSites']} dealerships from an OpenStreetMap list, spread over the German states, at least 400 m apart, nine 64 m tiles each.",
        "- **Images:** open state orthophotos at 0.10 m per pixel (native 0.10 m in NRW and Bremen, 0.20 m elsewhere); sharp tiles also as degraded copies.",
        "- **Labels:** one person confirmed or corrected model suggestions.",
    ]
    if proposers:
        lines += [f"  {r.get('proposerNote') or 'Suggestions came from: ' + ', '.join(proposers) + '.'}"]
    lines += [
        f"- **Data behind the weights, start weights included:** {', '.join(SOURCES.get(s, {'name': s})['name'] for s in r['passport']['lineageSources'])}.",
        f"- **Recipe:** {r['trainSummary'].removeprefix('recipe ')}. Hashes, code commit and environment are in `passport.json`.",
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
    ]
    lines += [f"| `{name}` | {CARD_FILES[name]} |" for name in CARD_FILES if name in r["files"]]
    lines += [
        "| `eval/` | all scores and release checks, explained in `eval/README.md` |",
        "",
        f"`SHA256SUMS` holds the checksum of every file; the [GitHub release]({APP_REPO}/releases) of this version shows the same SHA-256 for the ONNX file.",
        "`best.pt` is a Python pickle, and loading a pickle can run code: use the ONNX file unless you want to fine-tune, and compare",
        "the checksum before loading it.",
        "",
        "## Citation",
        "",
        "```bibtex",
        "@software{dealer_vehicles_obb,",
        "  title   = {Dealer Vehicles OBB},",
        "  author  = {{Dealership Risk Mapping contributors}},",
        f"  year    = {{{r['version'][:4]}}},",
        f"  version = {{{r['version']}}},",
        f"  url     = {{https://huggingface.co/{repo_id}}}",
        "}",
        "```",
        "",
    ]
    return "\n".join(lines)


def strata_lines(r: dict) -> list[str]:
    if not r["strata"]:
        return []
    lines = ["", "## Results by group", "", f"All {r['test']['sites']} test sites. Groups with few sites are examples, not estimates.", "", "| Group | Sites | Vehicles | WAPE | Bias |", "|---|---|---|---|---|"]
    titles = {"state": "State", "nativeGsd": "Native resolution", "lotSize": "Lot size"}
    for name, rows in r["strata"].items():
        lines += [f"| {titles.get(name, name)}: {key} | {row['sites']} | {row['vehicles']} | {pct(row['wape'])} | {signed(row['bias'])} |" for key, row in rows.items()]
    return lines


def render_eval_readme(r: dict) -> str:
    """How to read the files in eval/ (eval/README.md)."""
    head = r["testPrimary"] or r["test"]
    lines = ["# Evaluation files", "", "The numbers behind the model card, as the scoring wrote them.", "", "| File | What |", "|---|---|"]
    lines += [f"| `{name.removeprefix('eval/')}` | {role} |" for name, role in FILE_ROLES.items() if name.startswith("eval/") and name in r["files"]]
    lines += [
        "",
        "- Sites are named by state and public OpenStreetMap id.",
        "- The card uses the `mosaic` block of the app files. Their other block scores single tiles, where a vehicle cut by a tile edge is counted twice.",
    ]
    if r.get("scoredAs"):
        lines.append(f"- The files name this model by its working title `{r['scoredAs']}`.")
    if re.search(r"\.\d+$", r["version"]):
        lines.append("- Revisions of a version (`.1`, `.2`, …) share its weights and scores; only the card and the files around the model change.")
    if r["testPrimary"] and r.get("gold"):
        lines.append(f"- The {head['sites']} best-labelled sites are the keys of `gold.assistedVsGold.perSite` in `report.json`.")
    if r.get("scrubbed"):
        lines.append("- The model files were scored before local paths were removed from their metadata; `scrubbed` in `report.json` maps the scored files to the published ones.")
    return "\n".join(lines + strata_lines(r)) + "\n"


def first_screen_caveat(r: dict, head: dict) -> str:
    lo, hi = head["intervals"]["bias"]
    parts = []
    if hi < 0 or lo > 0:
        parts.append(f"the model counts slightly too {'few' if hi < 0 else 'many'} vehicles")
    if r.get("gold"):
        parts.append("the test labels are themselves imperfect")
    text = ", ".join(parts[:-1]) + (", and " if len(parts) > 2 else " and " if len(parts) == 2 else "") + parts[-1] + ". " if parts else ""
    return f"**Good to know:** {text}See [Evaluation](#evaluation) and [Label quality](#label-quality)." if parts else "See [Evaluation](#evaluation)."


PROPOSER_NAMES = {"round-02": "2026-11-19-round-02"}
EXAMPLE = "example.jpg"
SAMPLE = "sample.jpg"  # the example picture without boxes, input of the usage example

FILE_ROLES = {
    f"{MODEL}.onnx": "the model as ONNX (opset 17)",
    f"{MODEL}.json": "settings for the ONNX file: class, resolution, threshold",
    "best.pt": "the model as an Ultralytics checkpoint, for fine-tuning",
    "args.yaml": "training arguments",
    "passport.json": "training record: start weights, data sources, label snapshot (not public), code commit",
    EXAMPLE: "the example picture above",
    SAMPLE: "the example picture without boxes, input of the usage example",
    "eval/app-val.json": "threshold choice on the validation sites",
    "eval/app-test.json": "test result through the app's pipeline",
    "eval/baseline-test.json": "test result of the previous model",
    "eval/ultralytics-test.json": "precision and recall on single test tiles",
    "eval/report.json": "all results and release checks",
    "LICENSE": "AGPL-3.0",
    "NOTICE": "attribution of every data source",
    "CITATION.cff": "how to cite",
}
# The files the card lists, in this order; eval/README.md explains the rest.
CARD_FILES = {k: FILE_ROLES[k] for k in (f"{MODEL}.onnx", f"{MODEL}.json", "best.pt", SAMPLE, "passport.json", "args.yaml", "NOTICE")}


def notice(states: set[str], *, years: dict[str, set[str]] | None = None, base: str = "YOLO11 OBB", what: str = "Training imagery") -> str:
    years = fetch_years() if years is None else years
    lines = [
        "Attribution",
        "",
        f"Model weights: modified (fine-tuned) from Ultralytics {base} (AGPL-3.0), pretrained on DOTA v1 (academic use only).",
        "Date and start weights of the modification: see README.md and passport.json. Not an official Ultralytics model.",
        "Site list: © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).",
        "",
        f"{what} (resampled to 0.10 m/px, some tiles degraded on purpose):",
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
        f'title: "Dealer Vehicles OBB {version}"\n'
        "type: software\n"
        "license: AGPL-3.0\n"
        f"version: {version}\n"
        f"date-released: {dt.date.today().isoformat()}\n"
        f"repository-artifact: https://huggingface.co/{repo_id}\n"
        "authors:\n"
        "  - name: Dealership Risk Mapping contributors\n"
    )


CARD_NOTES = ("whyPublished", "proposerNote", "absentRate", "example", "sample", "startWeights")


def tile_quality_of(tiles: dict, conf: float, sites: set[str]) -> dict:
    """Pooled precision and recall of the tile-level scores on some of the sites."""
    rows = [tiles["perSite"][s] for s in sites]
    key = next(k for k in rows[0]["predicted"] if abs(float(k) - conf) < 1e-9)
    hits, found, true = (sum(v) for v in zip(*((r["matched"][key], r["predicted"][key], r["expected"]) for r in rows), strict=True))
    return {"precision": hits / found, "recall": hits / true}


def apply_card_notes(report: dict, notes: dict) -> None:
    """Facts for the card that no score file holds (training/cards/<version>.json)."""
    if unknown := set(notes) - set(CARD_NOTES):
        raise SystemExit(f"unknown card notes: {', '.join(sorted(unknown))}")
    for key in (*CARD_NOTES, "hubRevision"):  # notes of an earlier rendering do not carry over
        report.pop(key, None)
    ((report.get("gold") or {}).get("assistedVsGold") or {}).pop("absentRate", None)
    report.update({k: v for k, v in notes.items() if k != "absentRate"})
    if "absentRate" in notes:
        report["gold"]["assistedVsGold"]["absentRate"] = notes["absentRate"]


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
    for name in ("README.md", "SHA256SUMS", "eval/report.json", "eval/README.md"):
        (hub / name).unlink(missing_ok=True)
    add_comparisons(hub, report)
    report.pop("files", None)
    files = {str(f.relative_to(hub)): sha256_file(f) for f in sorted(hub.rglob("*")) if f.is_file()}
    report["files"] = {k: v for k, v in files.items() if k in FILE_ROLES}
    report["fileSizes"] = {k: (hub / k).stat().st_size for k in (f"{MODEL}.onnx", "best.pt") if k in files}
    write_json_atomic(hub / "eval" / "report.json", report, indent=1)
    report["files"]["eval/report.json"] = sha256_file(hub / "eval" / "report.json")
    (hub / "eval" / "README.md").write_text(render_eval_readme(report))
    card = render_card(report, repo_id)
    (hub / "README.md").write_text(card)
    scrub.write_sums(hub)


# --- main -------------------------------------------------------------------------------


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("run")
    ap.add_argument("--baseline", help="ONNX of the model to beat (default: the release the app pins, if found in export/)")
    ap.add_argument("--margin", type=float, default=1.0, help="vehicles per site the candidate may be worse than the baseline (upper 95 %% bound)")
    ap.add_argument("--partial-test", action="store_true", help="dry run on the finished test sites; never publishable")
    ap.add_argument("--repo-id", default="<owner>/dealer-vehicles-obb", help="Hugging Face repo id written into the card")
    ap.add_argument("--version", help="default: <date>-<run>")
    ap.add_argument("--render-only", action="store_true", help="rewrite card, notice, citation and checksums of the scored --version (e.g. new --repo-id); scores nothing")
    ap.add_argument("--rename", metavar="VERSION", help="with --render-only: give the candidate this public version (folder, manifest, report, card)")
    ap.add_argument("--card-notes", type=Path, help="with --render-only: JSON with facts for the card that no score file holds, see cards/")
    ap.add_argument("--sealed", action="store_true", help="score on the sealed test set instead of the old test sites (sealed_release.py)")
    ap.add_argument("--site-keys", choices=("neutral", "osm"), default="neutral", help="with --sealed: names of the sites in the published files")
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
        if report.get("kind") == "sealed":
            if args.rename:
                ap.error("a version scored on the sealed set keeps its name")
            import sealed_release  # noqa: PLC0415

            sealed_release.render_only(out, args.repo_id, json.loads(args.card_notes.read_text()) if args.card_notes else {})
            return
        # The states the notice already names: the dataset on disk may have changed since.
        named = set(re.findall(r"^- ([A-Z]{2}): ", (out / "hub" / "NOTICE").read_text(), re.M))
        (out / "hub" / "NOTICE").write_text(notice(named))
        if args.rename and args.rename != args.version:
            target = CANDIDATES / args.rename
            if target.exists():
                ap.error(f"{target} exists")
            rename_version(out / "hub", report, args.rename)
            out = out.rename(target)
        apply_card_notes(report, json.loads(args.card_notes.read_text()) if args.card_notes else {})
        for note, name in (("example", EXAMPLE), ("sample", SAMPLE)):
            if report.get(note) and not (out / "hub" / name).exists():
                ap.error(f"the card notes describe a picture, but {out / 'hub' / name} is missing")
        write_hub_texts(out / "hub", report, args.repo_id)
        (out / "hub-bundle.tar.gz").unlink(missing_ok=True)  # packed from the old texts
        print(f"card rewritten → {out / 'hub'}; bundle it again")
        return

    p = passport.load(args.run)
    if p is None:
        raise SystemExit(f"{args.run} has no passport — train it with train.py, or `passport.py backfill {args.run}` if you know its lineage")
    if passport.unfinished(p):
        raise SystemExit(f"the training of {args.run} did not finish (passport status: {p['status']}) — finish it (train.py --name {args.run} --resume) or train again")
    if p.get("smoke"):
        raise SystemExit(f"{args.run} is a smoke test, not a candidate")
    weights = RUNS / args.run / "weights" / "best.pt"
    weights_sha = sha256_file(weights)
    if p.get("weightsSha256") and p["weightsSha256"] != weights_sha:
        raise SystemExit(f"{weights} is not the file the passport of {args.run} describes")
    if args.sealed:
        import sealed_release  # noqa: PLC0415

        sealed_release.main(args, p, weights)
        return
    if earlier := test_ledger.candidate_looks(weights_sha):
        raise SystemExit(f"these weights were scored on test on {earlier[0]['date'][:10]} (test_ledger.py); a candidate is scored once, under whatever version")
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
    if test_ledger.candidate_looks(onnx_sha):
        raise SystemExit("this ONNX file was scored on test as a release candidate before")

    val = app_benchmark(onnx, "val", eval_dir / "app-val.json", None, args.run, weights=weights)
    conf, val_rows = choose_threshold(val)
    manifest_path = app_dir / f"{MODEL}.json"
    manifest = json.loads(manifest_path.read_text())
    manifest["defaultConfidence"] = conf
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"base confidence {conf} (validation: lowest |bias| within {FLAT_OPTIMUM - 1:.0%} of the best WAPE)")

    test = app_benchmark(onnx, "test", eval_dir / "app-test.json", [conf], args.run, weights=weights, open_test=True)
    test_ledger.record(sha256=onnx_sha, weights=str(onnx), purpose="release-candidate", sites=test["mosaic"]["sites"], partial=bool(missing), pipeline="app-mosaic", weights_sha256=weights_sha, extra={"version": version})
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
        bjson = app_benchmark(baseline, "test", eval_dir / "baseline-test.json", [bconf], "baseline", open_test=True)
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
    """The ONNX file the app pins, wherever export/ holds it: known by its checksum, not its folder."""
    try:
        pin = json.loads(RELEASE_PIN.read_text())
        wanted = next(f["sha256"] for f in pin["files"] if f["name"] == f"{MODEL}.onnx")
    except (FileNotFoundError, KeyError, ValueError, StopIteration):
        return None
    places = [*sorted(EXPORT.glob(f"release-*/{MODEL}.onnx")), *sorted(CANDIDATES.glob(f"*/hub/{MODEL}.onnx"))]
    places.sort(key=lambda p: pin["version"] not in p.parts)  # revisions of a version share the file
    return next((p for p in places if p.with_suffix(".json").exists() and sha256_file(p) == wanted), None)


if __name__ == "__main__":
    main()
