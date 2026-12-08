"""Provider-open crop reviewers (see reviewers/base.py and training/reviewers.toml)."""

from __future__ import annotations

import tomllib
from pathlib import Path

from reviewers.base import Reviewer, ReviewerError

CONFIG = Path(__file__).resolve().parent.parent / "reviewers.toml"


def load(name: str, config: Path = CONFIG) -> Reviewer:
    data = tomllib.loads(config.read_text())
    entry = data.get("reviewer", {}).get(name)
    if entry is None:
        known = ", ".join(sorted(data.get("reviewer", {})))
        raise ReviewerError(f"no reviewer {name!r} in {config.name} (known: {known})")
    return Reviewer(
        id=name,
        adapter=entry["adapter"],
        model=entry.get("model", ""),
        base_url=entry.get("base_url", ""),
        key_env=entry.get("key_env") or None,
        price_in=float(entry.get("price_in", 0)),
        price_out=float(entry.get("price_out", 0)),
        timeout=float(entry.get("timeout", 120)),
    )


def names(config: Path = CONFIG) -> list[str]:
    return sorted(tomllib.loads(config.read_text()).get("reviewer", {}))
