"""After the last answer: labels, dataset and numbers of the validation sites in one go.

    python site_check.py finish                      # the model the app ships
    python site_check.py finish --models a.onnx b.onnx --json out.json

1. applies the answers (site_check.apply, a label snapshot first),
2. rebuilds the dataset (make_dataset.py),
3. counts the validation sites with the app's own pipeline (app_benchmark.py).

Exit code 3: answers are missing, nothing was changed. Interrupted, it can simply be started
again. The report holds four counts of the truth per model: before the answers, after them,
and after them if every place "cannot tell" were no vehicle, or were one.
"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import app_benchmark
import site_check as sc
import snapshot
from common import APP_MODELS_DIR, ROOT, sha256_file, write_json_atomic

OPEN = 3
RELEASE_PIN = ROOT.parent / "desktop-app" / "src" / "shared" / "model-release.json"


def shipped_model() -> Path:
    """The exported file whose checksum the app's release pin names."""
    wanted = next(f["sha256"] for f in json.loads(RELEASE_PIN.read_text())["files"] if f["name"].endswith(".onnx"))
    files = [*(ROOT / "export").rglob("*.onnx"), *APP_MODELS_DIR.glob("*.onnx")]
    found = next((f for f in files if sha256_file(f) == wanted), None)
    if found is None:
        raise SystemExit("the shipped model is not on this computer: name one with --models")
    return found


def truths(sites: dict[str, dict]) -> dict[str, dict[str, int]]:
    """Vehicles per site, counted four ways. `sites`: site -> stored answers."""
    out: dict[str, dict[str, int]] = {"before": {}, "after": {}, "unsureNone": {}, "unsureAll": {}}
    for site, data in sites.items():
        after = len(sc.base(site)["vehicles"])
        labelled = sum("vehicle" in i for i in data["ignore"])  # "cannot tell" about a label: it stays, marked
        out["before"][site] = data["applied"]["before"]
        out["after"][site] = after
        out["unsureNone"][site] = after - labelled
        out["unsureAll"][site] = after + len(data["ignore"]) - labelled
    return out


def rows(report: dict, expected: dict[str, int]) -> dict:
    """The benchmark's table against another count of the truth, same sites."""
    per_site = {s: {**v, "expected": expected[s]} for s, v in report["mosaic"]["perSite"].items()}
    picked, table = app_benchmark.choose_threshold({**report, "mosaic": {**report["mosaic"], "perSite": per_site}})
    return {"picked": picked, "vehicles": sum(expected[s] for s in per_site), "rows": table}


def run(models: list[str] | None, out: str | None) -> int:
    onnx = [Path(m) for m in models] if models else [shipped_model()]
    if gone := [str(m) for m in onnx if not m.is_file()]:
        raise SystemExit(f"no such model: {', '.join(gone)}")
    if not app_benchmark.available():  # before the labels change, not after
        raise SystemExit("npm or desktop-app/node_modules missing: run npm ci in desktop-app/")
    try:
        sc.apply(write=False)
    except SystemExit as err:
        print(f"nothing changed: {err}")
        return OPEN
    sc.apply(write=True)
    subprocess.run([sys.executable, "make_dataset.py"], cwd=ROOT, check=True)
    sites = {s: sc.load(s) for s in sc.plan()["sites"]}
    counts = truths(sites)
    report = {
        "at": sc.now(),
        "labels": snapshot.current_id(),
        "control": sc.plan()["controlResult"],
        "changes": {k: sum(d["applied"][k] for d in sites.values()) for k in ("added", "removed", "unsure")},
        "models": [],
    }
    for m in onnx:
        with tempfile.TemporaryDirectory() as tmp:
            measured = app_benchmark.app_benchmark(m, "val", Path(tmp) / "val.json", None, m.parent.name)
        labelled = {s: v["expected"] for s, v in measured["mosaic"]["perSite"].items()}
        if labelled != counts["after"]:
            raise SystemExit("the benchmark and the labels count different vehicles: look before using these numbers")
        report["models"].append({"file": m.name, "sha256": sha256_file(m), "truth": {name: rows(measured, c) for name, c in counts.items()}})
    for target in (sc.CHECK / "result" / "finish.json", *([Path(out)] if out else [])):
        target.parent.mkdir(parents=True, exist_ok=True)
        write_json_atomic(target, report, indent=2)
    for m in report["models"]:
        for name, t in m["truth"].items():
            print(f"\n{m['file']} {m['sha256'][:8]}, {name}: {t['vehicles']} vehicles")
            app_benchmark.print_table(t["rows"], t["picked"])
    return 0
