"""Checking the labels of the validation sites, on whole sites (studio, "Aufgaben").

    python site_check.py draw                 # once: draws the control sections and the order
    python site_check.py status               # what is done, and the control's result
    python site_check.py apply                # shows what the answers would change
    python site_check.py apply --write        # changes the labels (takes a snapshot first)
    python site_check.py finish               # after the last answer: apply, rebuild, measure (site_finish.py)

Showing model boxes hides what the model missed, so the owner looks three times:

1. Control: one randomly drawn section (a ninth) of every site, a click on every vehicle in
   it, with nothing drawn in.
2. Search: on every site all labelled vehicles are covered; a click on each one left.
3. Questions: model boxes without a label, labels no model supports, two labels on one
   vehicle, and what the control and the labels disagree on.

If the search finds less than 70 % of the vehicles only the control found, it is not good
enough and every site is clicked like a control section. That decision is kept in the plan
with its figures the moment it is reached; nothing done later changes it.

`data/site-check/<site>.json` keeps the points and answers, each with who, when and how.
Coordinates are site pixels: the nine tiles side by side, 0..1920, tile row r and column c
starting at (640 c, 640 r). The label files (data/raw/<tile>.json) keep their format and
change only in `apply`. "Cannot tell" becomes an entry in `ignore`: the place is neither a
vehicle nor empty ground, and a label there stays, marked `difficult`.
"""

from __future__ import annotations

import argparse
import datetime as dt
import functools
import json
import math
import random
import re
import statistics
import threading

from common import CLASS_NAMES, DATA, RAW, TILE_PX, corrected_labels, test_sites, tile_checked, val_sites, write_json_atomic
from geometry import SUSPECT_IOU, Poly, angle, area, bounding_box_at, centre, clip, iou, rect, seam_groups, visible_part
from make_dataset import clean_labels
from review import TileError, shape, sync_label_sidecar

CHECK = DATA / "site-check"
PROPOSALS = CHECK / "proposals"
PLAN = CHECK / "plan.json"
# Places someone already doubted: [{"tile": stem, "corners": [[x, y] * 4]}], asked like a missing vehicle.
EXTRA = CHECK / "extra.json"
FORMAT_VERSION = 2
GRID = 3
SITE_PX = GRID * TILE_PX

PASSES = ("blind", "search")
# How a pass cuts the site into views: the nine tiles, or two wide halves per row, which fill
# the screen better and need fewer views at the same zoom. Value: columns, always GRID rows.
LAYOUTS = {"tiles": GRID, "wide": 2}
PASS_LAYOUT = {"blind": "tiles", "search": "wide"}
POINT_KINDS = ("vehicle", "unsure")
ANSWERS = ("vehicle", "no", "unsure")
QUESTION_KINDS = ("blind", "disputed", "missing", "seam", "duplicate", "label", "edge", "unseen")
MAX_POINTS = 3000
POINT_ID = re.compile(r"^[A-Za-z0-9-]{1,40}$")

# Sections of the control, one per site. Simulated on the unlabelled model boxes, 28 spread
# sections decide the 70 % rule about as well as six whole sites, with half the clicks.
CONTROL_SECTIONS = 28
MIN_SITES = 7
ENOUGH = 0.70
# A label this close to the border of a control section is not expected to be clicked.
BORDER_PX = 12

# Model boxes on the same spot are one proposal; a box overlapping a label this much is that vehicle.
SAME_IOU = 0.4
MATCH_IOU = 0.2
COVERED = 0.5
# Scores from which a box without a label is asked about: ours (mean of eight looks), the second model's.
ASK_SCORE = 0.15
ASK_SCORE_SECOND = 0.25
# At the edge of the picture less than this share of a usual vehicle is a sliver: the rules
# count a vehicle from about a third, so such a model box is not asked, such a label is.
SLIVER = 0.25
# Two labels are one vehicle's when this much of the smaller one lies in the other.
DUPLICATE = 0.6
# A click belongs to a box up to this far from its centre (2 m), or half its length if that is more.
CLICK_PX = 20.0


def fail(code: str, detail: str = "") -> TileError:
    return TileError(code, detail or code)


def now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def read(path, default):
    try:
        return json.loads(path.read_text())
    except (FileNotFoundError, ValueError):
        return default


# --- sites and their labels -------------------------------------------------------------


def stems(site: str) -> list[str]:
    return [f"{site}__{r}_{c}" for r in range(GRID) for c in range(GRID)]


def check_sites() -> list[str]:
    """Validation sites with nine finished tiles. Test sites never, whatever a list says."""
    listed = tuple(sorted(val_sites() - test_sites()))
    return list(_finished(listed, stamp(RAW / f"{t}.json" for s in listed for t in stems(s))))


@functools.lru_cache(maxsize=4)
def _finished(listed: tuple[str, ...], _stamp: tuple) -> tuple[str, ...]:
    return tuple(s for s in listed if all((RAW / f"{t}.jpg").exists() and tile_checked(RAW / f"{t}.jpg") for t in stems(s)))


def known_site(site: str) -> str:
    """The site as this server lists it, never the requested text itself (no path injection)."""
    found = {s: s for s in check_sites()}.get(site)
    if found is None:
        raise fail("check_site_unknown")
    return found


def shift(corners, dx: float, dy: float) -> Poly:
    return [(x + dx, y + dy) for x, y in corners]


