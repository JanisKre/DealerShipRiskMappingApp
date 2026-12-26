"""Confirm the pre-labels with the keyboard instead of drawing boxes.

    python autolabel.py && python review.py        # unfinished sites
    python review.py --audit                       # vehicles possibly missing in finished sites
    python review.py --port 8766

Opens http://127.0.0.1:8765 in your browser (local only, nothing leaves the
machine). Per tile:

1. Questions: one box at a time, zoomed. J = car, L = large vehicle,
   N = not a vehicle, Backspace = back. Claude's answer is shown when
   claude_review.py has one.
2. Tile check: all accepted boxes on the whole tile. Click on a vehicle
   without a box to add one (oriented like its neighbours; R turns it 90 deg,
   [ and ] by 5 deg, arrows move it, L makes it a large vehicle), click on a
   wrong box to drop it. Enter = tile done, next tile.

A finished tile is written as X-AnyLabeling JSON next to the image
(data/raw/<tile>.json, marked checked), exactly what label.py produces, so
make_dataset.py and X-AnyLabeling read it unchanged. Tiles you have already
started correcting in X-AnyLabeling are left alone. In --audit mode the tool
asks only about model boxes that have no label of yours, and adds the ones
you confirm to the existing tile JSON.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import math
import re
import secrets
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from tiles import AUTOLABEL, AUTOLABEL_AUDIT, accepted_boxes, asked_questions, box_key, open_questions, read_tile
from common import CLASS_NAMES, RAW, ROOT, TILE_PX, corrected_labels, site_of, tile_checked, write_json_atomic
from label import GENERATED

STEM = re.compile(r"^[A-Za-z0-9-]+__\d+_\d+$")
DECISIONS = {None, "car", "large_vehicle", "no"}
PAGE = ROOT / "review.html"
MAX_BODY = 2_000_000


# --- tile files ------------------------------------------------------------------


def started_in_xanylabeling(stem: str) -> bool:
    """True when the tool JSON exists and differs from what label.py generated: your edits."""
    path = RAW / f"{stem}.json"
    if not path.exists():
        return False
    generated = json.loads(GENERATED.read_text()) if GENERATED.exists() else {}
    return generated.get(stem) != hashlib.sha256(path.read_bytes()).hexdigest()


def direction(corners: list[list[float]]) -> float:
    (x0, y0), (x1, y1) = corners[0], corners[1]
    return math.atan2(y1 - y0, x1 - x0) % (2 * math.pi)


def provenance(b: dict, weights: str | None = None) -> dict:
    """Who put this box into the labels, kept in the shape's attributes (X-AnyLabeling
    keeps unknown attributes): `by` human / auto-sure / reviewer:<id> / app, the
    proposing model, and when it was decided."""
    if b.get("origin") == "manual":
        by = b.get("decidedBy") or "human"
    elif b.get("decision") is None:
        by = "auto-sure"
    else:
        by = b.get("decidedBy") or "human"
    out = {"by": by, "origin": b.get("origin", "model")}
    if b.get("origin") != "manual":
        out["proposedBy"] = b.get("proposedBy", "own")
        if weights:
            out["weights"] = Path(weights).parent.parent.name if "/weights/" in weights else Path(weights).name
        if b.get("support") is not None:
            out["secondSupport"] = b["support"]
    if b.get("decidedAt"):
        out["at"] = b["decidedAt"]
    return out


def shape(cls: int, corners: list[list[float]], attributes: dict | None = None) -> dict:
    return {
        "label": CLASS_NAMES[cls],
        "score": None,
        "points": [[float(x), float(y)] for x, y in corners],
        "group_id": None,
        "description": "",
        "difficult": False,
        "shape_type": "rotation",
        "flags": {},
        "attributes": attributes or {},
        "kie_linking": [],
        "direction": direction(corners),
    }


def write_xanylabeling(stem: str, tile: dict, audit: bool) -> None:
    """Writes the accepted boxes as X-AnyLabeling JSON, ticked as done.

    Audit: your existing shapes stay; confirmed missing vehicles are appended,
    labels you rejected are dropped, a class you changed is updated."""
    path = RAW / f"{stem}.json"
    new_shapes = [shape(b["cls"], b["corners"], provenance(b, tile.get("weights"))) for b in accepted_boxes(tile) if b.get("origin") != "label"]
    if audit:
        data = json.loads(path.read_text())
        shapes = [s for s in data.get("shapes", []) if s.get("shape_type") == "rotation" and len(s.get("points", [])) == 4]
        others = [s for s in data.get("shapes", []) if s not in shapes]
        drop, relabel = set(), {}
        for b in tile["boxes"]:
            if b.get("origin") == "label" and b.get("decision"):
                if b["decision"] == "no":
                    drop.add(b["labelIndex"])
                else:
                    relabel[b["labelIndex"]] = b["decision"]
        kept = []
        for i, s in enumerate(shapes):  # same order as corrected_labels, so labelIndex lines up
            if i in drop:
                continue
            if i in relabel:
                s = {**s, "label": relabel[i]}
            kept.append(s)
        data["shapes"] = others + kept + new_shapes
    else:
        data = {
            "version": "4.1.0",
            "flags": {},
            "checked": True,
            "shapes": new_shapes,
            "imagePath": f"{stem}.jpg",
            "imageData": None,
            "imageHeight": TILE_PX,
            "imageWidth": TILE_PX,
            "description": "",
        }
    data["checked"] = True
    if audit:
        data["auditMerged"] = dt.datetime.now().isoformat(timespec="seconds")
    write_json_atomic(path, data, indent=2)
    if audit:
        sync_label_sidecar(stem, data)


def sync_label_sidecar(stem: str, data: dict) -> None:
    """After an audit merge (or `gold.py adopt`) the tile's labels are the X-AnyLabeling shapes, not what the
    Labeln tab's sidecar (data/autolabel/<stem>.json) remembers. Without this, editing the
    tile there again would rewrite the labels from the stale sidecar and silently undo the
    audit. The sidecar's boxes become the merged labels, as decided boxes."""
    path = AUTOLABEL / f"{stem}.json"
    if not path.exists():
        return
    tile = read_tile(path)
    names = {n: i for i, n in CLASS_NAMES.items()}
    boxes = []
    for s in data.get("shapes", []):
        if s.get("shape_type") != "rotation" or len(s.get("points", [])) != 4 or s.get("label") not in names:
            continue
        attrs = s.get("attributes") or {}
        boxes.append(
            {
                "cls": names[s["label"]],
                "corners": [[float(x), float(y)] for x, y in s["points"]],
                "origin": "manual",
                "bucket": "manual",
                "decision": s["label"],
                "decidedBy": attrs.get("by", "audit"),
                "decidedAt": attrs.get("at"),
                "score": 1.0,
                "votes": 0,
            }
        )
    for i, b in enumerate(boxes):
        b["id"] = i
    tile["boxes"] = boxes
    if "auditMerged" in data:
        tile["auditMerged"] = data["auditMerged"]
    write_json_atomic(path, tile)


