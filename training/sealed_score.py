"""Counts a finished model against the clicks on the sealed test set (sealed.py), once.

Not a command: release_candidate.py --sealed calls it. The rules here were fixed before the
tiles were loaded (docs/vehicle-model-sealed-test.md); a change after scoring would be tuning.

1. `open_set` marks the set as used, by these weights at this confidence. Another model, or the
   same one with other clicks, is refused from then on.
2. The app's pipeline writes the boxes of this model and of the shipped one for the clicked sites.
3. `places` puts clicks and boxes side by side. Where they disagree a person looks again and says
   vehicle / no / cannot tell (`write_questions`), without seeing who found the place. One blind
   pass alone is no reference: on earlier test sites it missed 3.5 % of the vehicles.
4. `result` computes the total bias with its interval, the claim it supports, the estimated error
   per site and the comparison with the shipped model.
"""

from __future__ import annotations

import csv
import datetime as dt
import hashlib
import json
import math
import os
import random
import shutil
import subprocess
from pathlib import Path
from statistics import NormalDist, mean, variance

import sealed
import stats
import test_ledger
from app_benchmark import DESKTOP_APP, available
from common import TILE_PX, obb_corners, sha256_file, write_json_atomic
from geometry import Poly, area, centre, clip
from site_check import match_points, nearest_clicks

SCORE = sealed.SEALED / "score"
PLACES = SCORE / "places.json"
PURPOSE = "release-candidate-sealed"
BOXES_SCRIPT = "benchmark:detection:boxes"
QUESTIONS, ANSWERS = "review.json", "review-answers.json"
VEHICLE, NO, UNSURE = "vehicle", "no", "unsure"
# A second box of the same model on a vehicle it already has: a double count, nothing to ask.
DOUBLE_SHARE = 0.4
CONTROL_SHARE = 0.10
# Vehicles neither the clicks nor the model found are estimated from what each alone missed, as if
# the two missed independently. Hard vehicles are missed by both, so the lower limit allows for four times as many.
UNSEEN_FACTOR = 4
CLAIM_LIMITS = (0.01, 0.02, 0.03, 0.05)
SECTIONS = sealed.GRID**2


# --- the owner's clicks ---------------------------------------------------------------------


def folder() -> Path:
    return sealed.TASKS / sealed.set_name()


def click_file(key: str) -> Path:
    return folder() / f"{key}.json"


def click_pass(key: str, name: str) -> dict:
    return (sealed.read(click_file(key), {}).get("passes") or {}).get(name) or {}


def finished_sites() -> list[dict]:
    """The finished sites from the top of the list. The order is random, so any first part is a
    random sample; a site finished out of turn does not count, or somebody could pick."""
    out = []
    for s in sealed.private()["draw"]["sites"]:
        if not click_pass(s["key"], "blind").get("done"):
            break
        out.append(s)
    return out


def clicks_hash(keys: list[str]) -> str:
    return hashlib.sha256("".join(sha256_file(click_file(k)) for k in keys).encode()).hexdigest()


def open_repeats(keys: set[str]) -> list[str]:
    wanted = {key for key, _ in sealed.private()["draw"]["repeat"]} & keys
    return sorted(k for k in wanted if not click_pass(k, "repeat").get("done"))


# --- using the set up -------------------------------------------------------------------------


def used_up(before: dict) -> SystemExit:
    return SystemExit(f"the sealed test set was used up on {before['started'][:10]} by version {before['version']}: it is scored once, for one model, with the clicks of that day")


def ready(version: str, *hashes: str) -> None:
    """Stops unless everything the one score needs is there. Marks nothing."""
    if sealed.SCORED.exists():
        before = json.loads(sealed.SCORED.read_text())
        if (before["version"], before["weightsSha256"]) != (version, hashes[0]):
            raise used_up(before)
        return  # continues after the questions, or after a crash
    sites = finished_sites()
    need = sealed.private()["draw"]["minSites"]
    if len(sites) < need:
        raise SystemExit(f"{len(sites)} sites are clicked, {need} are needed: nothing was scored")
    if waiting := open_repeats({s["key"] for s in sites}):
        raise SystemExit(f"{len(waiting)} sites still have a second pass to click: nothing was scored")
    if problems := sealed.check()["problems"]:
        raise SystemExit(f"the sealed tiles have {len(problems)} problems (sealed.py check): nothing was scored")
    if test_ledger.candidate_looks(*hashes):
        raise SystemExit("these weights were scored on test sites before: the sealed set is for a model that never was")
    if not available():
        raise SystemExit("npm or desktop-app/node_modules missing — the app's pipeline runs in desktop-app/ (npm ci)")
    if BOXES_SCRIPT not in json.loads((DESKTOP_APP / "package.json").read_text())["scripts"]:
        raise SystemExit(f"this checkout has no npm script {BOXES_SCRIPT}: nothing was scored")