def section_rect(layout: str, i: int) -> tuple[float, float, float, float]:
    cols = LAYOUTS[layout]
    w = SITE_PX / cols
    x, y = (i % cols) * w, (i // cols) * TILE_PX
    return x, y, x + w, y + TILE_PX


def section_ids(layout: str) -> list[int]:
    return list(range(LAYOUTS[layout] * GRID))


def within(p, layout: str, sections, margin: float = 0.0) -> bool:
    """Whether a point lies in one of the sections, at least `margin` from its border."""
    for i in sections:
        x0, y0, x1, y1 = section_rect(layout, i)
        if x0 + margin <= p[0] <= x1 - margin and y0 + margin <= p[1] <= y1 - margin:
            return True
    return False


def join(parts: list[Poly]) -> Poly:
    """The box around the parts of a vehicle, in the direction of its largest part."""
    if len(parts) == 1 and len(parts[0]) == 4:
        return parts[0]
    return bounding_box_at([p for g in parts for p in g], angle(max(parts, key=area)))


def labelled_vehicles(site: str) -> list[dict]:
    """The labels of a site as vehicles, counted as in the dataset (make_dataset.clean_labels,
    geometry.seam_groups): `corners` in site pixels, `parts` the label boxes it consists of
    (tile, corners, `at`: positions in the label file, second labels on it included). `id`
    stays while the box stays."""
    parts, seen_parts = [], []
    for r in range(GRID):
        for c in range(GRID):
            stem = f"{site}__{r}_{c}"
            found = clean_labels(corrected_labels(RAW / f"{stem}.jpg"))
            here = []
            for i, (_, poly) in zip(found.kept_at, found.kept):
                here.append({"tile": stem, "at": [i], "corners": shift(poly, c * TILE_PX, r * TILE_PX)})
                seen_parts.append((shift(visible_part(poly, TILE_PX) or poly, c * TILE_PX, r * TILE_PX), (r, c)))
            for i, (_, poly) in zip(found.dropped_at, found.dropped):
                twin = shift(poly, c * TILE_PX, r * TILE_PX)
                max(here, key=lambda p: iou(p["corners"], twin))["at"].append(i)
            parts += here
    out, ids = [], {}
    for group in seam_groups(seen_parts, TILE_PX):
        members = [parts[i] for i in group]
        corners = members[0]["corners"] if len(group) == 1 else join([seen_parts[i][0] for i in group])
        x, y = centre(corners)
        key = f"v{round(x)}-{round(y)}"
        ids[key] = ids.get(key, 0) + 1
        out.append({"id": key if ids[key] == 1 else f"{key}-{ids[key]}", "corners": corners, "parts": members})
    return out


# --- matching ---------------------------------------------------------------------------


def bounds(poly: Poly) -> tuple[float, float, float, float]:
    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
    return min(xs), min(ys), max(xs), max(ys)


def near(a: Poly, b: Poly, gap: float = 0.0) -> bool:
    ax0, ay0, ax1, ay1 = bounds(a)
    bx0, by0, bx1, by1 = bounds(b)
    return ax0 <= bx1 + gap and bx0 <= ax1 + gap and ay0 <= by1 + gap and by0 <= ay1 + gap


def overlap(a: Poly, b: Poly) -> float:
    return area(clip(a, b)) if near(a, b) else 0.0


def length(poly: Poly) -> float:
    return max(math.dist(poly[0], poly[1]), math.dist(poly[1], poly[2]))


def inside(poly: Poly, p) -> bool:
    signs = set()
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % len(poly)]
        cross = (x2 - x1) * (p[1] - y1) - (y2 - y1) * (p[0] - x1)
        if cross:
            signs.add(cross > 0)
    return len(signs) < 2


def match_points(points: list, targets: list[Poly]) -> list[int]:
    """The target each click belongs to, or -1. One click per target, nearest pairs first; a
    click inside a box beats one beside it, so neighbours in a tight row do not swap."""
    pairs = []
    reach = [(*centre(t), max(CLICK_PX, length(t) / 2)) for t in targets]
    for i, p in enumerate(points):
        for j, t in enumerate(targets):
            x, y, r = reach[j]
            if abs(p[0] - x) > r or abs(p[1] - y) > r:
                continue
            d = math.dist(p, (x, y))
            hit = d <= r and inside(t, p)
            if hit or d <= CLICK_PX:
                pairs.append((not hit, d, i, j))
    out, taken = [-1] * len(points), set()
    for _, _, i, j in sorted(pairs):
        if out[i] < 0 and j not in taken:
            out[i] = j
            taken.add(j)
    return out


def merge_proposals(boxes: list[dict]) -> list[dict]:
    """One proposal per spot: the best box, with the best score of each model."""
    out: list[dict] = []
    for b in sorted(boxes, key=lambda b: -b["score"]):
        corners = [tuple(p) for p in b["corners"]]
        same = next((o for o in out if near(o["corners"], corners) and iou(o["corners"], corners) >= SAME_IOU), None)
        if same is None:
            out.append({"corners": corners, "models": {b["model"]: b["score"]}})
        elif b["model"] not in same["models"]:
            same["models"][b["model"]] = b["score"]
    return out


def on_label(proposal: Poly, vehicles: list[dict]) -> bool:
    shared = [(v, overlap(proposal, v["corners"])) for v in vehicles if near(proposal, v["corners"])]
    own = area(proposal) or 1.0
    return any(s and s / (own + area(v["corners"]) - s) >= MATCH_IOU for v, s in shared) or sum(s for _, s in shared) / own >= COVERED


