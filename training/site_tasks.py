"""Whole sites the owner clicks by hand with nothing drawn in: the new sealed test sites.

`data/site-tasks/<name>/plan.json`, written by whoever draws the sites:

    {"formatVersion": 1, "kind": "blind", "title": "New test sites",
     "tiles": "sealed/raw",              # folder below data/, never data/raw
     "sites": ["T001", "T002"],          # neutral names, in the order to work through
     "sections": {"T001": [0, 4, 8]},    # optional: only these ninths (row by row)
     "repeat": [["T001", 4]],            # optional: shown once more at the end
     "minSites": 1,                      # optional: so many from the top of the list are enough
     "closed": null}                     # a time: the clicks were used, nothing changes any more

Tiles are `<tiles>/<site>__<row>_<col>.jpg`, 640 px at 0.10 m. Clicks go to
`data/site-tasks/<name>/<site>.json`, passes `blind` and `repeat`, in the format of the
validation check (site_check.py). A sealed set knows no proposal, label or score: there is no
field for them, only tile images are served, and a set with other files next to its tiles or
in its folder is refused.

After the one model run, disputed places come back as plain questions. Whoever scores the set
writes `data/site-tasks/<name>/review.json`:

    {"formatVersion": 1, "questions": [{"id": "q001", "site": "T001", "x": 512.0, "y": 80.5}]}

Nothing else may stand there, so nobody can see who found a place. From then on the clicks are
closed. Answers go to `review-answers.json`: {"answers": {"q001": {"answer": "vehicle", "at": ...}}}.

Other scripts read the clicks with `task_points(name, site)` and `task_done(name)`.
"""

from __future__ import annotations

import datetime as dt
import json
import re
from pathlib import Path

import site_check as sc
from common import DATA, RAW, write_json_atomic

TASKS = DATA / "site-tasks"
NAME = re.compile(r"^[a-z0-9-]{1,40}$")
SITE = re.compile(r"^[A-Za-z0-9-]{1,40}$")
PASSES = ("blind", "repeat")
ALL = sc.section_ids("tiles")
REVIEW, ANSWERS = "review.json", "review-answers.json"
SCORED = "SCORED.json"  # beside the tile folder: the one model run has begun (sealed_score.py)
OWN_FILES = {Path(n).stem for n in ("plan.json", REVIEW, ANSWERS)}
# Half a car: the crop around a questioned place gets the same size as in the validation check.
PLACE_PX = 23


def wrong(text: str) -> sc.TileError:
    """The plan of a set is wrong; the text is for whoever wrote it."""
    return sc.fail("check_set_invalid", text)


def names() -> list[str]:
    return sorted(p.parent.name for p in TASKS.glob("*/plan.json") if NAME.match(p.parent.name))


def load_set(name: str) -> dict:
    """The checked plan of a set, with `sections` for every site and `folder` of its tiles."""
    if name not in names():
        raise sc.fail("check_invalid", "set")
    p = json.loads((TASKS / name / "plan.json").read_text())
    sites, sections, repeat = p.get("sites"), p.get("sections") or {}, p.get("repeat") or []
    if p.get("formatVersion") != 1 or p.get("kind") != "blind":
        raise wrong("formatVersion 1 and kind 'blind' expected")
    if not isinstance(sites, list) or not sites or len(set(sites)) != len(sites) or not all(isinstance(s, str) and SITE.match(s) for s in sites):
        raise wrong("sites: a list of different names")
    if not set(sections) <= set(sites) or not all(valid_sections(v) for v in sections.values()):
        raise wrong("sections: for each site a list out of 0..8")
    sections = {s: sorted(sections.get(s, ALL)) for s in sites}
    if not all(isinstance(r, list) and len(r) == 2 and r[0] in sections and r[1] in sections[r[0]] for r in repeat):
        raise wrong("repeat: [site, section] pairs out of the set")
    least = p.get("minSites", len(sites))
    if type(least) is not int or not 1 <= least <= len(sites) or not {r[0] for r in repeat} <= set(sites[:least]):
        raise wrong("minSites: a number of sites from the top of the list, with every repeat among them")
    folder = (DATA / str(p.get("tiles", ""))).resolve()
    if DATA.resolve() not in folder.parents or folder == RAW.resolve() or not folder.is_dir():
        raise wrong("tiles: a folder below data/, not data/raw")
    missing = [t for s in sites for t in sc.stems(s) if not (folder / f"{t}.jpg").exists()]
    if missing:
        raise wrong(f"{len(missing)} tiles missing, the first is {missing[0]}")
    extra = [f for f in folder.iterdir() if f.suffix != ".jpg" and not f.name.startswith(".")]
    extra += [f for f in (TASKS / name).iterdir() if f.stem not in {*sites, *OWN_FILES} and not f.name.startswith(".")]
    if extra:
        raise wrong(f"only tile images and clicks belong here, not {extra[0].name}")
    return {**p, "sections": sections, "repeat": repeat, "minSites": least, "folder": folder}