def open_set(*, version: str, weights: str, weights_sha: str, onnx_sha: str, conf: float, baseline_sha: str | None) -> dict:
    """Marks the set as used before the model sees the first tile. The same call may continue
    after a crash; anything else is a second look and refused."""
    sites = finished_sites()
    keys = [s["key"] for s in sites]
    state = {"version": version, "weightsSha256": weights_sha, "onnxSha256": onnx_sha, "conf": conf, "baselineSha256": baseline_sha, "sites": keys}
    if sealed.SCORED.exists():
        before = json.loads(sealed.SCORED.read_text())
        if any(before.get(k) != v for k, v in state.items()) or before["clicksSha256"] != clicks_hash(keys):
            raise used_up(before)
        return before
    ready(version, weights_sha, onnx_sha)
    state = {"started": dt.datetime.now().isoformat(timespec="seconds"), **state, "clicksSha256": clicks_hash(keys), "commitment": sealed.private()["commitment"]}
    write_json_atomic(sealed.SCORED, state)
    test_ledger.record(sha256=onnx_sha, weights=weights, purpose=PURPOSE, sites=len(keys), partial=False, pipeline="app-mosaic", weights_sha256=weights_sha, extra={"version": version, "set": sealed.set_name()})
    return state


def model_boxes(onnx: Path, name: str, keys: list[str]) -> dict[str, list[list[float]]]:
    """Every box the app's pipeline finds on these sites: [cx, cy, w, h, angle, score] in site pixels."""
    out = SCORE / f"boxes-{name}.json"
    sha = sha256_file(onnx)
    stored = sealed.read(out, {})
    if stored.get("onnxSha256") != sha or set(stored.get("boxes", {})) != set(keys):
        SCORE.mkdir(parents=True, exist_ok=True)
        raw = SCORE / f".{name}.tmp.json"
        env = {
            **os.environ,
            "DETECTION_BOXES_MODEL": str(onnx.resolve()),
            "DETECTION_BOXES_TILES": str(sealed.TILES.resolve()),
            "DETECTION_BOXES_JSON": str(raw.resolve()),
            "DETECTION_BOXES_SITES": ",".join(keys),
            "DETECTION_BOXES_VIEWS": "r0",
            "DETECTION_BOXES_OPEN_SEALED": "1",
        }
        subprocess.run([shutil.which("npm"), "run", BOXES_SCRIPT], cwd=DESKTOP_APP, env=env, check=True, stdout=subprocess.DEVNULL)
        report = json.loads(raw.read_text())
        raw.unlink()
        boxes = report["views"]["r0"]
        if set(boxes) != set(keys):
            raise SystemExit("the pipeline did not return every site")
        stored = {"onnxSha256": sha, "pipeline": report["pipeline"], "floor": report["floor"], "boxes": boxes}
        write_json_atomic(out, stored)
    return stored["boxes"]


# --- clicks and boxes side by side ----------------------------------------------------------------


def on_site(v: float) -> float:
    return min(float(sealed.GRID * TILE_PX), max(0.0, v))  # a box at the edge may have its centre just outside


