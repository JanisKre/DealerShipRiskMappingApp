"""Let any vision-language model answer yes/no questions, measure it, and only then trust it.

    python vlm_review.py list                                       # configured reviewers (reviewers.toml)
    python vlm_review.py ask ollama-local --eval --sample 200       # questions on validation tiles, local model
    python vlm_review.py ask claude --eval --sample 200 --allow-remote
    python vlm_review.py score ollama-local                         # its answers against your labels → data/reviews/
    python vlm_review.py ask ollama-local                           # open questions of unfinished sites
    python vlm_review.py apply ollama-local --auto                  # let it decide where `score` showed it is reliable

The same flow works for every provider (reviewers/base.py): OpenAI-compatible
endpoints (OpenAI, Gemini, Ollama, LM Studio, llama.cpp) and Anthropic. Answers are
stored per box under `reviews.<reviewer>`, next to Claude Code's manual answers
(`claude`, claude_review.py), so several reviewers can be compared on the same
questions. Every request is logged to data/reviews/log.jsonl (reviewer, host, model,
crops, tokens, estimated cost) — never the key.

Trust rule (`apply --auto`): a reviewer decides a question without you only for an
answer and a kind of question where `score` measured it on your validation labels
with at least MIN_SCORED answers and a 95 % Wilson lower bound of MIN_LOWER_BOUND
— in practice its "no" on weak candidates and on boxes only the second proposer
found. Never on validation or test sites, and never a "yes": a reviewer's "yes"
stays a hint you see in the studio.

Remote reviewers send the crops (open state orthophotos of OSM dealership sites)
to the provider: refused without --allow-remote. Sites from the app (harvest_app.py)
are left out for them in every case; only a local reviewer sees those.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import random
from pathlib import Path

import reviewers
from common import DATA, RAW, corrected_labels, is_app_site, test_sites, val_sites, write_json_atomic
from geometry import greedy_match
from reviewers.base import ReviewerError
from sheets import PER_SHEET, png_bytes, render_sheet
from tiles import AUTOLABEL, AUTOLABEL_EVAL, read_tile

REVIEWS = DATA / "reviews"
LOG = REVIEWS / "log.jsonl"
MIN_SCORED = 30
MIN_LOWER_BOUND = 0.90


def kind(box: dict) -> str:
    """The kind of question, as scored: who proposed it and how sure that model was."""
    return "second-only" if box.get("proposedBy") == "second" else box.get("bucket", "check")


def questions(src: Path, buckets: tuple[str, ...], reviewer: str, redo: bool, local: bool):
    """(tile, box) per question for this reviewer; without sites from the app unless it is local."""
    for path in sorted(src.glob("*.json")):
        if not local and is_app_site(path.stem):
            continue
        tile = read_tile(path)
        for b in tile["boxes"]:
            if b.get("origin") != "model" or b.get("decision") is not None:
                continue
            if kind(b) not in buckets and b.get("bucket") not in buckets:
                continue
            if not redo and (b.get("reviews") or {}).get(reviewer):
                continue
            yield path.stem, b


def log(entry: dict) -> None:
    REVIEWS.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(json.dumps(entry) + "\n")


def cmd_list(_args) -> None:
    for name in reviewers.names():
        r = reviewers.load(name)
        where = "local" if r.local else f"remote: {r.host}"
        print(f"{name:16} {r.adapter:10} {r.model or '(no model set)':28} {where}")


def cmd_ask(args) -> None:
    r = reviewers.load(args.reviewer)
    if not r.local and not args.allow_remote:
        raise SystemExit(f"{r.id} sends the crops to {r.host}: pass --allow-remote if that is fine (open state orthophotos of OSM sites)")
    src = AUTOLABEL_EVAL if args.eval else AUTOLABEL
    items = list(questions(src, tuple(args.buckets), r.id, args.redo, r.local))
    if not r.local and (kept := len(list(questions(src, tuple(args.buckets), r.id, args.redo, True))) - len(items)):
        print(f"{kept} questions on sites from the app are not sent to {r.host}: answer them yourself or with a local reviewer")
    if args.sample and len(items) > args.sample:
        items = sorted(random.Random(args.seed).sample(items, args.sample), key=lambda t: (t[0], t[1]["id"]))
    if not items:
        raise SystemExit("nothing to ask")
    if not r.local:
        print(f"sending {len(items)} crops in {math.ceil(len(items) / PER_SHEET)} sheets to {r.host} ({r.model})")
    answers: dict[tuple[str, int], str] = {}
    total_cost = 0.0
    for start in range(0, len(items), PER_SHEET):
        chunk = items[start : start + PER_SHEET]
        sheet = render_sheet([(RAW / f"{stem}.jpg", b["corners"]) for stem, b in chunk])
        entry = {"at": dt.datetime.now().isoformat(timespec="seconds"), "reviewer": r.id, "adapter": r.adapter, "model": r.model, "host": r.host, "crops": len(chunk)}
        try:
            result = r.review_sheet(png_bytes(sheet), len(chunk))
        except ReviewerError as err:
            log({**entry, "status": "error", "error": str(err)[:300]})
            raise SystemExit(f"{r.id}: {err}") from None
        cost = r.cost(result.usage)
        total_cost += cost
        log({**entry, "status": "ok", "answered": len(result.answers), "inputTokens": result.usage.input_tokens, "outputTokens": result.usage.output_tokens, "seconds": result.usage.seconds, "costUsd": round(cost, 5)})
        for n, (stem, b) in enumerate(chunk, 1):
            if n in result.answers:
                answers[(stem, b["id"])] = result.answers[n]
        print(f"  sheet {start // PER_SHEET + 1}: {len(result.answers)}/{len(chunk)} answered")
    stamp = dt.datetime.now().isoformat(timespec="seconds")
    for stem in sorted({s for s, _ in answers}):
        path = src / f"{stem}.json"
        tile = read_tile(path)
        for b in tile["boxes"]:
            a = answers.get((stem, b["id"]))
            if a is not None:
                b["reviews"] = {**(b.get("reviews") or {}), r.id: {"answer": a, "at": stamp, "model": r.model}}
        write_json_atomic(path, tile)
    print(f"{len(answers)} answers stored under reviews.{r.id}" + (f", about ${total_cost:.3f}" if total_cost else ""))


def wilson_lower(k: int, n: int, z: float = 1.96) -> float:
    if n == 0:
        return 0.0
    p = k / n
    return (p + z * z / (2 * n) - z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n)


def cmd_score(args) -> None:
    """Per (question kind, answer): how often your label agrees with the reviewer."""
    table: dict[str, dict[str, int]] = {}
    for path in sorted(AUTOLABEL_EVAL.glob("*.json")):
        tile = read_tile(path)
        boxes = [b for b in tile["boxes"] if b.get("origin") == "model" and (b.get("reviews") or {}).get(args.reviewer)]
        if not boxes:
            continue
        truth = [pts for _, pts in corrected_labels(RAW / tile["image"])]
        hits = greedy_match([b["corners"] for b in boxes], truth, 0.5)
        for b, j in zip(boxes, hits):
            answer = b["reviews"][args.reviewer]["answer"]
            key = f"{kind(b)}|{answer}"
            row = table.setdefault(key, {"vehicle": 0, "noVehicle": 0})
            row["vehicle" if j >= 0 else "noVehicle"] += 1
    if not table:
        raise SystemExit(f"no answers of {args.reviewer} on validation tiles — run `ask {args.reviewer} --eval` first")
    rows = []
    for key, row in sorted(table.items()):
        k, answer = key.split("|")
        n = row["vehicle"] + row["noVehicle"]
        right = row["noVehicle"] if answer == "no" else row["vehicle"] if answer in ("car", "large_vehicle") else 0
        rows.append({"kind": k, "answer": answer, "n": n, "right": right, "precision": round(right / n, 4) if n else 0.0, "wilsonLower": round(wilson_lower(right, n), 4)})
    out = REVIEWS / f"score-{args.reviewer}.json"
    write_json_atomic(out, {"reviewer": args.reviewer, "date": dt.date.today().isoformat(), "rows": rows, "minScored": MIN_SCORED, "minLowerBound": MIN_LOWER_BOUND}, indent=1)
    print(f"{'kind':12} {'answer':14} {'n':>5} {'right':>6} {'precision':>10} {'95 % lower':>11} trusted")
    for row in rows:
        trusted = row["answer"] == "no" and row["n"] >= MIN_SCORED and row["wilsonLower"] >= MIN_LOWER_BOUND
        print(f"{row['kind']:12} {row['answer']:14} {row['n']:5} {row['right']:6} {row['precision']:10.1%} {row['wilsonLower']:11.1%} {'yes' if trusted else ''}")
    print(f"→ {out}")


def decidable_kinds(reviewer: str) -> set[str]:
    path = REVIEWS / f"score-{reviewer}.json"
    if not path.exists():
        return set()
    rows = json.loads(path.read_text())["rows"]
    return {r["kind"] for r in rows if r["answer"] == "no" and r["n"] >= MIN_SCORED and r["wilsonLower"] >= MIN_LOWER_BOUND}


def cmd_apply(args) -> None:
    if not args.auto:
        raise SystemExit("answers are stored as hints already (the studio shows them); pass --auto to let trusted answers decide")
    decidable = decidable_kinds(args.reviewer)
    if not decidable:
        raise SystemExit(f"{args.reviewer} is not trusted for any kind of question yet — `score {args.reviewer}` first (needs ≥ {MIN_SCORED} scored answers)")
    protected = val_sites() | test_sites()
    decided = 0
    for path in sorted(AUTOLABEL.glob("*.json")):
        if path.stem.split("__", 1)[0] in protected:
            continue  # validation and test labels are always yours
        tile = read_tile(path)
        changed = False
        for b in tile["boxes"]:
            review = (b.get("reviews") or {}).get(args.reviewer)
            if not review or b.get("decision") is not None or b.get("origin") != "model":
                continue
            if review["answer"] == "no" and kind(b) in decidable:
                b.update(decision="no", decidedBy=f"reviewer:{args.reviewer}", decidedAt=dt.datetime.now().isoformat(timespec="seconds"))
                decided += 1
                changed = True
        if changed:
            write_json_atomic(path, tile)
    print(f"{decided} questions decided by {args.reviewer} (only 'no' on: {', '.join(sorted(decidable)) or 'nothing'})")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    a = sub.add_parser("ask")
    a.add_argument("reviewer")
    a.add_argument("--eval", action="store_true", help="questions on validation tiles (data/autolabel-eval), to score the reviewer")
    a.add_argument("--buckets", nargs="+", default=["candidate", "second-only", "check"], help="kinds of question: candidate, check, second-only")
    a.add_argument("--sample", type=int)
    a.add_argument("--seed", type=int, default=7)
    a.add_argument("--redo", action="store_true", help="ask again where this reviewer already answered")
    a.add_argument("--allow-remote", action="store_true", help="allow sending crops to a non-local provider")
    s = sub.add_parser("score")
    s.add_argument("reviewer")
    p = sub.add_parser("apply")
    p.add_argument("reviewer")
    p.add_argument("--auto", action="store_true", help="let the trusted answers decide")
    args = ap.parse_args()
    try:
        {"list": cmd_list, "ask": cmd_ask, "score": cmd_score, "apply": cmd_apply}[args.cmd](args)
    except ReviewerError as err:
        raise SystemExit(str(err)) from None


if __name__ == "__main__":
    main()
