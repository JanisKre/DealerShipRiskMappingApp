"""Checking the labels of the training sites: machines sort, the owner answers what is left.

    python train_proposals.py --weights ... --trained-on ...   # boxes of models that never saw the site
    python train_check.py collect                    # where models and labels disagree → candidates.json
    python train_check.py sheets                     # numbered crops for Claude (in Claude Code), without site names
    python train_check.py gold-sheets                # the same with places a person has answered: measures Claude
    python train_check.py measure                    # how often each automatic rule is right → rules.json
    python train_check.py sort                       # rules + candidates → questions, skipped, greyed out (preview)
    python train_check.py sort --write               # … and writes the questions for the studio
    python train_check.py finish --json out.json     # after the owner's last answer (next_round.py calls it)

What is compared: whole sites, with boxes from models that never trained on that site. Kinds:

* `missing`    a box no label covers: a vehicle nobody labelled, or something else
* `label`      a label no model sees anything under: perhaps not a vehicle
* `half`       a vehicle on a tile seam that has a label on one side only. The count of the site is
               right either way, but the other tile teaches "no vehicle". Never asked: greyed out.

Automatic decisions. A rule may close a question without the owner only if its precision was
measured on answers of a person, on other sites than those it was chosen on, and the lower end
of the 95 % interval is at least TRUST. Two answers of Claude models count as one opinion.
Validation and test sites are never touched. A random SAMPLE of what rules decided goes to the
owner like every other question, and every decision keeps who made it, by which rule, and what
the models and Claude said (`decisions.json`). A place nobody can decide is greyed out in the
training images (`ignore.json`, make_dataset.py): the model then learns neither "vehicle" nor
"background" there.

Files: `data/train-check/`. Questions go to `data/autolabel-audit/<tile>.json`, the queue the
studio shows; answers given there earlier stay in the same file under `earlier`.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import random
import sys
from collections import Counter

from common import DATA, RAW, SANDBOX, TILE_PX, corrected_labels, sha256_file, test_sites, tile_checked, tiles_by_site, val_sites, write_json_atomic
from geometry import Poly, area, bounding_box_at, angle, centre, clip, duplicate_labels, iou, rect, restore_clamped, seam_groups, visible_part
from site_check import GRID, join, merge_proposals, near, on_label, overlap, shift, stems, supported
from tiles import AUTOLABEL, AUTOLABEL_AUDIT, FORMAT_VERSION, read_tile

CHECK = DATA / "train-check"
PROPOSALS = CHECK / "proposals"
CANDIDATES = CHECK / "candidates.json"
CLAUDE = CHECK / "claude"
RULES = CHECK / "rules.json"
DECISIONS = CHECK / "decisions.json"
IGNORE = CHECK / "ignore.json"
APPLIED = CHECK / "applied.json"

# The public second model looks once and its scores are low on this imagery; ours look eight times.
SECOND = "yolo26x-obb"
# Scores from which a box without a label is a candidate at all.
ASK_OWN, ASK_SECOND = 0.12, 0.25
# A model that sees a whole vehicle across a seam this surely tells which halves have no label.
HALF_SCORE = 0.40
# A smaller part than this on the other side of a seam is not a recognisable vehicle.
HALF_MIN = 0.08
TRUST = 0.95
# Why the studio puts a question aside: it stays in the file and can be asked after all.
LITTLE_EFFECT = "little effect on the count"
SAMPLE = 0.05
SEED = 20261226
SECONDS_PER_ANSWER = 2.7  # measured on the owner's file times (median, reconciling two passes)
ANSWERS_MISSING = 3


def now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def train_sites() -> list[str]:
    """Training sites with nine finished tiles. Validation and test sites never, whatever a list says."""
    held = val_sites() | test_sites()
    return sorted(s for s, tiles in tiles_by_site().items() if s not in held and len(tiles) == GRID * GRID and all(map(tile_checked, tiles)))


def cells():
    return ((r, c) for r in range(GRID) for c in range(GRID))


def tile_rect(r: int, c: int) -> Poly:
    return rect(c * TILE_PX, r * TILE_PX, (c + 1) * TILE_PX, (r + 1) * TILE_PX)


def in_tile(corners: Poly, r: int, c: int) -> list[list[float]]:
    return [[round(x, 2), round(y, 2)] for x, y in shift(corners, -c * TILE_PX, -r * TILE_PX)]


# --- labels and earlier answers of a site ---------------------------------------------------


def vehicles(site: str) -> list[dict]:
    """The labelled vehicles as the dataset has them (second labels on a vehicle left out), in
    site pixels; `parts`: the label boxes they consist of."""
    parts = []
    for r, c in cells():
        stem = f"{site}__{r}_{c}"
        boxes = [restore_clamped(p, TILE_PX) for _, p in corrected_labels(RAW / f"{stem}.jpg")]
        drop, _ = duplicate_labels([visible_part(p, TILE_PX) for p in boxes])
        parts += [{"tile": stem, "index": i, "at": (r, c), "corners": shift(p, c * TILE_PX, r * TILE_PX)} for i, p in enumerate(boxes) if i not in drop]
    out = []
    for group in seam_groups([(p["corners"], p["at"]) for p in parts], TILE_PX):
        members = [parts[i] for i in group]
        out.append({"corners": join([m["corners"] for m in members]), "parts": members})
    return out


def earlier_answers(site: str) -> list[dict]:
    """What a person (or, marked, Claude) answered about boxes of this site before, in site pixels."""
    out = []
    for folder in (AUTOLABEL, AUTOLABEL_AUDIT):
        for r, c in cells():
            path = folder / f"{site}__{r}_{c}.json"
            if not path.exists():
                continue
            tile = read_tile(path)
            for b in [*tile["boxes"], *tile.get("earlier", [])]:
                if b.get("origin") == "manual" or b.get("decision") is None or b.get("trainCheck"):
                    continue
                out.append({**b, "queue": folder.name, "at": (r, c), "place": shift(b["corners"], c * TILE_PX, r * TILE_PX)})
    return out


def on_inner_seam(corners: Poly, at: tuple[int, int], reach: float = 4.0) -> bool:
    """Whether a tile's box touches a neighbouring tile: an answer about it may mean the half, not the vehicle."""
    r, c = at
    xs, ys = [p[0] for p in corners], [p[1] for p in corners]
    return (min(xs) < reach and c > 0) or (max(xs) > TILE_PX - reach and c < GRID - 1) or (min(ys) < reach and r > 0) or (max(ys) > TILE_PX - reach and r < GRID - 1)