def valid_sections(v: object) -> bool:
    return isinstance(v, list) and bool(v) and len(set(v)) == len(v) and all(type(i) is int and i in ALL for i in v)


def due(p: dict, name: str) -> dict[str, list[int]]:
    """Sites of a pass and the sections to look at."""
    if name == "blind":
        return p["sections"]
    out: dict[str, list[int]] = {}
    for site, section in p["repeat"]:
        out.setdefault(site, []).append(section)
    return out


def load(name: str, site: str) -> dict:
    data = sc.read(TASKS / name / f"{site}.json", {"formatVersion": 1, "site": site, "passes": {}})
    for n in PASSES:
        data["passes"].setdefault(n, sc.empty_pass())
    return data


def overview() -> list[dict]:
    """Every set with its progress; a faulty plan shows as `error` instead of stopping the page."""
    out = []
    for name in names():
        try:
            p = load_set(name)
            asked = places(name, p)
        except (sc.TileError, ValueError, OSError) as err:
            out.append({"name": name, "title": name, "error": str(err)})
            continue
        passes = {n: [{"site": s, **sc.pass_state(load(name, s), n, need)} for s, need in due(p, n).items()] for n in PASSES}
        given = answers(name)
        review = {"total": len(asked), "open": sum(q["id"] not in given for q in asked)}
        out.append({"name": name, "title": str(p.get("title") or name), "closed": used(p, name), "minSites": p["minSites"], "enough": enough(p, name), "blindClosed": is_closed(p, name, "blind"), **passes, "review": review})
    return out


def used(p: dict, name: str) -> bool:
    """The clicks were scored, perhaps before every site was clicked: no click is wanted any more."""
    return bool(p.get("closed")) or (TASKS / name / REVIEW).exists() or (p["folder"].parent / SCORED).exists()


def enough(p: dict, name: str) -> bool:
    """The first `minSites` sites are clicked. Only these count: the list is in random order,
    so a gap in it would mean that somebody picked."""
    return all(sc.finished(load(name, s)["passes"]["blind"], p["sections"][s]) for s in p["sites"][: p["minSites"]])


def work_left() -> bool:
    """Clicks nobody has used yet, or places waiting for an answer."""
    return any(s["review"]["open"] or (not s["closed"] and not all(p["done"] for n in PASSES if not (n == "blind" and s["blindClosed"]) for p in s[n])) for s in overview() if "error" not in s)


def places(name: str, p: dict) -> list[dict]:
    """The disputed places of a scored set: id, site and position, in the order to ask. Empty before."""
    found = sc.read(TASKS / name / REVIEW, None)
    if found is None:
        return []
    asked = found.get("questions")
    if found.get("formatVersion") != 1 or not isinstance(asked, list) or not all(isinstance(q, dict) and valid_place(q, p) for q in asked) or len({q["id"] for q in asked}) != len(asked):
        raise wrong(f"{REVIEW}: questions with id, site, x and y expected, nothing else")
    return asked


def valid_place(q: dict, p: dict) -> bool:
    if set(q) != {"id", "site", "x", "y"} or not isinstance(q["id"], str) or not SITE.match(q["id"]) or q["site"] not in p["sections"]:
        return False
    return all(type(q[k]) in (int, float) and 0 <= q[k] <= sc.SITE_PX for k in ("x", "y"))


