"""The sealed test set: new sites that no model and no AI sees before the final score.

    python sealed.py draw ../datasets/data/car_dealerships_germany_500.csv --avoid avoid.csv
    python sealed.py fetch            # tiles from the open state services, under neutral names
    python sealed.py check            # technical check only: complete, size, coverage, copies, licence
    python sealed.py release-tasks    # hands the sites to the studio's task list
    python sealed.py verify           # recomputes the draw from the stored seed, compares every hash
    python sealed.py status           # what is loaded, clicked and scored

Why sealed: a test number is honest only if nothing was decided on these sites. So

* the sites are drawn at random, per state in proportion to what is left of the public list, and
  at least 400 m from every train, validation and test site and from sites shown or counted
  elsewhere (--avoid);
* the draw happens once. Seed, sites, order and sections are fixed in data/sealed/private.json
  (mode 0600) before a tile is loaded. Its SHA-256 (`commitment`) goes into the public method note;
  the seed and the sites do not, because the list and this code are public and would give them away;
* tiles are called T001__0_0.jpg. common.site_of() stops for such a name, so no script can train on
  them, pre-label them or show them to a reviewer; make_dataset.py also knows them by content and by
  place, whatever they are called (`refuse`);
* a person counts two of the nine sections of each site by clicking, without any proposal.
  sealed_score.py compares the clicks with the model exactly once.

The images are for a person's eyes. AI agents: do not open anything in data/sealed/raw.
Method and limits: docs/vehicle-model-sealed-test.md.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import functools
import hashlib
import json
import random
import secrets
from collections import defaultdict
from pathlib import Path

from common import DATA, SEALED, SEALED_KEY, TILE_PX, sha256_file, write_json_atomic

PRIVATE = SEALED / "private.json"
TILES = SEALED / "raw"
HASHES = SEALED / "tiles.sha256"
CHECKED = SEALED / "check.json"
META = SEALED / "tile_meta.csv"
SCORED = SEALED / "SCORED.json"
MARKER = SEALED / "SEALED"
TASKS = DATA / "site-tasks"
GRID = 3
MIN_DISTANCE_M = 400.0
MAX_PLAIN = 0.02  # share of a tile without coverage
# Fixed by simulation before the draw (docs/vehicle-model-sealed-test.md).
SITES = 60
SECTIONS = 2
REPEAT_SHARE = 0.10
MIN_SITES = 45
NOTE = "Sealed test set. For a person's eyes only: no model, no AI and no script may open these tiles before the final score (training/sealed.py).\n"


def read(path: Path, default):
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        return default


def private() -> dict:
    data = read(PRIVATE, None)
    if data is None:
        raise SystemExit("no sealed set yet (sealed.py draw)")
    return data


def commitment(data: dict) -> str:
    """One hash over everything that was fixed at the draw."""
    return hashlib.sha256(json.dumps(data["draw"], sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


# --- keeping others away ------------------------------------------------------------------


def distance_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    from select_sites import distance_m as metres  # noqa: PLC0415 — select_sites reads sealed_places from here

    return metres(a, b)


def sealed_places() -> list[tuple[float, float]]:
    data = read(PRIVATE, None)
    return [(s["lat"], s["lon"]) for s in data["draw"]["sites"]] if data else []


def near_sealed(lat: float, lon: float) -> bool:
    return any(distance_m((lat, lon), p) < MIN_DISTANCE_M for p in sealed_places())


@functools.lru_cache(maxsize=2)
def _hashes(_stamp: int) -> frozenset[str]:
    return frozenset(line.split("  ", 1)[0] for line in HASHES.read_text().splitlines() if line)


def tile_hashes() -> frozenset[str]:
    return _hashes(HASHES.stat().st_mtime_ns) if HASHES.exists() else frozenset()


def refuse(images: list[Path], what: str, places: list[tuple[str, float, float]] = ()) -> None:
    """Stops when a sealed tile is among `images` (by name, or by content under another name) or
    a site of `places` (id, lat, lon) lies on or next to a sealed one."""
    named = [p for p in images if SEALED_KEY.match(p.name)]
    known = tile_hashes()
    copied = [p for p in images if known and p not in named and p.is_file() and sha256_file(p) in known]
    if named or copied:
        raise SystemExit(f"{what}: {len(named) + len(copied)} tiles belong to the sealed test set — nothing was done (sealed.py)")
    if near := [i for i, lat, lon in places if near_sealed(lat, lon)]:
        raise SystemExit(f"{what}: {len(near)} sites lie within {MIN_DISTANCE_M:.0f} m of a sealed test site — nothing was done (sealed.py)")


# --- the draw ------------------------------------------------------------------------------


def read_places(path: Path) -> list[tuple[float, float]]:
    with path.open(newline="", encoding="utf-8-sig") as f:
        return [(float(r["lat"]), float(r["lon"])) for r in csv.DictReader(f)]


def eligible(dealers: Path, avoid: list[tuple[float, float]], known_ids: set[str]) -> dict[str, list[dict]]:
    """What is left of the public list, per state, in the order of the list's ids."""
    from fetch_tiles import SERVICES  # noqa: PLC0415
    from select_sites import EXCLUDE, STATE_CODES  # noqa: PLC0415

    out: dict[str, list[dict]] = defaultdict(list)
    with dealers.open(newline="", encoding="utf-8-sig") as f:
        for r in sorted(csv.DictReader(f), key=lambda r: int(r["OSM ID"])):
            state, at = STATE_CODES.get(r["Federal State"]), (float(r["Latitude"]), float(r["Longitude"]))
            if state not in SERVICES or f"osm{r['OSM ID']}" in known_ids:
                continue
            if EXCLUDE.search(r["Dealership Name"]) or EXCLUDE.search(r.get("Brand", "")):
                continue
            if any(distance_m(at, p) < MIN_DISTANCE_M for p in avoid):
                continue
            out[state].append({"id": f"osm{r['OSM ID']}", "state": state, "lat": at[0], "lon": at[1]})
    return dict(out)


