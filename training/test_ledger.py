"""The test ledger: every look at the held-out test sites, recorded.

A test score is unbiased only if no decision was made on it. The ledger makes the
number of looks visible (the model card reports it) and lets release_candidate.py
refuse to score the same model file on test twice, so a candidate cannot be
re-exported, re-scored and cherry-picked. A look counts for the weights (`best.pt`), not
only for the exported file: the same weights give an ONNX file with another hash at every
export. Public baselines and evaluate.py runs are recorded too, but not refused: comparing
against a fixed baseline is not tuning. Every look is followed by a snapshot of the label
history (snapshot.py), so the ledger cannot be edited without a trace.

    python test_ledger.py           # list every look
"""

from __future__ import annotations

import datetime as dt
import json
import os

from common import DATA, test_sites, write_json_atomic

LEDGER = DATA / "studio" / "test-ledger.json"
# Purposes under which release_candidate.py looks at the test sites for a new model.
CANDIDATE_PURPOSES = ("release-candidate", "release-candidate-tiles", "release-candidate-sealed")


def entries() -> list[dict]:
    try:
        return json.loads(LEDGER.read_text())
    except (FileNotFoundError, ValueError):
        return []


def record(*, sha256: str | None, weights: str, purpose: str, sites: int, partial: bool, pipeline: str, weights_sha256: str | None = None, extra: dict | None = None) -> dict:
    """`sha256` is the scored file's; `weights_sha256` that of the best.pt it was exported from."""
    entry = {
        "date": dt.datetime.now().isoformat(timespec="seconds"),
        "sha256": sha256,
        "weightsSha256": weights_sha256,
        "weights": weights,
        "purpose": purpose,
        "sites": sites,
        "partial": partial,
        "pipeline": pipeline,
        **(extra or {}),
    }
    write_json_atomic(LEDGER, [*entries(), entry])
    if not os.environ.get("TRAINING_NO_SNAPSHOT"):
        import snapshot  # noqa: PLC0415

        snapshot.take_or_warn(f"look at the test sites: {purpose}")
    return entry


def looks(sha256: str | None, purpose: str | None = None) -> list[dict]:
    return [e for e in entries() if sha256 and sha256 in (e.get("sha256"), e.get("weightsSha256")) and (purpose is None or e.get("purpose") == purpose)]


def candidate_looks(*hashes: str | None) -> list[dict]:
    """Earlier looks of release_candidate.py at the test sites for any of these files."""
    return [e for e in entries() if e.get("purpose") in CANDIDATE_PURPOSES and {e.get("sha256"), e.get("weightsSha256")} & {h for h in hashes if h}]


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
