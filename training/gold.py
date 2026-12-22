"""Blind gold labels: how good are the model-assisted labels the test score rests on?

The test sites are labelled by confirming the model's own suggestions. That can
anchor the labels on the model (vehicles it never proposes are easy to miss), and a
test set anchored on a model flatters it. This script measures it:

    python gold.py draw --count 20                # stratified sample of finished test sites → data/gold/sites.txt
    python gold.py prepare --annotator a          # blind labelling folder data/gold/a (no suggestions)
    TRAINING_DATA_DIR=data/gold/a TRAINING_APP_MODELS_DIR=data/gold/models training/start_studio.sh
                                                  # label every vehicle by hand in the studio's Labeln tab
    python gold.py prepare --annotator b          # optional: a second person, same tiles
    python gold.py adjudicate a b                 # both passes → one folder where you decide the disagreements
    python gold.py adjudicate a assisted          # no second person: the blind pass against the assisted test labels
    python gold.py compare a [b]                  # assisted labels against the gold → data/gold/report.json
    python gold.py adopt                          # the adjudicated labels replace the assisted test labels

When the check fails, the protocol relabels every test site blind. The rest of the
test sites go through the same steps in batches (data/gold/batches/<name>/):

    python gold.py batch b1 --count 20            # 20 test sites not covered yet
    python gold.py prepare --annotator a --batch b1
    python gold.py adjudicate a assisted --batch b1
    python gold.py adopt --batch b1

`adopt` takes a label snapshot, copies the adjudicated labels over the test tiles in
data/raw and records each site's label provenance in data/test_labels.json. Once
every test site is listed there, release_candidate.py's gold gate passes on that
record instead of the gold report (docs/detection-benchmark.md).

`compare` reports, against the gold (the adjudicated labels when they exist, else
annotator a):

* the miss rate (gold vehicles without an assisted box) and the spurious rate
  (assisted boxes without a gold vehicle), matched at IoU 0.5 per tile, with
  intervals over sites;
* the pooled count bias of the assisted labels and its interval — the error the
  assisted test labels add to every published count;
* with two annotators: their agreement, and a capture–recapture estimate of the
  vehicles both of them missed (stats.lincoln_petersen).

The decision rule (docs/detection-benchmark.md, "Evaluation protocol"): when the
assisted count bias is below GOLD_MAX_BIAS and the miss rate below GOLD_MAX_MISS,
the remaining test sites may be labelled assisted (with the independent second
proposer, autolabel.py --second); otherwise all test sites are labelled blind.
release_candidate.py refuses to publish without a passing report.

Adjudicating against `assisted` (the confirmed model suggestions in data/raw) instead
of a second blind pass is weaker: the assisted boxes are seen while deciding, and
vehicles both passes missed stay unseen (no capture–recapture estimate). The
folder records which passes were merged (adjudication.json); the report and the
model card state it.

A blind folder holds a BLIND marker: autolabel.py refuses to write suggestions into
it, so the hand labels stay independent of every model.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import random
import re
import shutil
from collections import defaultdict
from pathlib import Path

import stats
from common import BLIND_MARKER, DATA, RAW, TILE_PX, corrected_labels, native_gsd, reviewed_sites, site_of, test_sites, tile_checked, write_json_atomic
from geometry import greedy_match
from review import sync_label_sidecar
from tiles import FORMAT_VERSION

GOLD = DATA / "gold"
GOLD_SITES = GOLD / "sites.txt"
REPORT = GOLD / "report.json"
MATCH_IOU = 0.5
# Decision thresholds for keeping assisted labels on the remaining test sites.
GOLD_MAX_BIAS = 0.01
GOLD_MAX_MISS = 0.01
ADJUDICATED = "adjudicated"
ASSISTED = "assisted"  # adjudicate against the assisted test labels instead of a second blind pass
ADJUDICATION_RECORD = "adjudication.json"
BATCHES = GOLD / "batches"
PROVENANCE = DATA / "test_labels.json"
EDGE_RULE = "A vehicle cut by the tile edge is labelled when a recognisable part of it lies in the tile."


def base_dir(batch: str | None) -> Path:
    """The gold sample (no batch) or one relabelling batch of further test sites."""
    if batch is None:
        return GOLD
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,31}", batch):
        raise SystemExit(f"batch names are lower-case letters, digits and '-': {batch!r}")
    return BATCHES / batch


def provenance() -> dict[str, dict]:
    """Test sites whose labels were replaced by `adopt`, with how they were made."""
    return json.loads(PROVENANCE.read_text()) if PROVENANCE.exists() else {}


def relabelled_test_sites() -> set[str]:
    return set(provenance()) & test_sites()


def stratified(sites: list[str], count: int, seed: int) -> list[str]:
    """Round-robin over (native resolution, state) strata, so sharp 0.10 m sites and
    every state are represented before any stratum gets a second site."""
    rng = random.Random(seed)
    strata: dict[tuple, list[str]] = defaultdict(list)
    for s in sorted(sites):
        strata[(native_gsd(s) or 0.0, s.split("-", 1)[0])].append(s)
    for group in strata.values():
        rng.shuffle(group)
    order = sorted(strata)
    picked: list[str] = []
    while len(picked) < count and any(strata.values()):
        for key in order:
            if strata[key] and len(picked) < count:
                picked.append(strata[key].pop())
    return sorted(picked)


def cmd_draw(args) -> None:
    if GOLD_SITES.exists() and not args.redraw:
        raise SystemExit(f"{GOLD_SITES} exists — the gold sample is drawn once (pass --redraw to start over)")
    pool = sorted(test_sites() & reviewed_sites()) if not args.include_open else sorted(test_sites())
    if len(pool) < args.count:
        raise SystemExit(f"only {len(pool)} finished test sites to draw from")
    picked = stratified(pool, args.count, args.seed)
    GOLD.mkdir(parents=True, exist_ok=True)
    GOLD_SITES.write_text("".join(f"{s}\n" for s in picked))
    print(f"{len(picked)} gold sites → {GOLD_SITES}")


def gold_sites(base: Path = GOLD) -> list[str]:
    sites = base / "sites.txt"
    if not sites.exists():
        raise SystemExit("no gold sample yet — run `gold.py draw` first" if base == GOLD else f"no {sites} — run `gold.py batch` first")
    return sites.read_text().split()


def covered_sites() -> set[str]:
    """Test sites already in the gold sample, in a batch, or relabelled."""
    lists = [GOLD_SITES, *sorted(BATCHES.glob("*/sites.txt"))]
    return {s for path in lists if path.exists() for s in path.read_text().split()} | set(provenance())


def cmd_batch(args) -> None:
    base = base_dir(args.name)
    if base.exists():
        raise SystemExit(f"{base} exists — a batch is drawn once")
    pool = sorted((test_sites() & reviewed_sites()) - covered_sites())
    if not pool:
        raise SystemExit("every finished test site is already in the gold sample, a batch or relabelled")
    picked = stratified(pool, args.count, args.seed) if args.count and args.count < len(pool) else pool
    base.mkdir(parents=True)
    (base / "sites.txt").write_text("".join(f"{s}\n" for s in picked))
    print(f"{len(picked)} of {len(pool)} uncovered test sites → {base / 'sites.txt'}")


def empty_tile(image_name: str, boxes: list[dict] | None = None, source: str = "blind") -> dict:
    return {
        "formatVersion": FORMAT_VERSION,
        "image": image_name,
        "size": TILE_PX,
        "weights": source,
        "buckets": {},
        "classes": {"0": "car", "1": "large_vehicle"},
        "done": False,
        "boxes": [{**b, "id": i} for i, b in enumerate(boxes or [])],
    }


def make_folder(name: str, tiles: dict[str, list[dict]] | None = None, source: str = "blind", base: Path = GOLD) -> Path:
    """A studio data folder with the gold tiles; `tiles` pre-fills questions (adjudication)."""
    folder = base / name
    if folder.exists():
        raise SystemExit(f"{folder} exists — finish it, or delete it to start over")
    raw, queue = folder / "raw", folder / "autolabel"
    raw.mkdir(parents=True)
    queue.mkdir()
    sites = set(gold_sites(base))
    images = [p for p in sorted(RAW.glob("*.jpg")) if site_of(p) in sites]
    for img in images:
        shutil.copy2(img, raw / img.name)
        write_json_atomic(queue / f"{img.stem}.json", empty_tile(img.name, (tiles or {}).get(img.stem), source))
    with (DATA / "sites.csv").open(newline="", encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if f"{r['state']}-{r['id']}" in sites]
    with (folder / "sites.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["id", "lat", "lon", "state"], extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    (folder / BLIND_MARKER.name).write_text(f"{source}: no model suggestions may be written into this folder (autolabel.py refuses).\n")
    print(f"{len(images)} tiles of {len(sites)} sites → {folder}")
    return folder


def cmd_prepare(args) -> None:
    if args.annotator in (ADJUDICATED, ASSISTED):
        raise SystemExit(f"'{args.annotator}' is reserved for `gold.py adjudicate`")
    folder = make_folder(args.annotator, base=base_dir(args.batch))
    print("Label every vehicle by hand, then finish each tile ('Kachel fertig'):")
    print(f"  TRAINING_DATA_DIR={folder} TRAINING_APP_MODELS_DIR={GOLD / 'models'} training/start_studio.sh")
    print(EDGE_RULE)
    print("Do not look at the assisted labels of these sites meanwhile.")


def read_pass(folder: Path, stems: list[str], require_done: bool = True) -> dict[str, list]:
    """Labels of one pass per tile stem; refuses unfinished tiles."""
    out, open_tiles = {}, []
    for stem in stems:
        img = folder / f"{stem}.jpg"
        if not tile_checked(img):
            open_tiles.append(stem)
            continue
        out[stem] = [pts for _, pts in corrected_labels(img)]
    if open_tiles and require_done:
        raise SystemExit(f"{len(open_tiles)} tiles in {folder} are not finished yet (e.g. {open_tiles[0]})")
    return out


def gold_stems(base: Path = GOLD) -> list[str]:
    sites = set(gold_sites(base))
    return sorted(p.stem for p in RAW.glob("*.jpg") if site_of(p) in sites)


def merge_passes(a: dict[str, list], b: dict[str, list], who_a: str, who_b: str) -> tuple[dict[str, list[dict]], int]:
    """Per tile: boxes both passes drew (IoU ≥ MATCH_IOU) are accepted with pass a's
    geometry; a box only one pass drew becomes a question naming who drew it."""
    tiles: dict[str, list[dict]] = {}
    disagreements = 0
    for stem in a:
        hits = greedy_match(a[stem], b.get(stem, []), MATCH_IOU)
        boxes = [{"cls": 0, "corners": [list(p) for p in pts], "score": 1.0, "votes": 2, "best": 1.0, "origin": "model", "bucket": "sure", "decision": None, "proposedBy": "both"} for pts, j in zip(a[stem], hits) if j >= 0]
        only_a = [pts for pts, j in zip(a[stem], hits) if j < 0]
        matched_b = {j for j in hits if j >= 0}
        only_b = [pts for j, pts in enumerate(b.get(stem, [])) if j not in matched_b]
        for who, group in ((who_a, only_a), (who_b, only_b)):
            for pts in group:
                boxes.append({"cls": 0, "corners": [list(p) for p in pts], "score": 0.5, "votes": 1, "best": 0.5, "origin": "model", "bucket": "check", "decision": None, "proposedBy": who})
                disagreements += 1
        tiles[stem] = boxes
    return tiles, disagreements


def adjudication_record(folder: Path) -> dict | None:
    path = folder / ADJUDICATION_RECORD
    return json.loads(path.read_text()) if path.exists() else None


def cmd_adjudicate(args) -> None:
    if args.a in (ADJUDICATED, ASSISTED):
        raise SystemExit(f"pass a must be a blind annotator folder, not '{args.a}'")
    base = base_dir(args.batch)
    stems = gold_stems(base)
    a = read_pass(base / args.a / "raw", stems)
    b = read_pass(RAW if args.b == ASSISTED else base / args.b / "raw", stems)
    tiles, disagreements = merge_passes(a, b, args.a, args.b)
    folder = make_folder(ADJUDICATED, tiles, source=f"adjudication of {args.a} and {args.b}", base=base)
    independent = args.b != ASSISTED
    write_json_atomic(folder / ADJUDICATION_RECORD, {"a": args.a, "b": args.b, "independent": independent}, indent=1)
    print(f"{disagreements} disagreements are questions; boxes both drew are accepted (check them on the tile).")
    if not independent:
        print("Pass b is the assisted test labels, not a second blind pass: the report and the model card say so.")
    print(f"  TRAINING_DATA_DIR={folder} TRAINING_APP_MODELS_DIR={GOLD / 'models'} training/start_studio.sh")


def compare_passes(test: dict[str, list], gold: dict[str, list]) -> dict:
    """Per site: gold vehicles, assisted boxes, matched; plus pooled rates with intervals."""
    per_site: dict[str, dict[str, int]] = defaultdict(lambda: {"gold": 0, "other": 0, "matched": 0})
    for stem, g in gold.items():
        t = test.get(stem, [])
        hits = greedy_match(t, g, MATCH_IOU)
        site = stem.split("__", 1)[0]
        per_site[site]["gold"] += len(g)
        per_site[site]["other"] += len(t)
        per_site[site]["matched"] += sum(j >= 0 for j in hits)
    sites = sorted(per_site)
    rows = [per_site[s] for s in sites]
    total_gold = sum(r["gold"] for r in rows) or 1
    total_other = sum(r["other"] for r in rows) or 1

    def miss(rs):
        return sum(r["gold"] - r["matched"] for r in rs) / (sum(r["gold"] for r in rs) or 1)

    def spurious(rs):
        return sum(r["other"] - r["matched"] for r in rs) / (sum(r["other"] for r in rs) or 1)

    def bias(rs):
        return sum(r["other"] - r["gold"] for r in rs) / (sum(r["gold"] for r in rs) or 1)

    matched = sum(r["matched"] for r in rows)
    precision, recall = matched / total_other, matched / total_gold
    diffs = [r["other"] - r["gold"] for r in rows]
    mean = sum(diffs) / len(diffs) if diffs else 0.0
    sd = (sum((d - mean) ** 2 for d in diffs) / (len(diffs) - 1)) ** 0.5 if len(diffs) > 1 else 0.0
    return {
        "sites": len(sites),
        "goldVehicles": sum(r["gold"] for r in rows),
        "otherBoxes": sum(r["other"] for r in rows),
        "matched": matched,
        "missRate": round(miss(rows), 4),
        "missRateInterval": [round(v, 4) for v in stats.bca_interval(rows, miss)],
        "spuriousRate": round(spurious(rows), 4),
        "spuriousRateInterval": [round(v, 4) for v in stats.bca_interval(rows, spurious)],
        "countBias": round(bias(rows), 4),
        "countBiasInterval": [round(v, 4) for v in stats.bca_interval(rows, bias)],
        "f1": round(2 * precision * recall / (precision + recall), 4) if precision + recall else 0.0,
        "siteCountDifference": {"mean": round(mean, 2), "sd": round(sd, 2)},
        "perSite": {s: per_site[s] for s in sites},
    }


def cmd_compare(args) -> None:
    stems = gold_stems()
    replaced = sorted(set(gold_sites()) & set(provenance()))
    if replaced:
        raise SystemExit(f"the assisted labels of {len(replaced)} gold sites were replaced by `adopt` — {REPORT} keeps the measurement made before")
    adjudicated = GOLD / ADJUDICATED / "raw"
    use_adjudicated = adjudicated.exists() and not args.no_adjudicated
    gold_name = ADJUDICATED if use_adjudicated else args.a
    gold = read_pass(GOLD / gold_name / "raw", stems)
    assisted = read_pass(RAW, stems)
    report = {
        "gold": gold_name,
        "adjudication": adjudication_record(GOLD / ADJUDICATED) if use_adjudicated else None,
        "matchIou": MATCH_IOU,
        "assistedVsGold": compare_passes(assisted, gold),
        "thresholds": {"maxBias": GOLD_MAX_BIAS, "maxMiss": GOLD_MAX_MISS},
    }
    if args.b:
        a = read_pass(GOLD / args.a / "raw", stems)
        b = read_pass(GOLD / args.b / "raw", stems)
        agreement = compare_passes(b, a)
        n_a, n_b, both = agreement["goldVehicles"], agreement["otherBoxes"], agreement["matched"]
        estimate = stats.lincoln_petersen(n_a, n_b, both)
        union = n_a + n_b - both
        report["annotatorAgreement"] = {
            "a": args.a,
            "b": args.b,
            **{k: agreement[k] for k in ("goldVehicles", "otherBoxes", "matched", "f1", "countBias", "countBiasInterval", "siteCountDifference")},
            "captureRecaptureTotal": round(estimate, 1) if estimate else None,
            "missedByBothEstimate": round(estimate - union, 1) if estimate else None,
        }
    av = report["assistedVsGold"]
    keep = abs(av["countBias"]) < GOLD_MAX_BIAS and av["missRate"] < GOLD_MAX_MISS
    report["decision"] = "assisted-ok" if keep else "label-test-blind"
    report["passed"] = keep
    write_json_atomic(REPORT, report, indent=1)
    print(f"gold: {gold_name}, {av['sites']} sites, {av['goldVehicles']} vehicles")
    print(f"assisted labels: miss rate {av['missRate']:.2%} (95 % {av['missRateInterval'][0]:.2%}–{av['missRateInterval'][1]:.2%}), "
          f"spurious {av['spuriousRate']:.2%}, count bias {av['countBias']:+.2%} (95 % {av['countBiasInterval'][0]:+.2%}–{av['countBiasInterval'][1]:+.2%}), F1 {av['f1']:.3f}")
    if "annotatorAgreement" in report:
        ag = report["annotatorAgreement"]
        print(f"annotators {ag['a']} vs {ag['b']}: F1 {ag['f1']:.3f}, count difference {ag['countBias']:+.2%}; "
              f"estimated vehicles both missed: {ag['missedByBothEstimate']}")
    if keep:
        print("decision: the assisted labels are good enough — label the remaining test sites assisted, with autolabel.py --second")
    else:
        print("decision: label every test site blind (gold.py prepare for each, or relabel with the studio in a blind folder)")
    print(f"→ {REPORT}")


def adopt_labels(base: Path, batch: str | None, snapshot_id: str | None) -> list[str]:
    """Copies the finished adjudicated labels of a sample or batch over the test tiles in
    data/raw and records each site's provenance. Returns the adopted sites."""
    folder = base / ADJUDICATED
    record = adjudication_record(folder)
    if record is None:
        raise SystemExit(f"no adjudicated folder in {base} — run `gold.py adjudicate` first")
    sites = gold_sites(base)
    not_test = sorted(set(sites) - test_sites())
    if not_test:
        raise SystemExit(f"{len(not_test)} sites are not test sites (e.g. {not_test[0]}) — only test labels are replaced")
    known = provenance()
    again = sorted(set(sites) & set(known))
    if again:
        raise SystemExit(f"{len(again)} sites were adopted before (e.g. {again[0]})")
    stems = gold_stems(base)
    read_pass(folder / "raw", stems)  # refuses unfinished tiles
    for stem in stems:
        shutil.copy2(folder / "raw" / f"{stem}.json", RAW / f"{stem}.json")
        # Without this, editing the tile in the Labeln tab would bring the old labels back.
        sync_label_sidecar(stem, json.loads((RAW / f"{stem}.json").read_text()))
    method = "two blind passes, adjudicated" if record.get("independent") else "one blind pass, reconciled with the assisted labels"
    stamp = dt.date.today().isoformat()
    for site in sites:
        known[site] = {"method": method, "batch": batch or "gold-sample", "adjudication": record, "adopted": stamp, "snapshotBefore": snapshot_id}
    write_json_atomic(PROVENANCE, dict(sorted(known.items())), indent=1)
    return sites


