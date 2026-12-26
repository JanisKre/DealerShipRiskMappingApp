"""Experiment log: what a training is meant to show, written down before it runs.

    python experiment.py open --question "Do seam crops lower the count error?" \\
        --change "make_dataset.py --seam-crops" --baseline cand-2026-12-s0 --seeds 0 1 2 \\
        --expected "-0.5 points WAPE" --stop-if "mean of the seeds not better than the baseline"
    python train_candidates.py --tag 2027-01 --seeds 0 1 2      # belongs to the open entry
    python experiment.py close E-001 --decision rejected --lesson "one sentence"
    python experiment.py list                                   # also: verify, render

With under thirty validation sites a difference of one point in WAPE can be chance. Whoever
sees the numbers first and picks the rule afterwards will find an improvement in noise. So
hypothesis, metric and stop rule are fixed first: `train.py --recipe release` refuses to
start without an open entry (a run with `--smoke` needs none and can never be released).

The metric is always the same: WAPE of the app's pipeline on the validation sites
(app_benchmark.py, rescore.py), each run at the threshold the release rule picks. `close`
reads those files, compares the runs with the baseline site by site and stores the result; it
refuses a comparison of numbers that were measured against different labels.

With several runs on a side the errors of the seeds are averaged per site first. Next to
WAPE, `compare` looks at the misplaced vehicles, missed plus spurious per labelled vehicle:
the two cancel in a count, so their sum moves less by chance. Its verdict is

* `better` when either interval lies below 0, the misplaced one by at least MIN_GAIN points
  on average, and WAPE is not worse by more than SEED_SD;
* `worse` in the mirrored case, `not shown` otherwise.

The intervals resample sites, not seeds: one seed a side says little, whatever its interval.

The log is data/studio/experiments.jsonl: one line per event, never rewritten. Each line
holds the hash of the line before it (`verify`), and every snapshot of the label history
(snapshot.py) includes the file. It stays on this machine; `render` prints a table without
site ids for the docs.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import statistics

import passport
import snapshot
import stats
from app_benchmark import choose_threshold, per_site
from common import DATA, RUNS, dataset_record, sha256_file
from site_score import paired

LOG = DATA / "studio" / "experiments.jsonl"
EVALS = DATA / "studio" / "evals"
DECISIONS = ("adopted", "rejected", "unclear", "aborted")
MIN_GAIN = 0.5  # points of misplaced vehicles a change has to save to be worth a new recipe
SEED_SD = 0.4  # points of WAPE two seeds of one recipe differ by (standard deviation, Dec 2026)
ADOPT_IF = "the paired 95 % interval against the baseline lies entirely below 0"
# Never in a table that may be published.
PRIVATE_TEXT = re.compile(r"\b[A-Z]{2}-(?:osm|app|neg)\w+|/(?:Users|home)/|[A-Za-z]:\\")


def lines() -> list[str]:
    return LOG.read_text(encoding="utf-8").splitlines() if LOG.exists() else []


def entries() -> dict[str, dict]:
    """Experiments by id, each with everything logged about it."""
    out: dict[str, dict] = {}
    for line in lines():
        event = json.loads(line)
        out.setdefault(event["id"], {}).update({k: v for k, v in event.items() if k != "prevSha256"})
    return out


def append(event: dict) -> None:
    before = lines()
    event = {**event, "prevSha256": hashlib.sha256(before[-1].encode()).hexdigest() if before else None}
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(json.dumps(event, ensure_ascii=False) + "\n")


def broken_lines() -> list[int]:
    """Line numbers that do not follow from the line before them."""
    out, previous = [], None
    for n, line in enumerate(lines(), 1):
        want = hashlib.sha256(previous.encode()).hexdigest() if previous is not None else None
        if json.loads(line).get("prevSha256") != want:
            out.append(n)
        previous = line
    return out


def require_open(wanted: str | None = None) -> str:
    """The id of the open experiment a training belongs to."""
    open_ids = [i for i, e in entries().items() if e["state"] == "registered"]
    if wanted:
        if wanted not in open_ids:
            raise SystemExit(f"{wanted} is not an open experiment (open: {', '.join(open_ids) or 'none'})")
        return wanted
    if len(open_ids) == 1:
        return open_ids[0]
    if not open_ids:
        raise SystemExit("no open experiment: write down what this training should show first (experiment.py open), or use --smoke for a test run")
    raise SystemExit(f"several experiments are open: name one with --experiment ({', '.join(open_ids)})")


def runs_of(experiment: str) -> list[str]:
    """Finished runs whose passport names this experiment."""
    found = (p.parent.name for p in RUNS.glob("*/passport.json"))
    return sorted(r for r in found if (p := passport.load(r)) and p.get("experiment") == experiment and not passport.unfinished(p) and not p.get("smoke"))


def eval_path(run: str):
    return EVALS / f"app-{run}-val.json"


def measured(run: str) -> tuple[dict, dict[str, int], dict[str, int]]:
    """(numbers at the threshold the rule picks, expected and predicted count per site)."""
    path = eval_path(run)
    if not path.exists():
        raise SystemExit(f"{run} was not measured with the app's pipeline yet: train_candidates.py --skip-trained, or app_benchmark.py --json {path}")
    report = json.loads(path.read_text())
    if report.get("split") != "val":
        raise SystemExit(f"{path.name} is not a validation report")
    conf, rows = choose_threshold(report)
    row = next(r for r in rows if r["conf"] == conf)
    return {"run": run, "weightsSha256": report.get("weightsSha256"), "datasetSha256": report.get("datasetSha256"), **row}, *per_site(report, conf)


def baseline_runs(entry: dict) -> list[str]:
    """The runs an experiment compares with; entries from before 27 Dec 2026 name one."""
    return entry.get("baselineRuns") or ([entry["baseline"]["run"]] if entry.get("baseline") else [])


def errors(run: str) -> tuple[dict[str, int], dict[str, dict[str, float]]]:
    """(labelled vehicles per site, error per site by kind) at the threshold the rule picks."""
    report = json.loads(eval_path(run).read_text())
    _, expected, predicted = measured(run)
    conf = choose_threshold(report)[0]
    found = {"count": {s: abs(predicted[s] - expected[s]) for s in expected}}
    sites = report["mosaic"]["perSite"]
    if all(row.get("missed") for row in sites.values()):
        key = next(k for k in next(iter(sites.values()))["missed"] if abs(float(k) - conf) < 1e-9)
        found["misplaced"] = {s: row["missed"][key] + row["spurious"][key] for s, row in sites.items()}
    return expected, found


def compare(runs: list[str], baselines: list[str]) -> dict:
    """Runs against baselines on the same sites, in points of the labelled vehicles
    (negative: the runs are better), with a 95 % bootstrap interval over sites."""
    ours, theirs = [errors(r) for r in runs], [errors(r) for r in baselines]
    expected = ours[0][0]
    if any(e != expected for e, _ in (*ours, *theirs)):
        raise SystemExit(f"{', '.join(runs)} and {', '.join(baselines)} were measured against different labels or sites: run rescore.py first")
    per_vehicle = 100 * len(expected) / (sum(expected.values()) or 1)

    def difference(kind: str) -> dict | None:
        if any(kind not in found for _, found in (*ours, *theirs)):
            return None
        d = [statistics.mean(f[kind][s] for _, f in ours) - statistics.mean(f[kind][s] for _, f in theirs) for s in sorted(expected)]
        p = paired(d)
        return {"points": round(p["mean"] * per_vehicle, 2), "interval": [round(v * per_vehicle, 2) for v in p["interval"]]}

    count, misplaced = difference("count"), difference("misplaced")
    out = {"runs": len(runs), "baselines": len(baselines), **count, "misplaced": misplaced}
    return {**out, "verdict": verdict(count, misplaced)}


def verdict(count: dict, misplaced: dict | None) -> str:
    for word, sign in (("better", 1), ("worse", -1)):
        def below(d: dict) -> bool:
            return max(sign * v for v in d["interval"]) < 0

        moved = below(count) or (misplaced is not None and below(misplaced) and sign * misplaced["points"] <= -MIN_GAIN)
        if moved and sign * count["points"] <= SEED_SD:
            return word
    return "not shown"


def result(runs: list[str], baselines: list[str]) -> dict:
    rows = []
    baseline = baselines[0] if baselines else None
    base = measured(baseline) if baseline else None
    for run in runs:
        row, expected, predicted = measured(run)
        if base:
            if base[1] != expected:
                raise SystemExit(f"{run} and {baseline} were measured against different labels or sites: measure the baseline again on the current dataset")
            paired = stats.paired_difference(expected, predicted, base[2], sorted(expected))
            row["paired"] = {k: paired[k] for k in ("meanAbsErrorDifference", "interval", "detectableDifference")}
        rows.append(row)
    wapes = [r["wape"] for r in rows]
    return {
        "metric": "WAPE",
        "pipeline": "app-mosaic",
        "split": "val",
        "runs": rows,
        "wapeMean": round(statistics.mean(wapes), 4) if wapes else None,
        "baseline": base[0] if base else None,
        "comparison": compare(runs, baselines) if baselines else None,
    }


def cmd_open(args) -> None:
    known = entries()
    number = max((int(i.split("-")[1]) for i in known), default=0) + 1
    base = None
    baselines = [] if args.baseline == ["none"] else args.baseline
    for run in baselines:
        weights = RUNS / run / "weights" / "best.pt"
        if not weights.exists():
            raise SystemExit(f"no run {run}; pass --baseline none if there is nothing to compare with")
        base = base or {"run": run, "weightsSha256": sha256_file(weights)}
    words = set(re.findall(r"--[a-z-]+|\w+\.py", args.change))
    similar = [i for i, e in known.items() if words & set(re.findall(r"--[a-z-]+|\w+\.py", e.get("change", "")))]
    entry = {
        "id": f"E-{number:03d}",
        "state": "registered",
        "registered": dt.datetime.now().isoformat(timespec="seconds"),
        "question": args.question,
        "change": args.change,
        "baseline": base,
        "baselineRuns": baselines,
        "metric": "WAPE",
        "pipeline": "app-mosaic",
        "split": "val",
        "seeds": args.seeds,
        "expected": args.expected,
        "adoptIf": args.adopt_if,
        "stopIf": args.stop_if,
        "ifUnclear": "keep the simpler recipe",
        "similarTo": similar,
        **dataset_record(),
    }
    append(entry)
    snapshot.take_or_warn(f"experiment {entry['id']} registered")
    print(f"{entry['id']} registered: {args.question}")
    for i in similar:
        print(f"  tried before: {i} {known[i]['question']} → {known[i].get('decision', 'open')}{': ' + known[i]['lesson'] if known[i].get('lesson') else ''}")


def cmd_close(args) -> None:
    entry = entries().get(args.id)
    if entry is None or entry["state"] != "registered":
        raise SystemExit(f"{args.id} is not an open experiment")
    runs = args.runs or runs_of(args.id)
    if not runs and args.decision != "aborted":
        raise SystemExit(f"no finished run belongs to {args.id}: name them with --runs, or close it as aborted")
    found = result(runs, baseline_runs(entry)) if runs and args.decision != "aborted" else None
    trained = [r for r in runs if passport.load(r)]  # a way of counting (rescore.py) has no seed of its own
    missing = [s for s in entry["seeds"] if (trained or not runs) and not any(((passport.load(r) or {}).get("train") or {}).get("seed") == s for r in runs)]
    append({
        "id": args.id,
        "state": "closed",
        "closed": dt.datetime.now().isoformat(timespec="seconds"),
        "runs": runs,
        "result": found,
        "seedsNotRun": missing,
        "decision": args.decision,
        "lesson": args.lesson,
        "deviations": args.deviations,
    })
    snapshot.take_or_warn(f"experiment {args.id} closed")
    print(f"{args.id} closed: {args.decision}")
    for row in (found or {}).get("runs", []):
        vs = f", against the baseline {row['paired']['meanAbsErrorDifference']:+.2f} vehicles per site ({row['paired']['interval'][0]:+.2f} … {row['paired']['interval'][1]:+.2f})" if "paired" in row else ""
        print(f"  {row['run']}: WAPE {row['wape']:.2%}, bias {row['bias']:+.2%} at {row['conf']}{vs}")
    if c := (found or {}).get("comparison"):
        for name, d in (("WAPE", c), ("misplaced", c["misplaced"])):
            if d:
                print(f"  {name}: {d['points']:+.2f} points against the baseline ({d['interval'][0]:+.2f} … {d['interval'][1]:+.2f})")
        print(f"  verdict of the numbers: {c['verdict']}")
    if missing:
        print(f"  note: seeds {', '.join(map(str, missing))} were planned and did not run (recorded)")
    print(f"  the rule was: adopt if {entry['adoptIf']}; stop if {entry['stopIf']}")


def table() -> str:
    out = ["| Id | Question | Change | Adopt if | WAPE (validation) | Decision | Lesson |", "|---|---|---|---|---|---|---|"]
    for i, e in entries().items():
        found = e.get("result") or {}
        base = found.get("baseline")
        wape = f"{found['wapeMean']:.2%}" + (f" (baseline {base['wape']:.2%})" if base else "") if found.get("wapeMean") is not None else "–"
        cells = (i, e["question"], e["change"], e["adoptIf"], wape, e.get("decision", "open"), e.get("lesson") or "–")
        out.append("| " + " | ".join(str(c).replace("|", "\\|").replace("\n", " ") for c in cells) + " |")
    text = "\n".join(out) + "\n"
    if PRIVATE_TEXT.search(text):
        raise SystemExit("an entry names a site or a local path; the table is not written")
    return text


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    o = sub.add_parser("open", help="write down an experiment before it runs")
    o.add_argument("--question", required=True)
    o.add_argument("--change", required=True, help="the one thing that differs from the baseline, best as the option that does it")
    o.add_argument("--baseline", nargs="+", required=True, help="run to compare with, several seeds of it, or none")
    o.add_argument("--stop-if", required=True, help="when the idea is dropped")
    o.add_argument("--adopt-if", default=ADOPT_IF)
    o.add_argument("--expected", help="the size of the effect you expect")
    o.add_argument("--seeds", type=int, nargs="+", default=[0, 1, 2])
    c = sub.add_parser("close", help="read the measurements and record the decision")
    c.add_argument("id")
    c.add_argument("--decision", choices=DECISIONS, required=True)
    c.add_argument("--lesson", required=True, help="one sentence")
    c.add_argument("--runs", nargs="+", help="default: the finished runs whose passport names the experiment")
    c.add_argument("--deviations", default="none", help="what was done differently from the plan")
    sub.add_parser("list")
    sub.add_parser("verify")
    sub.add_parser("render", help="the log as a Markdown table, without site ids")
    args = ap.parse_args()
    if args.cmd == "open":
        cmd_open(args)
    elif args.cmd == "close":
        cmd_close(args)
    elif args.cmd == "verify":
        if broken := broken_lines():
            raise SystemExit(f"the log was changed: line {', '.join(map(str, broken))} does not follow from the one before")
        print(f"{len(lines())} lines, unbroken")
    elif args.cmd == "render":
        print(table(), end="")
    else:
        for i, e in entries().items():
            print(f"{i}  {e.get('decision', 'open'):9} {e['question']}")


if __name__ == "__main__":
    main()