def usual_area(vehicles: list[dict]) -> float:
    return statistics.median(area(v["corners"]) for v in vehicles) if vehicles else 46.0 * 19.0


def sliver(corners: Poly, usual: float) -> bool:
    x0, y0, x1, y1 = bounds(corners)
    if min(x0, y0) > 3 and max(x1, y1) < SITE_PX - 3:
        return False
    return area(clip(corners, rect(0, 0, SITE_PX, SITE_PX))) < SLIVER * usual


def supported(vehicle: Poly, proposals: list[dict]) -> bool:
    own = area(vehicle) or 1.0
    for p in proposals:
        s = overlap(vehicle, p["corners"])
        if s and (s / own >= COVERED or s / (own + area(p["corners"]) - s) >= MATCH_IOU):
            return True
    return False


# --- stored passes, answers and the plan --------------------------------------------------


def site_file(site: str):
    return CHECK / f"{site}.json"


def load(site: str) -> dict:
    data = read(site_file(site), {})
    data.setdefault("formatVersion", FORMAT_VERSION)
    data.setdefault("site", site)
    data.setdefault("passes", {})
    data.setdefault("answers", {})
    for name in PASSES:
        data["passes"].setdefault(name, empty_pass())
    return data


def empty_pass() -> dict:
    return {"points": [], "sections": [], "done": None}


def finished(own: dict, need) -> bool:
    return bool(own["done"]) and set(need) <= set(own["sections"])


def plan() -> dict:
    data = read(PLAN, None)
    if data is None:
        raise fail("check_not_drawn")
    return data


def draw(rng: random.Random | None = None) -> dict:
    """Draws the control sections and the order of the sites, once: a second draw would let
    someone pick them."""
    if PLAN.exists():
        raise SystemExit(f"already drawn: {PLAN}")
    rng = rng or random.SystemRandom()
    sites = check_sites()
    if len(sites) < MIN_SITES:
        raise SystemExit(f"only {len(sites)} finished validation sites, {MIN_SITES} are needed")
    rng.shuffle(sites)  # control and search in the same order: the longest time between the two looks
    data = {
        "formatVersion": FORMAT_VERSION,
        "drawn": now(),
        "sites": sites,
        "control": {s: [rng.randrange(GRID * GRID)] for s in sites[:CONTROL_SECTIONS]},
        "rulesApproved": None,
    }
    write_json_atomic(PLAN, data)
    return data


def rules_approved() -> bool:
    return bool((read(PLAN, None) or {}).get("rulesApproved"))


def approve_rules() -> dict:
    with _plan_lock:
        data = plan()
        if not data.get("rulesApproved"):
            data["rulesApproved"] = {"by": "human", "at": now()}
            write_json_atomic(PLAN, data)
        return data


def needs(site: str, p: dict, blind_all: bool) -> dict[str, list[int]]:
    """The passes a site needs before its questions open, and the sections of each."""
    if blind_all:
        return {"blind": section_ids("tiles")}
    control = p["control"].get(site)
    return {**({"blind": control} if control else {}), "search": section_ids("wide")}


def ready(data: dict, need: dict[str, list[int]]) -> bool:
    return all(finished(data["passes"][n], sections) for n, sections in need.items())


def clicks(site_data: dict, name: str, kind: str = "vehicle") -> list[tuple[float, float]]:
    return [(p["x"], p["y"]) for p in site_data["passes"][name]["points"] if p["kind"] == kind]


# --- the control ----------------------------------------------------------------------------


def blind_gaps(site: str, data: dict, sections) -> list[dict]:
    """The control's vehicles that have no label; `searched`: the search found it as well."""
    points = [p for p in data["passes"]["blind"]["points"] if p["kind"] == "vehicle" and within((p["x"], p["y"]), "tiles", sections)]
    hit = match_points([(p["x"], p["y"]) for p in points], [v["corners"] for v in base(site)["vehicles"]])
    gaps = [p for p, j in zip(points, hit) if j < 0]
    found = nearest_clicks([(p["x"], p["y"]) for p in gaps], clicks(data, "search"))
    return [{**p, "searched": f} for p, f in zip(gaps, found)]


def nearest_clicks(points: list, others: list) -> list[bool]:
    """Whether each point has a partner among the others, one to one, by centre distance."""
    pairs = sorted((math.dist(p, q), i, j) for i, p in enumerate(points) for j, q in enumerate(others) if math.dist(p, q) <= CLICK_PX)
    got, taken = [False] * len(points), set()
    for _, i, j in pairs:
        if not got[i] and j not in taken:
            got[i] = True
            taken.add(j)
    return got


def control_clicked(data: dict, frame: list[int]) -> bool:
    """Whether the control of a site was finished. The search opens only after it and closes
    it, so a search with anything in it proves it, also once clicking the whole site has
    opened the same pass again."""
    own, search = data["passes"]["blind"], data["passes"]["search"]
    return finished(own, frame) or bool(set(frame) <= set(own["sections"]) and (search["sections"] or search["points"]))