class TileError(ValueError):
    """A save the server refuses; `code` is stable so a UI can explain it in its own words."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def validate_boxes(boxes: object) -> list[dict]:
    """The page sends the whole box list back; accept only well-formed boxes."""
    if not isinstance(boxes, list) or len(boxes) > 2000:
        raise TileError("boxes_invalid", "boxes must be a list")
    out = []
    for b in boxes:
        if not isinstance(b, dict):
            raise TileError("boxes_invalid", "box must be an object")
        corners = b.get("corners")
        if (
            not isinstance(corners, list)
            or len(corners) != 4
            or not all(isinstance(p, list) and len(p) == 2 and all(isinstance(v, (int, float)) and -TILE_PX <= v <= 2 * TILE_PX for v in p) for p in corners)
        ):
            raise TileError("box_outside_tile", "corners must be 4 points inside the tile")
        if b.get("cls") not in CLASS_NAMES or b.get("decision") not in DECISIONS:
            raise TileError("boxes_invalid", "bad class or decision")
        if b.get("origin") not in ("model", "manual", "label"):
            raise TileError("boxes_invalid", "bad origin")
        if b["origin"] == "label" and not (isinstance(b.get("labelIndex"), int) and b["labelIndex"] >= 0):
            raise TileError("boxes_invalid", "label box without labelIndex")
        out.append(b)
    return out


def mark_human_decisions(before: list[dict], after: list[dict]) -> None:
    """A decision the page changed is yours: `decidedBy: human` and the time. The page
    sends back whatever `decidedBy` it loaded, so an earlier reviewer's or the app's
    name would otherwise stay on a box you overruled."""
    old = {(b.get("origin"), b.get("labelIndex"), box_key(b["corners"])): b for b in before}
    stamp = dt.datetime.now().isoformat(timespec="seconds")
    for b in after:
        prev = old.get((b.get("origin"), b.get("labelIndex"), box_key(b["corners"])))
        if prev is None:
            if b.get("origin") == "manual":
                b["decidedBy"], b["decidedAt"] = "human", b.get("decidedAt") or stamp
            continue
        if b.get("decision") != prev.get("decision"):
            b["decidedBy"], b["decidedAt"] = "human", stamp


def finalize(boxes: list[dict]) -> list[dict]:
    """Finishing a tile: unanswered model suggestions count as "no". An unanswered audit
    question about one of your labels keeps the label (decision stays None, so
    write_xanylabeling leaves it alone): a question you skipped is not a rejection."""
    out = []
    for b in boxes:
        unanswered = b.get("decision") is None and b.get("origin") == "model" and b.get("bucket") in ("check", "candidate")
        out.append({**b, "decision": "no"} if unanswered else b)
    return out


class Store:
    def __init__(self, audit: bool):
        self.audit = audit
        self.dir = AUTOLABEL_AUDIT if audit else AUTOLABEL

    def stems(self) -> list[str]:
        return sorted(p.stem for p in self.dir.glob("*.json") if STEM.fullmatch(p.stem))

    def lookup(self, requested: str) -> str | None:
        """The tile name as found on disk, never the requested text itself: paths are
        only ever built from names this server listed (no path injection)."""
        return {stem: stem for stem in self.stems()}.get(requested)

    def summary(self) -> dict:
        tiles, skipped = [], []
        for stem in self.stems():
            if not self.audit and started_in_xanylabeling(stem) and not tile_checked(RAW / f"{stem}.jpg"):
                skipped.append(stem)
                continue
            tile = read_tile(self.dir / f"{stem}.json")
            tiles.append({"stem": stem, "site": site_of(Path(stem)), "questions": len(asked := asked_questions(tile)), "left": len(open_questions(tile)) - len(asked), "done": bool(tile.get("done"))})
        return {"mode": "audit" if self.audit else "label", "tiles": tiles, "skipped": skipped, "classes": CLASS_NAMES}

    def tile(self, stem: str) -> dict:
        tile = read_tile(self.dir / f"{stem}.json")
        if self.audit:
            asked = {b["labelIndex"] for b in tile["boxes"] if b.get("origin") == "label"}
            tile["existing"] = [
                {"cls": c, "corners": [list(p) for p in pts]}
                for i, (c, pts) in enumerate(corrected_labels(RAW / f"{stem}.jpg"))
                if i not in asked
            ]
        return tile

    def save(self, stem: str, boxes: list[dict], done: bool) -> dict:
        """Stores the page's boxes. `done` finishes the tile; a draft (done=False) of a tile
        that is already finished keeps it finished and rewrites its labels, so editing a
        finished tile never silently reopens it (and a late draft cannot undo a finish).
        Returns the tile's state as stored: {"done", "questions"}."""
        path = self.dir / f"{stem}.json"
        tile = read_tile(path)
        if tile.get("done") and self.audit:
            raise TileError("audit_merged", "audit tile already merged")
        mark_human_decisions(tile.get("boxes", []), boxes)
        done = done or bool(tile.get("done"))
        if done:
            boxes = finalize(boxes)
        for i, b in enumerate(boxes):
            b["id"] = i
            b.setdefault("bucket", "manual" if b["origin"] == "manual" else "check")
            if b["origin"] == "manual":
                b.setdefault("score", 1.0)
                b.setdefault("votes", 0)
        tile["boxes"] = boxes
        tile["done"] = done
        write_json_atomic(path, tile)
        if done:
            write_xanylabeling(stem, tile, self.audit)
        return {"done": done, "questions": len(asked_questions(tile)) if not done else 0}