# --- candidates -------------------------------------------------------------------------------


def own_score(models: dict[str, float]) -> float:
    return max((s for m, s in models.items() if m != SECOND), default=0.0)


def missing_halves(proposal: Poly, parts: list[dict]) -> tuple[list[dict], bool]:
    """(sides of a seam this vehicle lies on without a label, whether another side has one)."""
    whole, without, labelled = area(proposal) or 1.0, [], False
    for r, c in cells():
        side = clip(proposal, tile_rect(r, c))
        if area(side) < HALF_MIN * whole:
            continue
        if any(p["at"] == (r, c) and near(side, p["corners"]) and overlap(side, p["corners"]) >= 0.4 * area(side) for p in parts):
            labelled = True
        else:
            without.append({"at": [r, c], "corners": bounding_box_at(side, angle(proposal))})
    return without, labelled


def site_candidates(site: str, boxes: list[dict]) -> list[dict]:
    labelled = vehicles(site)
    parts = [p for v in labelled for p in v["parts"]]
    proposals = merge_proposals(boxes)
    before = earlier_answers(site)
    out = []

    def add(kind: str, corners: Poly, **extra) -> None:
        x, y = centre(corners)
        said = [a for a in before if near(a["place"], corners) and iou(a["place"], corners) >= 0.2]
        out.append({
            "id": f"{kind[0]}{round(x)}-{round(y)}", "site": site, "kind": kind, "corners": [[round(a, 1), round(b, 1)] for a, b in corners],
            "before": sorted({f"{'claude' if a.get('decidedBy') == 'claude' else 'person'}:{'no' if a['decision'] == 'no' else 'vehicle'}" for a in said}), **extra,
        })

    for p in proposals:
        own, second = own_score(p["models"]), p["models"].get(SECOND, 0.0)
        if on_label(p["corners"], labelled):
            if own >= HALF_SCORE:
                without, has_label = missing_halves(p["corners"], parts)
                for side in without if has_label else ():
                    add("half", side["corners"], models=p["models"])
        elif own >= ASK_OWN or second >= ASK_SECOND:
            add("missing", p["corners"], models=p["models"])
    for v in labelled:
        if not supported(v["corners"], proposals):
            add("label", v["corners"], models={}, parts=[{"tile": q["tile"], "index": q["index"], "corners": [list(p) for p in q["corners"]]} for q in v["parts"]])
    return out