def control_result(p: dict) -> dict:
    """What the search found of the vehicles only the control saw. `state`: open (passes
    missing), confirm (the search looks too weak; first answer whether the control's extra
    clicks are vehicles), enough, or blindAll (every site is clicked like a control section).
    Kept in the plan from blindAll on (`settle`), and once labels change: the corrected labels
    no longer have the gaps."""
    if p.get("controlResult"):
        return p["controlResult"]
    listed = set(check_sites())
    sites = {s: load(s) for s in p["control"] if s in listed}
    if not sites or not all(control_clicked(d, p["control"][s]) and finished(d["passes"]["search"], section_ids("wide")) for s, d in sites.items()):
        return {"state": "open"}
    clicked = labels = seen = gaps = found = refuted = waiting = extra = 0
    for site, d in sites.items():
        frame = p["control"][site]
        vehicles = base(site)["vehicles"]
        points = [q for q in clicks(d, "blind") if within(q, "tiles", frame)]
        clicked += len(points)
        labels += sum(within(centre(v["corners"]), "tiles", frame) for v in vehicles)
        seen += sum(j >= 0 for j in match_points(points, [v["corners"] for v in vehicles]))
        site_gaps = blind_gaps(site, d, frame)
        gaps += len(site_gaps)
        found += sum(g["searched"] for g in site_gaps)
        for g in site_gaps:
            if not g["searched"]:
                answer = d["answers"].get(f"b{g['id']}")
                refuted += bool(answer) and answer["answer"] != "vehicle"
                waiting += answer is None
        extra += sum(within(q, "tiles", frame) for q in clicks(d, "search")) - sum(g["searched"] for g in site_gaps)
    real = gaps - refuted
    if real == 0 or found / real >= ENOUGH:
        state = "enough"  # even if every click still waiting for an answer is a vehicle
    elif waiting and (real == waiting or found / (real - waiting) >= ENOUGH):
        state = "confirm"
    else:
        state = "blindAll"
    return {
        "state": state,
        "sections": len(sites),
        "clicked": clicked,
        "labels": labels,
        "seen": seen,
        "gaps": real,
        "found": found,
        "onlySearch": extra,
        "share": round(found / real, 3) if real else None,
    }


_plan_lock = threading.Lock()


def settle() -> dict:
    """Keeps the control's result once every site has to be clicked blind: from then on the
    clicks belong to whole sites and must not count for or against the search any more."""
    with _plan_lock:
        p = plan()
        if not p.get("controlResult") and (result := control_result(p))["state"] == "blindAll":
            p["controlResult"] = result
            write_json_atomic(PLAN, p)
        return p


# --- questions --------------------------------------------------------------------------------


def stamp(paths) -> tuple:
    return tuple(p.stat().st_mtime_ns if p.exists() else 0 for p in paths)


_base_lock = threading.Lock()


def base(site: str) -> dict:
    """Labels and model boxes of a site, matched; recomputed only when one of the files changes."""
    with _base_lock:  # requests come in threads; none of them computes a site twice
        return _base(site, stamp([PROPOSALS / f"{site}.json", EXTRA, *(RAW / f"{s}.json" for s in stems(site))]))


def warm() -> None:
    """Matches every site ahead (about five seconds), so the first page does not wait, and
    keeps a control result that was reached before it was stored."""
    if PLAN.exists():
        for site in check_sites():
            base(site)
        settle()


@functools.lru_cache(maxsize=128)
def _base(site: str, _stamp: tuple) -> dict:
    vehicles = labelled_vehicles(site)
    file = read(PROPOSALS / f"{site}.json", {"boxes": [], "models": []})
    proposals = merge_proposals(file["boxes"])
    usual = usual_area(vehicles)
    single = {m["name"] for m in file["models"] if m["passes"] == 1}
    missing = [
        {"id": spot_id("m", p["corners"]), "kind": "missing", "corners": p["corners"], "models": p["models"]}
        for p in proposals
        if any(s >= (ASK_SCORE_SECOND if m in single else ASK_SCORE) for m, s in p["models"].items()) and not on_label(p["corners"], vehicles) and not sliver(p["corners"], usual)
    ]
    disputed = []
    for e in read(EXTRA, []):
        name, _, rc = e["tile"].partition("__")
        if name != site:
            continue
        r, c = map(int, rc.split("_"))
        corners = shift(e["corners"], c * TILE_PX, r * TILE_PX)
        if on_label(corners, vehicles) or sliver(corners, usual) or any(iou(corners, d["corners"]) >= MATCH_IOU for d in disputed):
            continue
        models = next((p["models"] for p in proposals if near(p["corners"], corners) and iou(p["corners"], corners) >= MATCH_IOU), {})
        disputed.append({"id": spot_id("d", corners), "kind": "disputed", "corners": corners, "models": models})
    missing = [m for m in missing if not any(near(m["corners"], d["corners"]) and iou(m["corners"], d["corners"]) >= MATCH_IOU for d in disputed)]
    return {
        "vehicles": vehicles,
        "proposals": proposals,
        "places": disputed + sorted(missing, key=lambda m: -max(m["models"].values())),
        "doubts": doubtful_labels(vehicles, proposals) if file["boxes"] else [],
    }


def spot_id(prefix: str, corners: Poly) -> str:
    x, y = centre(corners)
    return f"{prefix}{round(x)}-{round(y)}"