def answers(name: str) -> dict[str, dict]:
    return sc.read(TASKS / name / ANSWERS, {}).get("answers") or {}


def questions(name: str) -> dict:
    """The disputed places for the page: a point in the bare image, and your answer so far."""
    given = answers(name)
    out = []
    for q in places(name, load_set(name)):
        x, y = q["x"], q["y"]
        box = [[x - PLACE_PX, y - PLACE_PX], [x + PLACE_PX, y - PLACE_PX], [x + PLACE_PX, y + PLACE_PX], [x - PLACE_PX, y + PLACE_PX]]
        out.append({"site": q["site"], "id": q["id"], "kind": "review", "corners": box, "point": [x, y], "answer": given.get(q["id"], {}).get("answer")})
    return {"questions": out, "vehicles": {}}


def save_answer(name: str, question: object, answer: object) -> dict:
    """Stores one answer about a disputed place (null takes it back)."""
    p = load_set(name)
    if not isinstance(question, str) or answer not in (*sc.ANSWERS, None):
        raise sc.fail("check_invalid", "answer")
    if not sc.rules_approved():
        raise sc.fail("check_rules_open")
    if question not in {q["id"] for q in places(name, p)}:
        raise sc.fail("check_question_gone")
    given = answers(name)
    if answer is None:
        given.pop(question, None)
    else:
        given[question] = {"answer": answer, "by": "human", "at": dt.datetime.now().isoformat(timespec="seconds")}
    write_json_atomic(TASKS / name / ANSWERS, {"formatVersion": 1, "answers": given})
    return {"ok": True}


def open_pass(name: str, site: str, pass_name: str) -> tuple[dict, dict, list[int]]:
    p = load_set(name)
    if not sc.rules_approved():
        raise sc.fail("check_rules_open")
    need = due(p, pass_name).get(site) if pass_name in PASSES else None
    if need is None:
        raise sc.fail("check_site_unknown")
    if pass_name == "repeat" and not enough(p, name):
        raise sc.fail("check_repeat_early")
    return p, load(name, site), need


def is_closed(p: dict, name: str, pass_name: str) -> bool:
    """The first look ends when the second one starts, both when the set was used."""
    return used(p, name) or (pass_name == "blind" and any(load(name, s)["passes"]["repeat"]["sections"] for s, _ in p["repeat"]))


def view(name: str, site: str, pass_name: str) -> dict:
    """The bare site and your own clicks of this pass, nothing else."""
    p, data, need = open_pass(name, site, pass_name)
    return {**sc.pass_view(site, pass_name, data["passes"][pass_name], need, "tiles"), "tiles": sc.stems(site), "readOnly": is_closed(p, name, pass_name)}


def save(name: str, site: str, pass_name: str, body: dict) -> dict:
    p, data, need = open_pass(name, site, pass_name)
    if is_closed(p, name, pass_name):
        raise sc.fail("check_closed")
    data["passes"][pass_name] = new = sc.updated_pass(data["passes"][pass_name], body, need, pass_name, "tiles")
    write_json_atomic(TASKS / name / f"{site}.json", data)
    return {"ok": True, "points": len(new["points"]), "done": sc.finished(new, need)}


def image(name: str, stem: str) -> Path | None:
    p = load_set(name)
    known = {t: t for s in p["sites"] for t in sc.stems(s)}.get(stem)
    return p["folder"] / f"{known}.jpg" if known else None


def task_done(name: str) -> bool:
    """Enough sites are clicked, and every second look is finished."""
    p = load_set(name)
    return enough(p, name) and all(sc.finished(load(name, s)["passes"]["repeat"], need) for s, need in due(p, "repeat").items())


def task_points(name: str, site: str, pass_name: str = "blind") -> list[dict]:
    """The clicks of a finished pass: x, y in site pixels, kind `vehicle` or `unsure`."""
    need = due(load_set(name), pass_name)[site]
    own = load(name, site)["passes"][pass_name]
    if not sc.finished(own, need):
        raise SystemExit(f"{name}/{site}: the {pass_name} pass is not finished")
    return own["points"]