def cmd_collect(_args) -> None:
    sites, out, skipped = [], [], []
    for site in train_sites():
        path = PROPOSALS / f"{site}.json"
        data = json.loads(path.read_text()) if path.exists() else {"models": [], "boxes": []}
        if not any(m["passes"] > 1 for m in data["models"]):
            skipped.append(site)
            continue
        sites.append(site)
        out += site_candidates(site, data["boxes"])
    write_json_atomic(CANDIDATES, {"formatVersion": FORMAT_VERSION, "created": now(), "sites": sites, "vehicles": sum(len(vehicles(s)) for s in sites), "candidates": out})
    print(f"{len(sites)} sites, {dict(Counter(c['kind'] for c in out))} → {CANDIDATES}")
    if skipped:
        print(f"{len(skipped)} sites have no boxes from a model of ours that never saw them: left out")


def candidates() -> list[dict]:
    return json.loads(CANDIDATES.read_text())["candidates"]


def key(c: dict) -> str:
    return f"{c['site']}/{c['id']}"


# --- crops for Claude ---------------------------------------------------------------------------


def cmd_sheets(args) -> None:
    """Crops of candidates Claude has not seen yet; `half` needs no opinion."""
    import context_sheets

    seen = set(claude_answers("open"))
    items = [c for c in candidates() if c["kind"] != "half" and key(c) not in seen]
    if args.kinds:
        items = [c for c in items if c["kind"] in args.kinds]
    if not items:
        raise SystemExit("nothing new to show")
    random.Random(SEED).shuffle(items)
    batch = next(f"open-{n}" for n in range(1, 1000) if not (CLAUDE / f"open-{n}.index.json").exists())
    names = context_sheets.write_sheets([{k: c[k] for k in ("id", "site", "kind", "corners")} for c in items], CLAUDE, batch)
    print(f"{len(items)} crops on {len(names)} sheets → {CLAUDE}/{batch}_*.png; answers go next to them as {batch}_NNN.txt")


def claude_answers(prefix: str) -> dict[str, str]:
    import context_sheets

    out = {}
    for path in sorted(CLAUDE.glob(f"{prefix}*.index.json")):
        for item in context_sheets.read_answers(CLAUDE, path.name.removesuffix(".index.json")):
            if item["claude"]:
                out[f"{item['site']}/{item.get('id')}"] = item["claude"]
    return out


