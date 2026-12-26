"""Let Claude (in Claude Code) answer the yes/no questions before you do.

Claude cannot draw boxes reliably, but it can judge a numbered crop: vehicle,
large vehicle, or not a vehicle (solar panel, container, shadow, roof edge).
This script turns open questions into contact sheets, reads Claude's answers
back, and measures how often Claude agrees with your labels.

    python claude_review.py sheets                 # open questions of unfinished sites
    python claude_review.py sheets --eval          # questions on validation sites (to measure Claude)
    python claude_review.py sheets --eval --select unmatched-sure   # sure boxes without a label of yours
    # in Claude Code: "Prüf die Sheets in training/data/claude" — Claude writes the answer files
    python claude_review.py apply                  # answers → data/autolabel/*.json ("claude" field)
    python claude_review.py score --eval           # Claude vs your labels

Sheets: data/claude/sheets/<batch>_NNN.png, 20 crops each (11.2 m around the
box, the box drawn in magenta), index in <batch>.json. Answers:
data/claude/answers/<batch>_NNN.txt, one line per crop: `<n> car|large|no|unsure`.

The images leave this machine when Claude reads them (open state orthophotos
of OSM dealership sites). Answers are hints in review.py. `apply --auto`
would let them decide where Claude proved reliable enough on your labels; no kind of
answer has so far (auto_decision; training/README.md, "Claude as second reviewer").
"""

from __future__ import annotations

import argparse
import json
import random
import re
from pathlib import Path

from PIL import Image

import sealed
from autolabel import AUTOLABEL, AUTOLABEL_EVAL, BUCKETS, match, read_tile
from common import DATA, RAW, corrected_labels, is_app_site, test_sites, val_sites, write_json_atomic
from sheets import CELL_PX, COLS, PER_SHEET, crop_cell
from vlm_review import wilson_lower

CLAUDE = DATA / "claude"
SHEETS = CLAUDE / "sheets"
ANSWERS = CLAUDE / "answers"
ANSWER_WORDS = {"car": "car", "large": "large_vehicle", "no": "no", "unsure": "unsure"}
# (bucket, answer) → (right, asked) on 200 random questions of the validation sites, 13 November 2026.
MEASURED = {("candidate", "no"): (59, 61), ("check", "no"): (16, 21)}
TRUST = 0.95
LINE = re.compile(r"^\s*(\d+)\s*[:.)-]?\s*(car|large|no|unsure)\b", re.IGNORECASE)


def selected_boxes(src: Path, select: str, buckets: tuple[str, ...] = ("check", "candidate"), app_sites: bool = False):
    """(tile, box) per crop. The sheets are read by a remote model, so sites from the app
    (harvest_app.py) are left out; `app_sites` picks exactly those, to count them."""
    for path in sorted(src.glob("*.json")):
        if is_app_site(path.stem) != app_sites:
            continue
        tile = read_tile(path)
        boxes = [b for b in tile["boxes"] if b.get("origin") == "model"]
        if select == "questions":
            chosen = [b for b in boxes if b["bucket"] in buckets and b.get("decision") is None and not b.get("claude")]
        else:  # unmatched-sure, validation only
            gt = corrected_labels(RAW / tile["image"])
            hits = match([b["corners"] for b in boxes], [c for _, c in gt])
            chosen = [b for b, j in zip(boxes, hits) if j < 0 and BUCKETS.of(b["score"], b["votes"]) == "sure"]
        for b in chosen:
            yield path.stem, b