# --- HTTP ------------------------------------------------------------------------


def make_handler(store: Store, port: int, token: str):
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):  # quiet
            pass

        def send(self, status: int, body: bytes, ctype: str, nonce: str = "") -> None:
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Frame-Options", "DENY")
            # The page's one script is inline, so it is allowed by a nonce that changes with every load.
            script = f"'nonce-{nonce}'" if nonce else "'none'"
            self.send_header(
                "Content-Security-Policy",
                f"default-src 'self'; script-src {script}; style-src 'self' 'unsafe-inline'; "
                "img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
            )
            self.end_headers()
            self.wfile.write(body)

        def json(self, data, status: int = 200) -> None:
            self.send(status, json.dumps(data).encode(), "application/json")

        def guard(self) -> bool:
            # Local tool: refuse other hosts (DNS rebinding) and cross-site requests.
            if self.headers.get("Host") not in allowed_hosts:
                self.send(HTTPStatus.FORBIDDEN, b"forbidden", "text/plain")
                return False
            origin = self.headers.get("Origin")
            if origin and origin.split("//", 1)[-1] not in allowed_hosts:
                self.send(HTTPStatus.FORBIDDEN, b"forbidden", "text/plain")
                return False
            return True

        def stem_from(self, prefix: str) -> str | None:
            return store.lookup(self.path[len(prefix) :].split("?", 1)[0])

        def do_GET(self) -> None:  # noqa: N802
            if not self.guard():
                return
            if self.path == "/":
                nonce = secrets.token_urlsafe(16)
                page = PAGE.read_text(encoding="utf-8").replace("__REVIEW_TOKEN__", token).replace("__REVIEW_NONCE__", nonce)
                self.send(200, page.encode(), "text/html; charset=utf-8", nonce)
            elif self.path == "/api/state":
                self.json(store.summary())
            elif self.path.startswith("/api/tile/") and (stem := self.stem_from("/api/tile/")):
                self.json(store.tile(stem))
            elif self.path.startswith("/img/") and (stem := self.stem_from("/img/")):
                self.send(200, (RAW / f"{stem}.jpg").read_bytes(), "image/jpeg")
            else:
                self.send(HTTPStatus.NOT_FOUND, b"not found", "text/plain")

        def do_POST(self) -> None:  # noqa: N802
            if not self.guard():
                return
            if not secrets.compare_digest(self.headers.get("X-Review-Token", "").encode(), token.encode()):
                # The usual cause: review.py was restarted and the open page has the old token.
                self.json({"error": "reload the page: review.py was restarted"}, HTTPStatus.FORBIDDEN)
                return
            stem = self.stem_from("/api/tile/") if self.path.startswith("/api/tile/") else None
            length = int(self.headers.get("Content-Length") or 0)
            if stem is None or self.headers.get("Content-Type") != "application/json" or not 0 < length <= MAX_BODY:
                self.send(HTTPStatus.BAD_REQUEST, b"bad request", "text/plain")
                return
            try:
                body = json.loads(self.rfile.read(length))
                store.save(stem, validate_boxes(body.get("boxes")), bool(body.get("done")))
            except (ValueError, json.JSONDecodeError) as err:
                self.json({"error": str(err)}, HTTPStatus.BAD_REQUEST)
                return
            self.json({"ok": True})

    return Handler


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--audit", action="store_true", help="review data/autolabel-audit (autolabel.py --audit)")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()

    store = Store(args.audit)
    if not store.stems():
        raise SystemExit(f"no tiles in {store.dir} — run autolabel.py{' --audit' if args.audit else ''} first")
    summary = store.summary()
    if summary["skipped"]:
        print(f"{len(summary['skipped'])} tiles left out: already being corrected in X-AnyLabeling")
    open_q = sum(t["questions"] for t in summary["tiles"] if not t["done"])
    print(f"{len(summary['tiles'])} tiles, {open_q} open questions")
    url = f"http://127.0.0.1:{args.port}/"
    server = HTTPServer(("127.0.0.1", args.port), make_handler(store, args.port, secrets.token_urlsafe(24)))
    print(f"review at {url} — Ctrl+C to stop")
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")


if __name__ == "__main__":
    main()