def choosing_sites(sites: list[str]) -> set[str]:
    """Two fifths of the sites, drawn once by a fixed seed: rules are chosen on them, measured on the rest."""
    order = sorted(sites)
    random.Random(SEED).shuffle(order)
    return set(order[: len(order) * 2 // 5])


def answered_places(sites: list[str]) -> list[dict]:
    """Places a person answered about, one per spot, without those cut by a tile seam."""
    first, out = choosing_sites(sites), []
    for site in sites:
        taken: list[Poly] = []
        for a in earlier_answers(site):
            if a["origin"] != "model" or a["bucket"] == "sure" or a.get("decidedBy") == "claude" or on_inner_seam(a["corners"], a["at"]):
                continue
            if any(near(t, a["place"]) and iou(t, a["place"]) > 0.3 for t in taken):
                continue
            taken.append(a["place"])
            x, y = centre(a["place"])
            out.append({"id": f"g{round(x)}-{round(y)}", "site": site, "corners": [[round(p, 1), round(q, 1)] for p, q in a["place"]], "truth": a["decision"] != "no", "queue": a["queue"], "bucket": a["bucket"], "part": "choose" if site in first else "measure"})
    return out


def cmd_gold_sheets(args) -> None:
    import context_sheets

    pool, rng = answered_places(train_sites()), random.Random(SEED)
    rng.shuffle(pool)
    choose, measure = ([p for p in pool if p["part"] == part] for part in ("choose", "measure"))
    items = choose[: args.count * 3 // 10] + measure[: args.count - args.count * 3 // 10]
    rng.shuffle(items)
    names = context_sheets.write_sheets(items, CLAUDE, "gold")
    print(f"{len(items)} answered places on {len(names)} sheets → {CLAUDE}/gold_*.png")


# --- how often Claude is right ----------------------------------------------------------------------


def rule_table(items: list[dict], part: str) -> list[dict]:
    from vlm_review import wilson_lower

    rows = []
    for name, answers, means in (("sure vehicle", ("vehicle+",), True), ("vehicle", ("vehicle+", "vehicle"), True), ("sure no", ("no+",), False), ("no", ("no+", "no"), False)):
        group = [i for i in items if i["part"] == part and i["claude"] in answers]
        right = sum(i["truth"] == means for i in group)
        lower = wilson_lower(right, len(group))
        rows.append({"rule": name, "right": right, "n": len(group), "precision": round(right / len(group), 4) if group else None, "lower95": round(lower, 4), "allowed": lower >= TRUST})
    return rows


def cmd_measure(_args) -> None:
    import context_sheets

    items = [i for i in context_sheets.read_answers(CLAUDE, "gold") if i["claude"]]
    out = {"created": now(), "trust": TRUST, "choose": rule_table(items, "choose"), "measure": rule_table(items, "measure")}
    write_json_atomic(RULES, out, indent=1)
    for part in ("choose", "measure"):
        print(f"sites the rules were {'chosen' if part == 'choose' else 'measured'} on:")
        for r in out[part]:
            print(f"  Claude says {r['rule']:13} right {r['right']:4}/{r['n']:<4} {r['precision'] or 0:6.1%}, at least {r['lower95']:.1%}{'  allowed to decide' if part == 'measure' and r['allowed'] else ''}")


# --- sorting ---------------------------------------------------------------------------------------------


def contradictions(known: list[dict]) -> list[dict]:
    """Places a person answered about where Claude is sure of the opposite and the label still
    says what the person said. They came up while measuring Claude; some are slips."""
    import context_sheets

    out = []
    for item in context_sheets.read_answers(CLAUDE, "gold") if (CLAUDE / "gold.index.json").exists() else []:
        corners = [tuple(p) for p in item["corners"]]
        if item["claude"] != ("no+" if item["truth"] else "vehicle+"):
            continue
        if any(k["site"] == item["site"] and near(k["corners"], corners) and iou([tuple(p) for p in k["corners"]], corners) >= 0.2 for k in known):
            continue
        labelled = vehicles(item["site"])
        base = {"id": item["id"], "site": item["site"], "models": {}, "before": [f"person:{'vehicle' if item['truth'] else 'no'}"], "claude": item["claude"]}
        if item["truth"]:
            hit = max(labelled, key=lambda v: iou(v["corners"], corners) if near(v["corners"], corners) else 0.0, default=None)
            if hit and near(hit["corners"], corners) and iou(hit["corners"], corners) >= 0.5:
                out.append({**base, "kind": "label", "corners": [list(p) for p in hit["corners"]], "parts": [{"tile": q["tile"], "index": q["index"], "corners": [list(p) for p in q["corners"]]} for q in hit["parts"]]})
        elif not on_label(corners, labelled):
            out.append({**base, "kind": "missing", "corners": item["corners"]})
    return out


def place(c: dict, claude: str | None) -> tuple[str, int]:
    """(what happens to a candidate, its rank among the questions).

    `ask` goes to the owner (`core` first), `grey` is hidden from the training, `keep` leaves the
    labels as they are. Without the owner no label changes, so no rule has to be trusted here."""
    if c["kind"] == "half":
        return "grey", 0
    against = {"missing": ("vehicle+", "vehicle"), "label": ("no+", "no")}[c["kind"]]
    if claude == against[0]:
        return "ask", 1
    if claude == against[1]:
        return "ask", 2
    if claude in ({"missing": ("no+",), "label": ("vehicle+", "vehicle")}[c["kind"]]):
        return "keep", 0
    return "ask", 3  # unsure, a weak answer or none


def question(c: dict, order: int, tier: str) -> tuple[str, dict]:
    """(tile, box) of a candidate for the studio's queue: on the tile that holds most of it."""
    if c["kind"] == "label":
        main = max(c["parts"], key=lambda p: area([tuple(q) for q in p["corners"]]))
        stem, corners = main["tile"], [tuple(p) for p in main["corners"]]
        r, k = map(int, stem.rsplit("__", 1)[1].split("_"))
        extra = {"origin": "label", "labelIndex": main["index"]}
    else:
        corners = [tuple(p) for p in c["corners"]]
        r, k = max(cells(), key=lambda at: area(clip(corners, tile_rect(*at))))
        stem, extra = f"{c['site']}__{r}_{k}", {"origin": "model", "proposedBy": "own"}
    score = max(c["models"].values(), default=0.0)
    return stem, {
        "cls": 0, "corners": in_tile(corners, r, k), "score": round(score, 4), "votes": 0, "best": round(score, 4), "bucket": "check",
        "decision": None, "decidedBy": None, "decidedAt": None, "claude": None, "reviews": None, **extra,
        "trainCheck": key(c), "kind": c["kind"], "models": c["models"], "order": order, "tier": tier,
        **({"skip": LITTLE_EFFECT} if tier == "more" else {}),
    }


def sorted_candidates() -> list[dict]:
    """Every candidate with what happens to it: `do` (ask, grey, keep), `tier` and `order` of the questions."""
    found, said = candidates(), claude_answers("open")
    found = [{**c, "claude": said.get(key(c))} for c in found]
    found += contradictions(found)
    rng, out = random.Random(SEED), []
    for c in found:
        do, rank = place(c, c["claude"])
        sample = do == "keep" and rng.random() < SAMPLE
        out.append({**c, "do": "ask" if sample else do, "rank": rank or (1 if sample else 0), "sample": sample, "tier": None})
    asked = [c for c in out if c["do"] == "ask"]
    # Same kind together, the surest first: neighbouring crops then tend to have the same answer.
    asked.sort(key=lambda c: (c["rank"] > 2, c["kind"], c["rank"], -max(c["models"].values(), default=0.0), key(c)))
    for n, c in enumerate(asked, 1):
        c.update(order=n, tier="core" if c["rank"] <= 2 else "more")
    return out


def cmd_sort(args) -> None:
    found = sorted_candidates()
    asked = [c for c in found if c["do"] == "ask"]
    print(f"{'kind':8} {'Claude':9} " + " ".join(f"{d:>6}" for d in ("ask", "grey", "keep")))
    for (kind, claude), n in sorted(Counter((c["kind"], str(c["claude"])) for c in found).items()):
        row = Counter(c["do"] for c in found if c["kind"] == kind and str(c["claude"]) == claude)
        print(f"{kind:8} {claude:9} " + " ".join(f"{row[d]:6}" for d in ("ask", "grey", "keep")))
    for tier in ("core", "more"):
        n = sum(c["tier"] == tier for c in asked)
        print(f"{tier}: {n} questions, about {n * SECONDS_PER_ANSWER / 60:.0f} min")
    if not args.write:
        print("preview only: --write puts the questions into the studio's queue")
        return
    write_questions(found)


def write_questions(found: list[dict]) -> None:
    import snapshot

    if APPLIED.exists():
        raise SystemExit(f"the answers of this check were applied already ({APPLIED})")
    snapshot.take_or_warn("before new questions about training sites (train_check.py)")
    held, by_tile = val_sites() | test_sites(), {}
    asked = {key(c) for c in found if c["do"] == "ask"}
    # Sorted again after new boxes came in: a question you answered stays, even if it would not be asked now.
    earlier_round = {key(c): c for c in json.loads(DECISIONS.read_text())["candidates"]} if DECISIONS.exists() else {}
    answered = {b["trainCheck"] for t in queue().values() for b in t["boxes"] if b.get("trainCheck") and answer_of(b)} - asked
    found = [c for c in found if key(c) not in answered] + [earlier_round[k] for k in sorted(answered)]
    for c in sorted((c for c in found if c["do"] == "ask"), key=lambda c: c["order"]):
        if c["site"] in held:
            raise SystemExit(f"{c['site']} is not a training site")
        stem, box = question(c, c["order"], c["tier"])
        by_tile.setdefault(stem, []).append({**box, **({"sample": True} if c["sample"] else {})})
    for stem in sorted(set(queue()) | set(by_tile)):
        path = AUTOLABEL_AUDIT / f"{stem}.json"
        old = read_tile(path) if path.exists() else {}
        given = {b["trainCheck"]: b for b in old.get("boxes", []) if b.get("trainCheck") and b.get("decision")}
        boxes = [{**b, **{k: given[b["trainCheck"]].get(k) for k in ("decision", "decidedBy", "decidedAt")}} if b["trainCheck"] in given else b for b in by_tile.get(stem, [])]
        for i, b in enumerate(boxes):
            b["id"] = i
        earlier = [*old.get("earlier", []), *(b for b in old.get("boxes", []) if not b.get("trainCheck"))]
        write_json_atomic(path, {
            "formatVersion": FORMAT_VERSION, "image": f"{stem}.jpg", "size": TILE_PX, "weights": "train_check.py", "strict": False,
            "done": not boxes, "boxes": boxes, "earlier": earlier,
        })
    write_json_atomic(DECISIONS, {"formatVersion": FORMAT_VERSION, "created": now(), "claudeModel": "Claude in Claude Code, two views per crop (context_sheets.py)", "candidates": found})
    write_ignored([c for c in found if c["do"] == "grey"], [])
    snapshot.take_or_warn("questions about training sites written")
    print(f"{sum(map(len, by_tile.values()))} questions on {len(by_tile)} tiles → {AUTOLABEL_AUDIT}")


def write_ignored(always: list[dict], undecided: list[dict]) -> None:
    write_json_atomic(IGNORE, {
        "formatVersion": FORMAT_VERSION, "created": now(),
        "places": [{"site": c["site"], "corners": c["corners"], "why": why} for group, why in ((always, "half"), (undecided, "undecided")) for c in group],
    })


# --- after the owner's last answer ----------------------------------------------------------------------------


def answer_of(box: dict) -> str | None:
    """vehicle, no, unsure, or None. A question left open when its tile was finished is no answer."""
    decision = box.get("decision")
    if decision is None or box.get("decidedBy") in ("unanswered", None):
        return None
    return {"no": "no", "unsure": "unsure"}.get(decision, "vehicle")


def queue() -> dict[str, dict]:
    tiles = {p.stem: read_tile(p) for p in sorted(AUTOLABEL_AUDIT.glob("*.json"))}
    return {stem: t for stem, t in tiles.items() if any(b.get("trainCheck") for b in t["boxes"])}


def rehearsed(tiles: dict[str, dict]) -> None:
    """Made-up answers for a rehearsal in a copy; never on the real data."""
    if not SANDBOX:
        raise SystemExit("--rehearse needs TRAINING_DATA_DIR pointing at a copy of the data")
    rng = random.Random(SEED)
    for stem, tile in tiles.items():
        for b in tile["boxes"]:
            if b.get("trainCheck") and answer_of(b) is None:
                b.update(decision=rng.choice(("car", "car", "no", "unsure")), decidedBy="rehearsal", decidedAt=now())


def merge(stem: str, tile: dict) -> None:
    """Writes the answers of one tile into its labels, as review.py does for a finished audit tile."""
    from review import write_xanylabeling

    boxes = [{**b, "decision": {"vehicle": b["decision"], "no": "no"}.get(answer_of(b) or "")} if b.get("trainCheck") else b for b in tile["boxes"]]
    # An open question about a new box is neither yes nor no: it adds nothing here and is greyed out.
    write_xanylabeling(stem, {**tile, "boxes": [b for b in boxes if b["decision"] or b["origin"] == "label"]}, audit=True)


def other_parts(c: dict, main_tile: str, answer: str) -> int:
    """A vehicle on a seam has a label box on each tile. The queue asks once; this does the other sides."""
    from review import shape, sync_label_sidecar
    from site_check import tile_parts

    changed = 0
    if c["kind"] == "missing" and answer == "vehicle":
        labelled = [p for v in vehicles(c["site"]) for p in v["parts"]]
        for r, k, corners in tile_parts([tuple(p) for p in c["corners"]]):
            stem, whole = f"{c['site']}__{r}_{k}", shift(corners, k * TILE_PX, r * TILE_PX)
            if stem == main_tile or any(p["tile"] == stem and near(p["corners"], whole) and overlap(p["corners"], whole) >= 0.4 * area(whole) for p in labelled):
                continue
            path = RAW / f"{stem}.json"
            data = json.loads(path.read_text())
            data["shapes"].append(shape(0, [list(p) for p in corners], {"by": "human", "origin": "train-check", "how": "other side of a seam", "at": now()}))
            write_json_atomic(path, data, indent=2)
            sync_label_sidecar(stem, data)
            changed += 1
    elif c["kind"] == "label" and answer == "no":
        for part in c["parts"]:
            if part["tile"] == main_tile:
                continue
            r, k = map(int, part["tile"].rsplit("__", 1)[1].split("_"))
            target = shift([tuple(p) for p in part["corners"]], -k * TILE_PX, -r * TILE_PX)
            path = RAW / f"{part['tile']}.json"
            data = json.loads(path.read_text())
            keep = [s for s in data["shapes"] if iou(restore_clamped([tuple(p) for p in s["points"]], TILE_PX), target) < 0.9]
            if len(keep) == len(data["shapes"]) - 1:
                data["shapes"] = keep
                write_json_atomic(path, data, indent=2)
                sync_label_sidecar(part["tile"], data)
                changed += 1
    return changed


def cmd_finish(args) -> int:
    if APPLIED.exists():
        result = json.loads(APPLIED.read_text())
        print(f"applied already on {result['applied']}")
    else:
        if not DECISIONS.exists():
            print("no questions were written yet: train_check.py sort --write")
            return ANSWERS_MISSING
        tiles = queue()
        if args.rehearse:
            rehearsed(tiles)
        boxes = [b for t in tiles.values() for b in t["boxes"] if b.get("trainCheck")]
        open_core = sum(b["tier"] == "core" and answer_of(b) is None for b in boxes)
        if open_core and not args.accept_open:
            print(f"{open_core} important questions about training sites are still open (--accept-open: hide those places from the training and go on)")
            return ANSWERS_MISSING
        import snapshot

        sid = snapshot.take("before train_check.py finish")
        decided = json.loads(DECISIONS.read_text())
        found = {key(c): c for c in decided["candidates"]}
        count: Counter = Counter()
        undecided = []
        # First every tile (`labelIndex` counts in the file as it was asked about), then the other sides.
        for stem, tile in tiles.items():
            # A second start after a crash must not merge a tile twice: the label file tells.
            if not tile.get("done") and json.loads((RAW / f"{stem}.json").read_text()).get("auditMerged", "") < decided["created"]:
                merge(stem, tile)
                tile["done"] = True
            write_json_atomic(AUTOLABEL_AUDIT / f"{stem}.json", tile)
        for stem, tile in tiles.items():
            for b in tile["boxes"]:
                c, answer = found.get(b.get("trainCheck")), None
                if c is None:
                    continue
                answer = answer_of(b)
                count["answered" if answer else "open"] += 1
                count["added"] += c["kind"] == "missing" and answer == "vehicle"
                count["removed"] += c["kind"] == "label" and answer == "no"
                if c.get("sample") and answer:
                    count["sampled"] += 1
                    count["sampleOverruled"] += (answer == "vehicle") == (c["kind"] == "missing")
                if answer in (None, "unsure"):
                    undecided.append(c)
                else:
                    count["otherSides"] += other_parts(c, stem, answer)
        write_ignored([c for c in found.values() if c["do"] == "grey"], undecided)
        result = {"applied": now(), "snapshotBefore": sid, "rehearsal": bool(args.rehearse), "ignored": len(json.loads(IGNORE.read_text())["places"]), **{k: count[k] for k in ("answered", "open", "added", "removed", "otherSides", "sampled", "sampleOverruled")}}
        write_json_atomic(APPLIED, result, indent=1)
        snapshot.take_or_warn("after train_check.py finish")
        print(json.dumps(result))
    if args.json:
        write_json_atomic(args.json, result, indent=1)
    return 0


def main() -> None:
    from pathlib import Path

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("collect")
    s = sub.add_parser("sheets")
    s.add_argument("--kinds", nargs="+", choices=("missing", "label"))
    g = sub.add_parser("gold-sheets")
    g.add_argument("--count", type=int, default=640)
    sub.add_parser("measure")
    o = sub.add_parser("sort")
    o.add_argument("--write", action="store_true", help="put the questions into the studio's queue")
    f = sub.add_parser("finish")
    f.add_argument("--json", type=Path)
    f.add_argument("--accept-open", action="store_true", help="go on although important questions are open (they are greyed out)")
    f.add_argument("--rehearse", action="store_true", help="made-up answers, only in a copy (TRAINING_DATA_DIR)")
    args = ap.parse_args()
    commands = {"collect": cmd_collect, "sheets": cmd_sheets, "gold-sheets": cmd_gold_sheets, "measure": cmd_measure, "sort": cmd_sort, "finish": cmd_finish}
    sys.exit(commands[args.cmd](args) or 0)


if __name__ == "__main__":
    main()