def cmd_sheets(args) -> None:
    src = AUTOLABEL_EVAL if args.eval else AUTOLABEL
    batch = args.batch or (f"eval-{args.select}" if args.eval else "questions")
    items = list(selected_boxes(src, args.select, tuple(args.buckets)))
    if kept := len(list(selected_boxes(src, args.select, tuple(args.buckets), app_sites=True))):
        print(f"{kept} crops of sites from the app are left out: answer them yourself in the studio")
    if args.sample and len(items) > args.sample:
        items = sorted(random.Random(args.seed).sample(items, args.sample), key=lambda t: (t[0], t[1]["id"]))
    if not items:
        raise SystemExit("nothing to review")
    sealed.refuse(sorted({RAW / f"{stem}.jpg" for stem, _ in items}), "claude_review.py")
    SHEETS.mkdir(parents=True, exist_ok=True)
    for old in SHEETS.glob(f"{batch}_*.png"):
        old.unlink()
    index = {"source": str(src), "sheets": {}}
    tiles: dict[str, Image.Image] = {}
    for s in range(0, len(items), PER_SHEET):
        chunk = items[s : s + PER_SHEET]
        rows = -(-len(chunk) // COLS)
        sheet = Image.new("RGB", (COLS * CELL_PX + (COLS - 1) * 4, rows * CELL_PX + (rows - 1) * 4), (255, 255, 255))
        name = f"{batch}_{s // PER_SHEET + 1:03}"
        entries = []
        for n, (stem, b) in enumerate(chunk, 1):
            if stem not in tiles:
                tiles = {stem: Image.open(RAW / f"{stem}.jpg").convert("RGB")}
            cell = crop_cell(tiles[stem], b["corners"], n)
            sheet.paste(cell, (((n - 1) % COLS) * (CELL_PX + 4), ((n - 1) // COLS) * (CELL_PX + 4)))
            entries.append({"n": n, "tile": stem, "box": b["id"]})
        sheet.save(SHEETS / f"{name}.png")
        index["sheets"][name] = entries
    (SHEETS / f"{batch}.json").write_text(json.dumps(index, indent=1))
    print(f"{len(items)} crops on {len(index['sheets'])} sheets → {SHEETS}/{batch}_*.png")
    print(f"answers go to {ANSWERS}/<sheet>.txt, one line per crop: '<n> car|large|no|unsure'")


def read_answers(batch: str) -> tuple[Path, dict[tuple[str, int], str]]:
    index = json.loads((SHEETS / f"{batch}.json").read_text())
    out = {}
    for name, entries in index["sheets"].items():
        path = ANSWERS / f"{name}.txt"
        if not path.exists():
            continue
        by_n = {}
        for line in path.read_text().splitlines():
            m = LINE.match(line)
            if m:
                by_n[int(m.group(1))] = ANSWER_WORDS[m.group(2).lower()]
        for e in entries:
            if e["n"] in by_n:
                out[(e["tile"], e["box"])] = by_n[e["n"]]
    return Path(index["source"]), out


def cmd_apply(args) -> None:
    batch = args.batch or ("eval-questions" if args.eval else "questions")
    src, answers = read_answers(batch)
    if not answers:
        raise SystemExit(f"no answers for batch '{batch}' in {ANSWERS}")
    changed = decided = 0
    protected = val_sites() | test_sites()
    for stem in sorted({t for t, _ in answers}):
        path = src / f"{stem}.json"
        tile = read_tile(path)
        for b in tile["boxes"]:
            answer = answers.get((stem, b["id"]))
            if answer is None:
                continue
            b["claude"] = answer
            changed += 1
            if args.auto and stem.split("__", 1)[0] in protected:
                continue  # validation and test labels are always yours
            if args.auto and b.get("decision") is None and auto_decision(b) is not None:
                b["decision"] = auto_decision(b)
                b["decidedBy"] = "claude"
                decided += 1
        write_json_atomic(path, tile)
    print(f"{changed} answers stored" + (f", {decided} questions decided by Claude" if args.auto else ""))


def auto_decision(box: dict) -> str | None:
    """What Claude's answer decides without you: only a kind of answer whose precision on
    your labels is at least TRUST at the lower end of its 95 % interval.

    None is good enough so far. "No" on a weak candidate, the best one, matched 59 of 61
    times on validation sites (at least 88.8 %), and on training sites with context crops
    73 of 82 times even where Claude was sure (train_check.py measure, 26 December 2026)."""
    answer = box.get("claude")
    right, asked = MEASURED.get((box["bucket"], answer), (0, 0))
    return answer if wilson_lower(right, asked) >= TRUST else None


def cmd_score(args) -> None:
    batch = args.batch or "eval-questions"
    src, answers = read_answers(batch)
    if not answers:
        raise SystemExit(f"no answers for batch '{batch}'")
    table: dict[tuple[str, str, bool], int] = {}
    for stem in sorted({t for t, _ in answers}):
        tile = read_tile(src / f"{stem}.json")
        gt = corrected_labels(RAW / tile["image"])
        boxes = [b for b in tile["boxes"] if b.get("origin") == "model"]
        hits = dict(zip((b["id"] for b in boxes), match([b["corners"] for b in boxes], [c for _, c in gt])))
        for b in boxes:
            answer = answers.get((stem, b["id"]))
            if answer is None:
                continue
            key = (b["bucket"], answer, hits[b["id"]] >= 0)
            table[key] = table.get(key, 0) + 1
    print(f"{'bucket':10} {'Claude':14} {'your label: vehicle':>20} {'no vehicle':>11}")
    for bucket in ("sure", "check", "candidate"):
        for answer in ("car", "large_vehicle", "no", "unsure"):
            yes, no = table.get((bucket, answer, True), 0), table.get((bucket, answer, False), 0)
            if yes or no:
                print(f"{bucket:10} {answer:14} {yes:20} {no:11}")
    vehicle = sum(v for (_, a, hit), v in table.items() if a in ("car", "large_vehicle") and hit)
    vehicle_all = sum(v for (_, a, _), v in table.items() if a in ("car", "large_vehicle"))
    no_right = sum(v for (_, a, hit), v in table.items() if a == "no" and not hit)
    no_all = sum(v for (_, a, _), v in table.items() if a == "no")
    print(f"\nClaude says vehicle: right {vehicle}/{vehicle_all}   says no: right {no_right}/{no_all}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("sheets", "apply", "score"):
        p = sub.add_parser(name)
        p.add_argument("--eval", action="store_true", help="validation sites (data/autolabel-eval)")
        p.add_argument("--batch", help="batch name (default from the other options)")
        if name == "sheets":
            p.add_argument("--select", choices=["questions", "unmatched-sure"], default="questions")
            p.add_argument("--sample", type=int, help="random sample of this many crops")
            p.add_argument("--buckets", nargs="+", choices=["check", "candidate"], default=["check", "candidate"])
            p.add_argument("--seed", type=int, default=7)
        if name == "apply":
            p.add_argument("--auto", action="store_true", help="let answers decide whose precision is proven (none so far, see auto_decision)")
    args = ap.parse_args()
    {"sheets": cmd_sheets, "apply": cmd_apply, "score": cmd_score}[args.cmd](args)


if __name__ == "__main__":
    main()