def quotas(sizes: dict[str, int], count: int) -> dict[str, int]:
    """Largest remainder: `count` split over the states in proportion to their sizes."""
    total = sum(sizes.values())
    exact = {s: count * n / total for s, n in sizes.items()}
    out = {s: int(v) for s, v in exact.items()}
    for s in sorted(exact, key=lambda s: (out[s] - exact[s], s))[: count - sum(out.values())]:
        out[s] += 1
    return out


def choose(pool: dict[str, list[dict]], seed: str, count: int, sections: int, repeat_share: float) -> dict:
    """Sites, order, sections and repeats; the same for the same pool and seed."""
    rng = random.Random(seed)
    shuffled = {s: rng.sample(rows, len(rows)) for s, rows in sorted(pool.items())}
    want = quotas({s: len(rows) for s, rows in shuffled.items()}, count)
    taken: list[dict] = []
    for state, rows in shuffled.items():
        n = 0
        for r in rows:
            if n == want[state]:
                break
            if all(distance_m((r["lat"], r["lon"]), (t["lat"], t["lon"])) >= MIN_DISTANCE_M for t in taken):
                taken.append(r)
                n += 1
        if n < want[state]:
            raise SystemExit(f"{state}: only {n} of {want[state]} sites are far enough apart")
    # A random order makes every first part of the list a random sample, so stopping early is allowed.
    rng.shuffle(taken)
    sites = [{"key": f"T{i:03d}", **r, "sections": sorted(rng.sample(range(GRID * GRID), sections))} for i, r in enumerate(taken, 1)]
    # Repeats come from the first MIN_SITES sites, so they exist whenever the work stops.
    places = [(s["key"], c) for s in sites[: min(MIN_SITES, len(sites))] for c in s["sections"]]
    repeat = sorted(rng.sample(places, min(len(places), round(repeat_share * count * sections))))
    rng.shuffle(repeat)
    return {"sites": sites, "repeat": [list(r) for r in repeat]}


def known_sites() -> tuple[list[tuple[float, float]], set[str]]:
    from select_sites import read_existing  # noqa: PLC0415

    rows = read_existing(DATA / "sites.csv")
    if not rows:
        raise SystemExit(f"{DATA / 'sites.csv'} is missing: without it the draw could hit a training site")
    return [(float(r["lat"]), float(r["lon"])) for r in rows], {r["id"] for r in rows}