def doubtful_labels(vehicles: list[dict], proposals: list[dict]) -> list[dict]:
    """Questions about labels, one per label: `seam` two labels on either side of a tile seam
    that a model sees as one vehicle, `duplicate` two labels on one vehicle, `label` no model
    sees anything there, `edge` only a sliver of it is in the picture. `other` is the label it may belong to."""
    out: dict[str, dict] = {}

    def ask(v: dict, kind: str, other: dict | None = None) -> None:
        if v["id"] not in out and (other is None or other["id"] not in out):
            out[v["id"]] = {"id": v["id"], "kind": kind, "corners": v["corners"], "vehicle": v["id"], **({"other": other["corners"]} if other else {})}

    sizes = {v["id"]: area(v["corners"]) or 1.0 for v in vehicles}
    ordered = sorted(vehicles, key=lambda v: sizes[v["id"]])
    for i, small in enumerate(ordered):
        for big in ordered[i + 1 :]:
            shared = overlap(small["corners"], big["corners"])
            if shared / sizes[small["id"]] >= DUPLICATE or shared / (sizes[small["id"]] + sizes[big["id"]] - shared) > SUSPECT_IOU:
                ask(small, "duplicate", big)
                break
    for p in proposals:
        if max(p["models"].values()) < 0.3:
            continue
        under = [v for v in ordered if near(p["corners"], v["corners"]) and overlap(p["corners"], v["corners"]) / sizes[v["id"]] >= DUPLICATE]
        tiles = [{part["tile"] for part in v["parts"]} for v in under]
        if len(under) == 2 and not tiles[0] & tiles[1]:
            ask(under[0], "seam", under[1])
    for v in vehicles:
        if not supported(v["corners"], proposals):
            ask(v, "label")
        elif sliver(v["corners"], usual_area(vehicles)):
            ask(v, "edge")
    return list(out.values())


def site_questions(site: str, data: dict, need: dict[str, list[int]]) -> list[dict]:
    """The questions of a site whose passes are done, answered ones included. A spot you
    clicked in the search needs no question; a label is asked about once."""
    found = base(site)
    blind = "blind" in need and finished(data["passes"]["blind"], need["blind"])
    searched = "search" in need and finished(data["passes"]["search"], need["search"])
    marked = clicks(data, "search") + clicks(data, "search", "unsure")
    out = []
    if blind:
        gaps = blind_gaps(site, data, need["blind"])
        if searched:
            for g in gaps:
                if not g["searched"]:
                    corners, _ = box_at((g["x"], g["y"]), found["vehicles"], found["proposals"])
                    out.append({"id": f"b{g['id']}", "kind": "blind", "corners": corners, "point": [g["x"], g["y"]]})
        else:
            marked += [(g["x"], g["y"]) for g in gaps]
        marked += clicks(data, "blind", "unsure")
    asked_points = [q["corners"] for q in out]
    # Between two sections of a whole site there is no border: both sides were looked at.
    border = 0.0 if need.get("blind") == section_ids("tiles") else BORDER_PX
    for q in found["places"]:
        c = centre(q["corners"])
        if any(math.dist(c, m) <= CLICK_PX / 2 or inside(q["corners"], m) for m in marked):
            continue
        if any(overlap(q["corners"], o) / (area(q["corners"]) or 1) >= COVERED for o in asked_points):
            continue
        out.append(q)
    out += found["doubts"]
    if blind:
        asked = {q.get("vehicle") for q in out}
        hit = set(match_points(clicks(data, "blind"), [v["corners"] for v in found["vehicles"]]))
        # The label a doubted one may belong to: the click can only have gone to one of the two.
        twins = [q["other"] for q in found["doubts"] if "other" in q]
        out += [
            {"id": v["id"], "kind": "unseen", "corners": v["corners"], "vehicle": v["id"]}
            for j, v in enumerate(found["vehicles"])
            if j not in hit and v["id"] not in asked and v["corners"] not in twins and within(centre(v["corners"]), "tiles", need["blind"], border)
        ]
    answers = data["answers"]
    return [{**q, "site": site, "answer": answers[q["id"]]["answer"] if q["id"] in answers else None} for q in out]


# --- what the studio calls ----------------------------------------------------------------------


def progress() -> tuple[dict, dict, bool]:
    """(plan, control result, all sites blind?): what every request starts from."""
    p = plan()
    result = control_result(p)
    return p, result, result["state"] == "blindAll"


def overview() -> dict:
    """State of all sites: which passes are due and done, the control's result, open questions."""
    sites = check_sites()
    if not PLAN.exists():
        return {"ready": False, "sites": len(sites)}
    p, result, blind_all = progress()
    rows, total, open_ = [], 0, 0
    for site in [s for s in p["sites"] if s in sites]:
        data = load(site)
        need = needs(site, p, blind_all)
        is_ready = ready(data, need)
        questions = site_questions(site, data, need) if is_ready and not data.get("applied") else []
        waiting = sum(q["answer"] is None for q in questions)
        total, open_ = total + len(questions), open_ + waiting
        rows.append(
            {
                "site": site,
                "needs": list(need),
                "blind": pass_state(data, "blind", need.get("blind", p["control"].get(site, []))),
                "search": pass_state(data, "search", need.get("search", section_ids("wide"))),
                "questions": waiting if is_ready else None,
                "applied": bool(data.get("applied")),
            }
        )
    return {
        "ready": True,
        "rulesApproved": bool(p.get("rulesApproved")),
        "control": result,
        "sites": rows,
        "questions": {"total": total, "open": open_},
    }