def cmd_adopt(args) -> None:
    import snapshot

    base = base_dir(args.batch)
    before = snapshot.take_or_warn(f"gold.py adopt {args.batch or 'gold-sample'}: before replacing test labels")
    sites = adopt_labels(base, args.batch, before)
    snapshot.take_or_warn(f"gold.py adopt {args.batch or 'gold-sample'}: {len(sites)} test sites relabelled")
    total, done = test_sites(), relabelled_test_sites()
    print(f"{len(sites)} test sites now carry the adjudicated labels; {len(done)} of {len(total)} test sites relabelled → {PROVENANCE}")
    print("Rebuild the dataset (make_dataset.py) before scoring on test.")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("draw", help="draw the stratified gold sample from the finished test sites")
    d.add_argument("--count", type=int, default=20)
    d.add_argument("--seed", type=int, default=7)
    d.add_argument("--redraw", action="store_true")
    d.add_argument("--include-open", action="store_true", help="also draw test sites that are not finished (no assisted labels to compare yet)")
    b = sub.add_parser("batch", help="a relabelling batch of test sites not covered yet")
    b.add_argument("name")
    b.add_argument("--count", type=int, help="default: every uncovered test site")
    b.add_argument("--seed", type=int, default=7)
    p = sub.add_parser("prepare", help="a blind labelling folder for one annotator")
    p.add_argument("--annotator", required=True)
    p.add_argument("--batch", help="a batch from `gold.py batch` instead of the gold sample")
    j = sub.add_parser("adjudicate", help="merge two passes; disagreements become questions")
    j.add_argument("a", help="a blind annotator folder")
    j.add_argument("b", help=f"a second blind annotator folder, or '{ASSISTED}' for the assisted test labels")
    j.add_argument("--batch")
    o = sub.add_parser("adopt", help="the adjudicated labels replace the assisted test labels")
    o.add_argument("--batch")
    c = sub.add_parser("compare", help="assisted labels against the gold → data/gold/report.json")
    c.add_argument("a")
    c.add_argument("b", nargs="?")
    c.add_argument("--no-adjudicated", action="store_true", help="use annotator a as gold even if an adjudicated pass exists")
    args = ap.parse_args()
    {"draw": cmd_draw, "batch": cmd_batch, "prepare": cmd_prepare, "adjudicate": cmd_adjudicate, "compare": cmd_compare, "adopt": cmd_adopt}[args.cmd](args)


if __name__ == "__main__":
    main()