def section_of(x: float, y: float) -> int:
    cell = lambda v: min(sealed.GRID - 1, max(0, int(v // TILE_PX)))  # noqa: E731
    return cell(y) * sealed.GRID + cell(x)


def polygons(boxes: list[list[float]], conf: float) -> list[Poly]:
    return [obb_corners(*b[:5]) for b in boxes if b[5] >= conf]


def doubles(left: list[int], hit: set[int], polys: list[Poly]) -> set[int]:
    """Unmatched boxes that lie on a matched box of the same model."""
    def share(a: Poly, b: Poly) -> float:
        inter = clip(a, b)
        return area(inter) / min(area(a), area(b)) if len(inter) > 2 else 0.0

    return {j for j in left if any(share(polys[j], polys[i]) >= DOUBLE_SHARE for i in hit)}


def site_places(sections: list[int], points: list[dict], own: list[Poly], base: list[Poly]) -> list[dict]:
    """Every place in these sections where the person or a model saw something. A place lies where
    the new model's box has its centre, else the shipped model's, else the click, for everybody
    alike: a vehicle on the line between two sections is in or out for all of them."""
    at = [(p["x"], p["y"]) for p in points]
    hits = {"own": match_points(at, own), "base": match_points(at, base)}
    polys = {"own": own, "base": base}
    out = []
    for i, p in enumerate(points):
        a, b = hits["own"][i], hits["base"][i]
        x, y = centre(own[a]) if a >= 0 else centre(base[b]) if b >= 0 else at[i]
        out.append({"x": x, "y": y, "click": p["kind"], "own": int(a >= 0), "base": int(b >= 0)})
    left = {}
    for name in ("own", "base"):
        hit = {j for j in hits[name] if j >= 0}
        rest = [j for j in range(len(polys[name])) if j not in hit]
        twice = doubles(rest, hit, polys[name])
        out += [{"x": x, "y": y, "click": None, "own": int(name == "own"), "base": int(name == "base"), "double": True} for x, y in (centre(polys[name][j]) for j in sorted(twice))]
        left[name] = [polys[name][j] for j in rest if j not in twice]
    same = match_points([centre(p) for p in left["base"]], left["own"])
    for j, poly in enumerate(left["own"]):
        x, y = centre(poly)
        out.append({"x": x, "y": y, "click": None, "own": 1, "base": int(j in same)})
    for i, poly in enumerate(left["base"]):
        if same[i] < 0:
            x, y = centre(poly)
            out.append({"x": x, "y": y, "click": None, "own": 0, "base": 1})
    rows = [{**p, "x": round(p["x"], 1), "y": round(p["y"], 1), "section": section_of(p["x"], p["y"])} for p in out]
    return [p for p in rows if p["section"] in sections]


def disputed(p: dict) -> bool:
    """The person, the new and the shipped model do not all agree. "Cannot tell" stays as it is."""
    return not p.get("double") and p["click"] != UNSURE and not (p["click"] and p["own"] and p["base"])


def build_places(own: dict, base: dict | None, conf: float, base_conf: float | None) -> dict[str, list[dict]]:
    out = {}
    for s in finished_sites():
        key = s["key"]
        points = [p for p in click_pass(key, "blind")["points"] if section_of(p["x"], p["y"]) in s["sections"]]
        mine = polygons(own[key], conf)
        # Without a shipped model to compare with, it "agrees" with the new one everywhere.
        out[key] = site_places(s["sections"], points, mine, polygons(base[key], base_conf) if base else mine)
    return out


def write_questions(places: dict[str, list[dict]]) -> int:
    """The disputed places and some undisputed ones as a control, in random order. The file for
    the studio holds a position and nothing about who found it."""
    rng = random.Random(sealed.private()["draw"]["seed"] + "/review")
    asked = [(key, i) for key, rows in places.items() for i, p in enumerate(rows) if disputed(p)]
    agreed = [(key, i) for key, rows in places.items() for i, p in enumerate(rows) if p["click"] == VEHICLE and p["own"] and p["base"]]
    control = rng.sample(agreed, min(len(agreed), math.ceil(CONTROL_SHARE * len(asked))))
    order = asked + control
    rng.shuffle(order)
    ids = {f"q{n:03d}": where for n, where in enumerate(order, 1)}
    write_json_atomic(PLACES, {"places": places, "questions": {q: [k, i] for q, (k, i) in ids.items()}, "controls": sorted(q for q, w in ids.items() if w in control)})
    write_json_atomic(folder() / QUESTIONS, {
        "formatVersion": 1,
        "title": "Neue Testorte: strittige Stellen",
        "questions": [{"id": q, "site": k, "x": on_site(places[k][i]["x"]), "y": on_site(places[k][i]["y"])} for q, (k, i) in ids.items()],
    })
    return len(ids)


def read_answers() -> tuple[dict, dict[str, str], list[str]]:
    """(places file, answer per question, questions still open)."""
    stored = json.loads(PLACES.read_text())
    given = {q: a.get("answer") for q, a in (sealed.read(folder() / ANSWERS, {}).get("answers") or {}).items()}
    if bad := {a for q, a in given.items() if a not in (VEHICLE, NO, UNSURE, None)}:
        raise SystemExit(f"unknown answers: {', '.join(map(str, sorted(bad)))}")
    return stored, {q: a for q, a in given.items() if a and q in stored["questions"]}, [q for q in stored["questions"] if not given.get(q)]


def decide(stored: dict, answers: dict[str, str]) -> dict[str, list[dict]]:
    """Each place with its truth: vehicle, no or unsure. Control questions change nothing."""
    out = {key: [dict(p) for p in rows] for key, rows in stored["places"].items()}
    for rows in out.values():
        for p in rows:
            p["truth"] = NO if p.get("double") else p["click"]
    for q, (key, i) in stored["questions"].items():
        if q not in stored["controls"]:
            out[key][i]["truth"] = answers[q]
    return out


# --- the numbers -------------------------------------------------------------------------------


def t_quantile(q: float, df: int) -> float:
    """Student's t, by the usual expansion around the normal quantile (off by < 0.001 from 20 on)."""
    z = NormalDist().inv_cdf(q)
    return z + (z**3 + z) / (4 * df) + (5 * z**5 + 16 * z**3 + 3 * z) / (96 * df**2) + (3 * z**7 + 19 * z**5 + 17 * z**3 - 15 * z) / (384 * df**3)


def counts(rows: list[dict], sections: list[int], model: str) -> dict[str, list[int]]:
    """Vehicles and counted boxes per section, without the places nobody could tell."""
    use = [p for p in rows if p["truth"] != UNSURE]
    return {
        "expected": [sum(p["truth"] == VEHICLE for p in use if p["section"] == c) for c in sections],
        "predicted": [sum(p[model] for p in use if p["section"] == c) for c in sections],
    }


def bias_of(expected: list[int], predicted: list[int], level: float = 0.95) -> dict:
    """Total bias as a ratio of sums, with the interval of a ratio over sites (clusters)."""
    n, total = len(expected), sum(expected)
    bias = (sum(predicted) - total) / total
    left = [p - t - bias * t for t, p in zip(expected, predicted, strict=True)]
    half = t_quantile(0.5 + level / 2, n - 1) * math.sqrt(n / (n - 1) * sum(r * r for r in left)) / total
    return {"bias": bias, "interval": [bias - half, bias + half]}


def per_site_error(rows: list[dict[str, list[int]]]) -> float | None:
    """The average error of a whole site's count, relative to its vehicles, estimated from the
    spread between and within sites. On the validation sites, where the truth is known, it came
    out a little too high (3.6 % where whole sites gave 3.1 %)."""
    m = len(rows[0]["expected"])
    if m < 2 or m == SECTIONS:
        return None if m < 2 else sum(abs(sum(r["predicted"]) - sum(r["expected"])) for r in rows) / sum(sum(r["expected"]) for r in rows)
    errors = [[p - t for t, p in zip(r["expected"], r["predicted"], strict=True)] for r in rows]
    within = mean(variance(e) for e in errors)
    between = max(0.0, variance([mean(e) for e in errors]) - within / m)
    level = mean(mean(e) for e in errors)
    vehicles = mean(mean(r["expected"]) for r in rows)
    return math.sqrt(2 / math.pi) * math.sqrt(SECTIONS * within + SECTIONS**2 * between + (SECTIONS * level) ** 2) / (SECTIONS * vehicles)


def claim(interval: list[float]) -> float | None:
    """The smallest of the limits fixed beforehand that holds the whole interval."""
    return next((limit for limit in CLAIM_LIMITS if -limit <= interval[0] and interval[1] <= limit), None)


def repeat_result(sites: list[dict]) -> dict:
    """The person against themselves: clicks of the second pass, and how many both passes share."""
    first = second = both = 0
    for s in sites:
        for c in (c for key, c in sealed.private()["draw"]["repeat"] if key == s["key"]):
            a, b = ([(p["x"], p["y"]) for p in click_pass(s["key"], name)["points"] if p["kind"] == VEHICLE and section_of(p["x"], p["y"]) == c] for name in ("blind", "repeat"))
            first, second, both = first + len(a), second + len(b), both + sum(nearest_clicks(a, b))
    return {"first": first, "second": second, "both": both}


def result(stored: dict, answers: dict[str, str], has_baseline: bool) -> dict:
    sites = {s["key"]: s for s in finished_sites()}
    rows = decide(stored, answers)
    flat = [p for r in rows.values() for p in r]
    own = {k: counts(rows[k], sites[k]["sections"], "own") for k in rows}
    expected = {k: sum(v["expected"]) for k, v in own.items()}
    predicted = {k: sum(v["predicted"]) for k, v in own.items()}
    keys = sorted(rows)
    total = sum(expected.values())
    b = bias_of([expected[k] for k in keys], [predicted[k] for k in keys])

    vehicles = [p for p in flat if p["truth"] == VEHICLE]
    missed_by_person = sum(p["own"] and not p["click"] for p in vehicles)
    missed_by_model = sum(bool(p["click"]) and not p["own"] for p in vehicles)
    seen_by_both = sum(bool(p["click"]) and p["own"] for p in vehicles)
    unseen = missed_by_person * missed_by_model / max(1, seen_by_both)
    interval = [b["interval"][0] - UNSEEN_FACTOR * unseen / total, b["interval"][1]]
    unsure = [p for p in flat if p["truth"] == UNSURE]
    clicked = sum(p["click"] == VEHICLE for p in flat)
    right = sum(answers[q] == VEHICLE for q in stored["controls"])
    out = {
        "sites": len(keys),
        "sections": sum(len(sites[k]["sections"]) for k in keys),
        "vehicles": total,
        "predicted": sum(predicted.values()),
        "bias": round(b["bias"], 4),
        "samplingInterval": [round(v, 4) for v in b["interval"]],
        "biasInterval": [round(v, 4) for v in interval],
        "claim": claim(interval),
        "perSiteError": round(per_site_error([own[k] for k in keys]), 4),
        "missed": round(sum(not p["own"] for p in vehicles) / total, 4),
        "spurious": round(sum(p["own"] for p in flat if p["truth"] == NO) / total, 4),
        "labels": {
            "blindClicks": clicked,
            "missedByBlindPass": round(sum(not p["click"] for p in vehicles) / total, 4),
            "wrongClicks": round(sum(p["click"] == VEHICLE and p["truth"] == NO for p in flat) / max(1, clicked), 4),
            "unseenByBoth": round(unseen / total, 4),
            "unsure": len(unsure),
            "biasIfUnsureWereVehicles": round((sum(predicted.values()) + sum(p["own"] for p in unsure)) / (total + len(unsure)) - 1, 4),
            "biasAgainstBlindClicksOnly": round(sum(p["own"] for p in flat if p["click"] != UNSURE) / max(1, clicked) - 1, 4),
            "questions": len(stored["questions"]),
            "controlsRight": [right, len(stored["controls"])],
            "repeat": repeat_result([sites[k] for k in keys]),
        },
        "paired": None,
        "perSite": {k: {"sections": sites[k]["sections"], **own[k]} for k in keys},
    }
    if has_baseline:
        base = {k: counts(rows[k], sites[k]["sections"], "base") for k in keys}
        base_total = {k: sum(v["predicted"]) for k, v in base.items()}
        out["paired"] = stats.paired_difference(expected, predicted, base_total, keys)
        out["baselineBias"] = round(sum(base_total.values()) / total - 1, 4)
        for k in keys:
            out["perSite"][k]["baseline"] = base[k]["predicted"]
    return out


def states_covered() -> dict[str, int]:
    """Clicked sites per state, groups below five together: with the public list, a rare state
    would come close to naming a site."""
    n: dict[str, int] = {}
    for s in finished_sites():
        n[s["state"]] = n.get(s["state"], 0) + 1
    out = {k: v for k, v in sorted(n.items()) if v >= 5}
    if rest := sum(n.values()) - sum(out.values()):
        out["other"] = rest
    return out


def fetch_years() -> dict[str, set[str]]:
    out: dict[str, set[str]] = {}
    if sealed.META.exists():
        with sealed.META.open(newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                out.setdefault(r["state"], set()).add(r["fetched"][:4])
    return out