def work_left() -> bool:
    """Whether a pass or a question is still open. False before the draw."""
    if not PLAN.exists():
        return False
    p, _, blind_all = progress()
    sites = set(check_sites())
    todo = [(s, load(s), needs(s, p, blind_all)) for s in p["sites"] if s in sites]
    todo = [t for t in todo if not t[1].get("applied")]
    return not all(ready(d, need) for _, d, need in todo) or any(q["answer"] is None for t in todo for q in site_questions(*t))


def pass_state(data: dict, name: str, need) -> dict:
    p = data["passes"][name]
    return {"done": finished(p, need), "sections": len(set(p["sections"]) & set(need)), "of": len(need), "points": len(p["points"])}


def check_pass(site: str, name: str) -> tuple[str, dict, dict, bool]:
    if name not in PASSES:
        raise fail("check_invalid", "pass")
    site, p = known_site(site), plan()
    if not p.get("rulesApproved"):
        raise fail("check_rules_open")
    data = load(site)
    blind_all = control_result(p)["state"] == "blindAll"
    if name == "search" and not blind_all and site in p["control"] and not finished(data["passes"]["blind"], p["control"][site]):
        raise fail("check_blind_first")
    return site, p, data, blind_all


def pass_sections(site: str, name: str, p: dict, blind_all: bool) -> list[int]:
    if name == "search":
        return section_ids("wide")
    return section_ids("tiles") if blind_all else p["control"].get(site, [])


def view(site: str, name: str) -> dict:
    """What a pass may show: the control gets no labels and no hint that any exist."""
    site, p, data, blind_all = check_pass(site, name)
    need = pass_sections(site, name, p, blind_all)
    out = {**pass_view(site, name, data["passes"][name], need, PASS_LAYOUT[name]), "tiles": stems(site), "readOnly": bool(read_only(site, name, p, data, blind_all))}
    if name == "search":
        out["masks"] = [part["corners"] for v in base(site)["vehicles"] for part in v["parts"]]
    return out


def pass_view(site: str, name: str, own: dict, need: list[int], layout: str) -> dict:
    return {"site": site, "pass": name, "layout": layout, "need": need, "points": own["points"], "sections": own["sections"], "done": finished(own, need)}


def read_only(site: str, name: str, p: dict, data: dict, blind_all: bool) -> str | None:
    if data.get("applied"):
        return "check_applied"
    other = data["passes"]["search"]
    if name == "blind" and not blind_all and (other["points"] or other["sections"]):
        return "check_blind_closed"  # the search has shown where labels are: the control is over
    return None


def save_pass(site: str, name: str, body: dict) -> dict:
    settle()  # before this save can change what the result was made from
    site, p, data, blind_all = check_pass(site, name)
    if code := read_only(site, name, p, data, blind_all):
        raise fail(code)
    need = pass_sections(site, name, p, blind_all)
    data["passes"][name] = new = updated_pass(data["passes"][name], body, need, name, PASS_LAYOUT[name])
    write_json_atomic(site_file(site), data)
    settle()
    return {"ok": True, "points": len(new["points"]), "done": finished(new, need)}


def updated_pass(own: dict, body: dict, need: list[int], how: str, layout: str) -> dict:
    """The stored points of a pass after a save from the page. A new or moved point is stamped
    here, with who, when and how; the page cannot claim either."""
    points, sections = body.get("points"), body.get("sections")
    if not isinstance(points, list) or len(points) > MAX_POINTS or not isinstance(sections, list):
        raise fail("check_invalid", "points")
    if any(type(s) is not int or s not in need for s in sections):
        raise fail("check_invalid", "sections")
    before = {q["id"]: q for q in own["points"]}
    out, ids = [], set()
    for q in points:
        if not isinstance(q, dict) or not isinstance(q.get("id"), str) or not POINT_ID.match(q["id"]) or q["id"] in ids or q.get("kind") not in POINT_KINDS:
            raise fail("check_invalid", "point")
        if any(type(q.get(k)) not in (int, float) or not 0 <= q[k] <= SITE_PX for k in ("x", "y")):
            raise fail("check_invalid", "point outside the site")
        if not within((q["x"], q["y"]), layout, need):
            raise fail("check_invalid", "point outside the section")
        ids.add(q["id"])
        new = {"id": q["id"], "x": round(q["x"], 1), "y": round(q["y"], 1), "kind": q["kind"]}
        old = before.get(q["id"])
        same = old and all(old[k] == new[k] for k in new)
        out.append(old if same else {**new, "by": "human", "at": now(), "how": how})
    done = body.get("done") is True
    if done and set(sections) != set(need):
        raise fail("check_sections_open")
    return {"layout": layout, "points": out, "sections": sorted(set(sections)), "started": own.get("started") or now(), "done": (own["done"] or now()) if done else None}


def questions() -> dict:
    """The questions of all sites whose passes are done, one kind after the other, with the
    labelled vehicles around them. Inside a kind the likely answer decides the order, so that
    equal answers follow each other; no answer is suggested."""
    p, _, blind_all = progress()
    if not p.get("rulesApproved"):
        raise fail("check_rules_open")
    out, around = [], {}
    sites = set(check_sites())
    for site in [s for s in p["sites"] if s in sites]:
        data, need = load(site), needs(site, p, blind_all)
        if data.get("applied") or not ready(data, need):
            continue
        found = site_questions(site, data, need)
        if found:
            out += found
            around[site] = [v["corners"] for v in base(site)["vehicles"]]
    out.sort(key=lambda q: (QUESTION_KINDS.index(q["kind"]), -max((q.get("models") or {"": 0}).values())))
    public = ("id", "site", "kind", "corners", "point", "other", "vehicle", "answer")
    return {"questions": [{k: q[k] for k in public if k in q} for q in out], "vehicles": around}