def draw(dealers: Path, avoid_files: list[Path], *, count: int = SITES, sections: int = SECTIONS, repeat_share: float = REPEAT_SHARE, seed: str | None = None) -> dict:
    if PRIVATE.exists():
        raise SystemExit(f"already drawn: {PRIVATE} (a second draw would let someone pick the sites)")
    places, ids = known_sites()
    avoid = places + [p for f in avoid_files for p in read_places(f)]
    pool = eligible(dealers, avoid, ids)
    seed = seed or secrets.token_hex(16)
    chosen = choose(pool, seed, count, sections, repeat_share)
    data = {
        "draw": {
            "formatVersion": 1,
            "drawn": dt.datetime.now().isoformat(timespec="seconds"),
            "seed": seed,
            "count": count,
            "sectionsPerSite": sections,
            "repeatShare": repeat_share,
            "minSites": MIN_SITES,
            "minDistanceM": MIN_DISTANCE_M,
            "dealersSha256": sha256_file(dealers),
            "knownSites": len(ids),
            # The draw depends on these places, so they are part of what is fixed.
            "avoid": sorted([list(p) for p in avoid]),
            "pool": {s: len(rows) for s, rows in sorted(pool.items())},
            **chosen,
        }
    }
    data["commitment"] = commitment(data)
    SEALED.mkdir(parents=True, exist_ok=True)
    SEALED.chmod(0o700)
    MARKER.write_text(NOTE)
    write_json_atomic(PRIVATE, data)
    PRIVATE.chmod(0o600)
    return data


def redraw_problems(dealers: Path) -> list[str]:
    """Whether the stored draw is what its seed gives, and was not changed since."""
    data = private()
    d = data["draw"]
    out = [] if commitment(data) == data["commitment"] else ["private.json was changed after the draw"]
    if sha256_file(dealers) != d["dealersSha256"]:
        return [*out, "the public list is not the one of the draw"]
    _, ids = known_sites()
    pool = eligible(dealers, [tuple(p) for p in d["avoid"]], ids - {s["id"] for s in d["sites"]})
    again = choose(pool, d["seed"], d["count"], d["sectionsPerSite"], d["repeatShare"])
    if again != {"sites": d["sites"], "repeat": d["repeat"]}:
        out.append("the seed gives another draw")
    return out


# --- tiles -----------------------------------------------------------------------------------


def tile_names(key: str) -> list[str]:
    return [f"{key}__{r}_{c}.jpg" for r in range(GRID) for c in range(GRID)]


def fetch() -> int:
    """Loads the missing tiles. Returns the number that failed."""
    import fetch_tiles  # noqa: PLC0415

    if SCORED.exists():
        raise SystemExit("this set was scored; its tiles do not change any more")
    TILES.mkdir(parents=True, exist_ok=True)
    failed = 0
    sites = private()["draw"]["sites"]
    for i, s in enumerate(sites, 1):
        done, errors = fetch_tiles.fetch_site(s["state"], s["lat"], s["lon"], TILES, s["key"], meta=META, sealed=True)
        failed += len(errors)
        for name, err in errors:
            print(f"  {name}: {err}")
        print(f"[{i}/{len(sites)}] {s['key']}: {done} loaded")
    return failed


def plain_share(img) -> float:
    """Share of the 16 px blocks that are pure white or pure black: what a service sends where it
    has no image. Overexposed roofs can be one flat colour too, but not this one."""
    import numpy as np  # noqa: PLC0415

    n = TILE_PX // 16
    blocks = np.asarray(img).reshape(n, 16, n, 16, 3).swapaxes(1, 2).reshape(n * n, -1)
    return float(((blocks.min(axis=1) == 255) | (blocks.max(axis=1) == 0)).mean())


def check() -> dict:
    """Technical check of the files. Looks at no content beyond flat colour and size."""
    from PIL import Image  # noqa: PLC0415

    from fetch_tiles import SERVICES, looks_empty, read_tile_meta  # noqa: PLC0415
    from licences import IMAGERY  # noqa: PLC0415

    sites = private()["draw"]["sites"]
    meta = read_tile_meta(META)
    problems, hashes, seen = [], {}, {}
    for s in sites:
        for name in tile_names(s["key"]):
            path = TILES / name
            if not path.exists():
                problems.append(f"{name}: missing")
                continue
            digest = hashes[name] = sha256_file(path)
            if digest in seen:
                problems.append(f"{name}: same image as {seen[digest]}")
            seen[digest] = name
            with Image.open(path) as im:
                im.load()
                if im.format != "JPEG" or im.size != (TILE_PX, TILE_PX) or im.mode != "RGB":
                    problems.append(f"{name}: {im.format} {im.size} {im.mode}")
                    continue
                if im.getexif() or im.info.get("comment"):
                    problems.append(f"{name}: holds metadata")
                if looks_empty(im) or plain_share(im) > MAX_PLAIN:
                    problems.append(f"{name}: blank, or partly without coverage")
            row = meta.get(name)
            url, layer, licence = SERVICES[s["state"]][1].split("?", 1)[0], str(SERVICES[s["state"]][2]), SERVICES[s["state"]][4]
            if not row or (row["state"], row["service"], row["layer"], row["licence"]) != (s["state"], url, layer, licence):
                problems.append(f"{name}: not recorded as loaded from the service of its state")
    extra = sorted(p.name for p in TILES.glob("*") if p.name not in hashes) if TILES.exists() else []
    problems += [f"{name}: does not belong to the set" for name in extra]
    before = {line.split("  ", 1)[1]: line.split("  ", 1)[0] for line in HASHES.read_text().splitlines()} if HASHES.exists() else {}
    problems += [f"{name}: changed since the last check" for name, digest in hashes.items() if before.get(name, digest) != digest]
    if not before and not problems:
        HASHES.write_text("".join(f"{digest}  {name}\n" for name, digest in sorted(hashes.items())))
    licences = {s["state"]: {"licence": IMAGERY[s["state"]][0], "verified": IMAGERY[s["state"]][3]} for s in sites}
    result = {"checked": dt.datetime.now().isoformat(timespec="seconds"), "tiles": len(hashes), "expected": len(sites) * GRID**2, "problems": problems, "licences": dict(sorted(licences.items()))}
    write_json_atomic(CHECKED, result)
    return result


