"""The test ledger: every look at the held-out test sites, recorded.

A test score is unbiased only if no decision was made on it. The ledger makes the
number of looks visible (the model card reports it) and lets release_candidate.py
refuse to score the same model file on test twice, so a candidate cannot be
re-exported, re-scored and cherry-picked. Public baselines and evaluate.py runs are
recorded too, but not refused: comparing against a fixed baseline is not tuning.

    python test_ledger.py           # list every look
"""

from __future__ import annotations

import datetime as dt
import json

from common import DATA, test_sites, write_json_atomic

LEDGER = DATA / "studio" / "test-ledger.json"


def entries() -> list[dict]:
    try:
        return json.loads(LEDGER.read_text())
    except (FileNotFoundError, ValueError):
        return []


def record(*, sha256: str | None, weights: str, purpose: str, sites: int, partial: bool, pipeline: str, extra: dict | None = None) -> dict:
    entry = {
        "date": dt.datetime.now().isoformat(timespec="seconds"),
        "sha256": sha256,
        "weights": weights,
        "purpose": purpose,
        "sites": sites,
        "partial": partial,
        "pipeline": pipeline,
        **(extra or {}),
    }
    write_json_atomic(LEDGER, [*entries(), entry])
    return entry


def looks(sha256: str | None, purpose: str | None = None) -> list[dict]:
    return [e for e in entries() if sha256 and e.get("sha256") == sha256 and (purpose is None or e.get("purpose") == purpose)]


def finished_test_sites(dataset_sites: set[str]) -> tuple[set[str], set[str]]:
    """(test sites present in the dataset, test sites still missing)."""
    wanted = test_sites()
    return wanted & dataset_sites, wanted - dataset_sites


def main() -> None:
    rows = entries()
    if not rows:
        print("no looks at the test sites recorded")
        return
    for e in rows:
        sha = (e.get("sha256") or "")[:12]
        print(f"{e['date']}  {e['purpose']:<22} {e['pipeline']:<10} sites {e['sites']:>3}{' (partial)' if e.get('partial') else ''}  {sha}  {e['weights']}")


if __name__ == "__main__":
    main()