def save_answer(site: object, question: object, answer: object) -> dict:
    """Stores one answer (null takes it back). What was asked is kept with it."""
    if not isinstance(site, str) or not isinstance(question, str) or answer not in (*ANSWERS, None):
        raise fail("check_invalid", "answer")
    site = known_site(site)
    p, _, blind_all = progress()
    data, need = load(site), needs(site, p, blind_all)
    if data.get("applied"):
        raise fail("check_applied")
    if not ready(data, need):
        raise fail("check_pass_open")
    q = next((q for q in site_questions(site, data, need) if q["id"] == question), None)
    if q is None:
        raise fail("check_question_gone")
    if answer is None:
        data["answers"].pop(question, None)
    else:
        kept = {k: q[k] for k in ("kind", "corners", "point", "vehicle", "other", "models") if k in q}
        data["answers"][question] = {"answer": answer, "by": "human", "at": now(), "how": "question", **kept}
    write_json_atomic(site_file(site), data)
    settle()
    return {"ok": True}


# --- applying the answers to the labels ------------------------------------------------------------


def box_at(p, vehicles: list[dict], proposals: list[dict]) -> tuple[Poly, str]:
    """A box for a clicked vehicle: the model box under the click, else one the size and
    direction of the vehicles around. Also says where the box comes from."""
    hits = [(math.dist(p, centre(q["corners"])), i) for i, q in enumerate(proposals) if inside(q["corners"], p) and not on_label(q["corners"], vehicles)]
    if hits and min(hits)[0] <= CLICK_PX:
        q = proposals[min(hits)[1]]
        return q["corners"], f"model:{max(q['models'], key=q['models'].get)}"
    whole = [v["corners"] for v in vehicles]
    around = sorted((q for q in whole if math.dist(p, centre(q)) < 160), key=lambda q: math.dist(p, centre(q)))[:3]
    theta = math.atan2(sum(math.sin(2 * angle(q)) for q in around), sum(math.cos(2 * angle(q)) for q in around)) / 2 if around else 0.0
    w, h = 46.0, 19.0
    if len(whole) >= 3:
        w = statistics.median(length(q) for q in whole)
        h = statistics.median(min(math.dist(q[0], q[1]), math.dist(q[1], q[2])) for q in whole)
    c, s = math.cos(theta), math.sin(theta)
    return [(p[0] + x * c - y * s, p[1] + x * s + y * c) for x, y in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2))], "estimated"


def tile_parts(box: Poly) -> list[tuple[int, int, Poly]]:
    """A vehicle as label boxes, one per tile it lies on, each around the visible part (tile
    pixels). A part too small to recognise, or one the seam rule would count as a second
    vehicle, is left out."""
    parts = []
    for r in range(GRID):
        for c in range(GRID):
            seen = clip(box, rect(c * TILE_PX, r * TILE_PX, (c + 1) * TILE_PX, (r + 1) * TILE_PX))
            if len(seen) >= 3 and area(seen) > 0:
                parts.append((area(seen), r, c, bounding_box_at(seen, angle(box))))
    if not parts:
        return []
    parts.sort(key=lambda p: -p[0])
    kept = [p for p in parts if p[0] >= 0.15 * area(box)] or parts[:1]
    if len(seam_groups([(p[3], (p[1], p[2])) for p in kept], TILE_PX)) > 1:
        kept = parts[:1]
    return [(r, c, shift(corners, -c * TILE_PX, -r * TILE_PX)) for _, r, c, corners in kept]


def changes(site: str, data: dict, need: dict[str, list[int]]) -> dict:
    """What the points and answers of a site mean for its labels: vehicles to add, labels to
    remove, and places to ignore. Nothing is written."""
    found = base(site)
    by_id = {v["id"]: v for v in found["vehicles"]}
    add, remove, ignore = [], [], []

    def place(corners: Poly, source: str, entry: dict) -> None:
        if not any(math.dist(centre(corners), centre(a["corners"])) <= CLICK_PX / 2 for a in add):
            add.append({"corners": corners, "box": source, "at": entry["at"], "how": entry["how"]})

    def leave(corners: Poly, entry: dict, vehicle: str | None = None) -> None:
        ignore.append({"corners": corners, "at": entry["at"], "how": entry["how"], **({"vehicle": vehicle} if vehicle else {})})

    points = [q for q in data["passes"]["blind"]["points"] if q["kind"] == "unsure"]
    searched = data["passes"]["search"]["points"]
    if "search" not in need:  # every site clicked blind: those clicks are the truth
        for g in blind_gaps(site, data, need["blind"]):
            earlier = (data["answers"].get(f"b{g['id']}") or {}).get("answer")
            if earlier != "no":
                points.append({**g, "kind": "unsure"} if earlier == "unsure" else g)
        # The earlier search still counts where the whole site was not clicked again: one place, one entry.
        again = nearest_clicks([(q["x"], q["y"]) for q in searched], [(q["x"], q["y"]) for q in points])
        searched = [q for q, a in zip(searched, again) if not a]
    points = [*searched, *points]
    for q in points:
        corners, source = box_at((q["x"], q["y"]), found["vehicles"], found["proposals"])
        if q["kind"] == "vehicle":
            place(corners, source, q)
        elif match_points([(q["x"], q["y"])], [v["corners"] for v in found["vehicles"]])[0] < 0:
            leave(corners, q)
    current = site_questions(site, data, need)
    for q in current:
        if q["answer"] is None:
            continue
        entry = data["answers"][q["id"]]
        if q["answer"] == "unsure":
            leave(q["corners"], entry, q.get("vehicle"))
        elif "vehicle" in q:
            if q["answer"] == "no":
                remove.append(by_id[q["vehicle"]])
        elif q["answer"] == "vehicle":
            corners, source = (q["corners"], "model:" + max(q["models"], key=q["models"].get)) if q.get("models") else box_at(centre(q["corners"]), found["vehicles"], found["proposals"])
            place(corners, source, entry)
    return {"add": add, "remove": remove, "ignore": ignore, "open": sum(q["answer"] is None for q in current)}