# --- the studio's tasks -------------------------------------------------------------------------


def set_name(data: dict | None = None) -> str:
    return "sealed-" + (data or private())["draw"]["drawn"][:7]


def release_tasks() -> Path:
    """The plan the studio shows (phase 1's format): keys and sections only, no place, state or count."""
    if not HASHES.exists() or read(CHECKED, {}).get("problems"):
        raise SystemExit("the tiles are not checked (sealed.py check)")
    data = private()
    path = TASKS / set_name(data) / "plan.json"
    plan = {
        "formatVersion": 1,
        "kind": "blind",
        "title": "Neue Testorte",
        "tiles": str(TILES.relative_to(DATA)),
        "sites": [s["key"] for s in data["draw"]["sites"]],
        "sections": {s["key"]: s["sections"] for s in data["draw"]["sites"]},
        "repeat": data["draw"]["repeat"],
        "minSites": data["draw"]["minSites"],
    }
    if path.exists() and read(path, None) != plan:
        raise SystemExit(f"{path} differs from the draw — it is not overwritten")
    write_json_atomic(path, plan)
    return path


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("draw")
    d.add_argument("dealers", type=Path)
    d.add_argument("--avoid", type=Path, nargs="+", default=[], help="CSV files with lat,lon of places to stay away from")
    sub.add_parser("fetch")
    sub.add_parser("check")
    sub.add_parser("release-tasks")
    v = sub.add_parser("verify")
    v.add_argument("dealers", type=Path)
    sub.add_parser("status")
    args = ap.parse_args()
    if args.cmd == "draw":
        data = draw(args.dealers, args.avoid)
        states = defaultdict(int)
        for s in data["draw"]["sites"]:
            states[s["state"]] += 1
        print(f"{len(data['draw']['sites'])} of {sum(data['draw']['pool'].values())} eligible sites drawn:", ", ".join(f"{k} {n}" for k, n in sorted(states.items())))
        print("commitment", data["commitment"])
    elif args.cmd == "fetch":
        failed = fetch()
        if failed:
            raise SystemExit(f"{failed} tiles failed; run fetch again")
    elif args.cmd in ("check", "verify"):
        problems = redraw_problems(args.dealers) if args.cmd == "verify" else []
        result = check()
        problems += result["problems"]
        print(f"{result['tiles']} of {result['expected']} tiles, {len(problems)} problems")
        for p in problems:
            print("  " + p)
        if open_licences := [s for s, row in result["licences"].items() if not row["verified"]]:
            print(f"licence not confirmed on the provider's own page: {', '.join(open_licences)}")
        if problems:
            raise SystemExit(1)
    elif args.cmd == "release-tasks":
        print(release_tasks())
    else:
        data = private()
        folder = TASKS / set_name(data)
        print(f"commitment {data['commitment']}")
        print(f"tiles {len(list(TILES.glob('*.jpg')))} of {len(data['draw']['sites']) * GRID**2}, checked: {'yes' if HASHES.exists() else 'no'}")
        done = [bool(((read(folder / f"{s['key']}.json", {}).get("passes") or {}).get("blind") or {}).get("done")) for s in data["draw"]["sites"]]
        counted = done.index(False) if False in done else len(done)  # as sealed_score.finished_sites
        print(f"sites clicked: {counted} of {len(done)} (from {data['draw']['minSites']} on they can be scored)" + (f", {sum(done) - counted} more out of turn, which do not count" if sum(done) > counted else ""))
        print(f"scored: {'yes, ' + read(SCORED, {})['started'] if SCORED.exists() else 'no'}")


if __name__ == "__main__":
    main()