def new_labels(site: str, todo: dict) -> dict[str, dict]:
    """The changed label files of a site, complete and not yet written."""
    files: dict[str, dict] = {}

    def file(stem: str) -> dict:
        if stem not in files:
            files[stem] = json.loads((RAW / f"{stem}.json").read_text())
        return files[stem]

    drop: dict[str, set[int]] = {}
    for v in todo["remove"]:
        for part in v["parts"]:
            drop.setdefault(part["tile"], set()).update(part["at"])
    unsure = {i["vehicle"] for i in todo["ignore"] if "vehicle" in i}
    for v in base(site)["vehicles"]:
        if v["id"] in unsure:
            for part in v["parts"]:
                file(part["tile"])["shapes"][part["at"][0]]["difficult"] = True
    for stem, indices in drop.items():
        data = file(stem)
        data["shapes"] = [s for i, s in enumerate(data["shapes"]) if i not in indices]
    names = {n: i for i, n in CLASS_NAMES.items()}
    for a in todo["add"]:
        for r, c, corners in tile_parts(a["corners"]):
            attributes = {"by": "human", "origin": "site-check", "how": a["how"], "box": a["box"], "at": a["at"]}
            file(f"{site}__{r}_{c}")["shapes"].append(shape(names["car"], [list(p) for p in corners], attributes))
    return files


def apply(write: bool) -> dict:
    """Applies all sites at once. Refuses while a pass, a question or the control is open.
    Interrupted, it goes on with the sites it had not reached."""
    p, result, blind_all = progress()
    if result["state"] in ("open", "confirm"):
        raise SystemExit(f"the control is not decided yet ({result['state']})")
    total = {"sites": 0, "added": 0, "removed": 0, "unsure": 0, "before": 0, "after": 0}
    complete, waiting = [], []
    sites = set(check_sites())
    for site in p["sites"]:
        data, need = load(site), needs(site, p, blind_all)
        if data.get("applied"):
            continue
        todo = changes(site, data, need) if site in sites and ready(data, need) else None
        (complete if todo and not todo["open"] else waiting).append((site, data, todo))
    if waiting:
        names = [f"{s} ({t['open']} questions)" if t else s for s, _, t in waiting]
        raise SystemExit("not finished: " + ", ".join(names))
    if write and complete:
        import snapshot

        print(f"label snapshot {snapshot.take('before site_check.py apply')[:12]}")
        write_json_atomic(PLAN, {**p, "controlResult": result})
    for site, data, todo in complete:
        before = len(base(site)["vehicles"])
        files = new_labels(site, todo)
        counts = {"added": len(todo["add"]), "removed": len(todo["remove"]), "unsure": len(todo["ignore"])}
        if write:
            data["ignore"] = todo["ignore"]
            data["applied"] = {"at": now(), "before": before, **counts}
            for stem, content in files.items():
                write_json_atomic(RAW / f"{stem}.json", content, indent=2)
                sync_label_sidecar(stem, content)
            write_json_atomic(site_file(site), data)
            after = len(base(site)["vehicles"])
            if after != before + counts["added"] - counts["removed"]:
                print(f"  note: {site} counts {after} vehicles, {before} + {counts['added']} - {counts['removed']} expected (seam rule)")
        else:
            after = before + counts["added"] - counts["removed"]
        print(f"  {site}: {before} vehicles, +{counts['added']} -{counts['removed']}, cannot tell {counts['unsure']}")
        for k, v in {"sites": 1, "before": before, "after": after, **counts}.items():
            total[k] += v
    if write and complete:
        import snapshot

        snapshot.take_or_warn("after site_check.py apply")
    return total


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("draw")
    sub.add_parser("status")
    a = sub.add_parser("apply")
    a.add_argument("--write", action="store_true", help="change the labels; without it only a preview")
    f = sub.add_parser("finish", help="after the last answer: apply, rebuild the dataset, measure")
    f.add_argument("--models", nargs="*", help="ONNX files to measure (default: the exported model)")
    f.add_argument("--json", help="write the report here as well")
    args = ap.parse_args()
    try:
        if args.cmd == "draw":
            print(f"control sections: {len(draw()['control'])}")
        elif args.cmd == "finish":
            import site_finish

            raise SystemExit(site_finish.run(args.models, args.json))
        elif args.cmd == "status":
            print(json.dumps(overview(), indent=1))
        else:
            print(json.dumps(apply(args.write)))
    except TileError as err:
        raise SystemExit(f"{err.code}: {err}") from err


if __name__ == "__main__":
    main()
