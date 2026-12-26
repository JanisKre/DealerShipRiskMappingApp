"""Checks, packs and uploads a release-candidate folder to the Hugging Face Hub.

release_candidate.py writes export/candidates/<version>/hub/. This tool never changes
that folder; it only reads it:

    python hub_publish.py verify export/candidates/<version>/hub
    python hub_publish.py smoke  export/candidates/<version>/hub      # needs onnxruntime + numpy
    python hub_publish.py bundle export/candidates/<version>/hub      # → ../hub-bundle.tar.gz
    python hub_publish.py unpack hub-bundle.tar.gz out/hub            # safe extraction (CI)
    python hub_publish.py upload export/candidates/<version>/hub --repo-id <owner>/<repo> --tag model-...

`verify` refuses a folder whose SHA256SUMS does not match, that holds files not listed
there, whose report is not publishable, whose lineage contains a research-only,
private (sites from the app) or unknown source, whose training did not finish, whose manifest lacks what the app needs, whose model card lacks its
YAML header, that holds a file outside the exact list of a release, a site id (new versions use
neutral names), coordinates or picture metadata, whose texts claim more than the interval supports,
that holds a local path such as /Users/<name> (scrub.py removes them), or
whose best.pt holds more than the model classes listed in checkpoints.py. `upload` runs
`verify` first, needs `huggingface_hub>=1.19.0`
(requirements-publish.txt, hash-pinned) and a token in HF_TOKEN — locally a
fine-grained write token for that one repo, in CI the short-lived token the "Publish model to Hugging Face"
workflow gets through Trusted Publishing (OIDC). The repo must already exist: the
OIDC token is scoped to it and cannot create one. A tag that exists on the Hub is never
moved; the upload stops instead.

Only the standard library, licences.py, scrub.py and checkpoints.py are imported at the top, so
the CI job does not need the training environment.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import sys
import tarfile
import urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import checkpoints  # noqa: E402
from licences import MISSING_YEAR, private, research_only  # noqa: E402
from scrub import has_local_path  # noqa: E402

MODEL = "dealer_vehicles"
REQUIRED = (f"{MODEL}.onnx", f"{MODEL}.json", "best.pt", "passport.json", "eval/report.json", "LICENSE", "NOTICE", "CITATION.cff", "README.md")
MANIFEST_KEYS = ("schemaVersion", "name", "version", "task", "imgsz", "gsdM", "classes", "vehicleClasses")
CARD_KEYS = ("license: agpl-3.0", "library_name: ultralytics")
TAG = re.compile(r"^model-[a-z0-9._-]{1,60}$")
REPO_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$")
EMAIL = re.compile(rb"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
TEXT_SUFFIXES = (".md", ".json", ".yaml", ".cff", "")
MAX_BUNDLE_BYTES = 2 * 1024**3
MAX_MEMBERS = 200
# Exactly these files may be published, per kind of report (release_candidate.py FILE_ROLES,
# sealed_release.py FILES; a test keeps the lists equal). A forgotten note, a label file or a
# picture of a site cannot slip through with a valid checksum.
COMMON_FILES = {f"{MODEL}.onnx", f"{MODEL}.json", "best.pt", "args.yaml", "passport.json", "example.jpg", "sample.jpg", "LICENSE", "NOTICE", "CITATION.cff", "README.md", "SHA256SUMS", "eval/README.md", "eval/report.json", "eval/app-val.json"}
ALLOWED = {
    None: COMMON_FILES | {"eval/app-test.json", "eval/baseline-test.json", "eval/ultralytics-test.json"},
    "sealed": COMMON_FILES | {"DATA.md", "eval/sealed-test.json"},
}
# Names that lead to a place. The card of 2026-12-22 and its revisions already names its sites.
OSM_ID = re.compile(rb"osm\d{5,}|openstreetmap\.org/(?:node|way|relation)/\d+")
APP_ID = re.compile(rb"[A-Z]{2}-app[0-9a-f]{10}(?![0-9a-z])")
COORDINATES = re.compile(rb"\"(?:lat|lon|lng|latitude|longitude)\"\s*:")
NAMED_BEFORE = re.compile(r"2026-12-22(\.\d+)?")
CLAIM_LIMITS = (0.01, 0.02, 0.03, 0.05)
WITHIN = re.compile(r"\bwithin\s*±?\s*(\d+(?:\.\d+)?)\s*(?:%|percent)", re.IGNORECASE)
ACCURACY = re.compile(r"\b\d+(?:\.\d+)?\s*(?:%|percent)\s+accura|\baccura\w*[^.\n]{0,30}\b\d+(?:\.\d+)?\s*(?:%|percent)", re.IGNORECASE)


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


WAIVABLE = {"gold-labels"}


def read_sums(hub: Path) -> dict[str, str]:
    sums: dict[str, str] = {}
    for line in (hub / "SHA256SUMS").read_text().splitlines():
        if not line.strip():
            continue
        digest, _, name = line.partition("  ")
        if not re.fullmatch(r"[0-9a-f]{64}", digest) or not name or name.startswith("/") or ".." in Path(name).parts:
            raise ValueError(f"bad SHA256SUMS line: {line!r}")
        sums[name] = digest
    return sums


def picture_metadata(data: bytes) -> list[str]:
    """Blocks of a JPEG or PNG that can name a place, a person or a program: EXIF (with GPS),
    XMP, IPTC, comments. Reads the file structure, so nothing has to be installed."""
    if data[:2] == b"\xff\xd8":
        found, i = [], 2
        names = {0xE1: "EXIF or XMP", 0xED: "IPTC", 0xFE: "comment"}
        while i + 4 <= len(data) and data[i] == 0xFF and data[i + 1] != 0xDA:
            if data[i + 1] == 0xFF:  # fill byte
                i += 1
                continue
            if data[i + 1] in names:
                found.append(names[data[i + 1]])
            i += 2 + int.from_bytes(data[i + 2 : i + 4], "big")
        return found
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        found, i = [], 8
        while i + 8 <= len(data):
            kind = data[i + 4 : i + 8]
            if kind in (b"eXIf", b"tEXt", b"iTXt", b"zTXt", b"tIME"):
                found.append(kind.decode())
            i += 12 + int.from_bytes(data[i : i + 4], "big")
        return found
    return ["neither JPEG nor PNG"]


def place_problems(hub: Path, names: set[str], report: dict) -> list[str]:
    """Site ids, coordinates and picture metadata. The findings do not repeat what was found:
    this output lands in public CI logs."""
    named = report.get("siteKeys") == "osm" or (report.get("kind") is None and NAMED_BEFORE.fullmatch(str(report.get("version"))) is not None)
    problems = []
    for name in sorted(names):
        data = (hub / name).read_bytes()
        if APP_ID.search(data):
            problems.append(f"site from the app named in {name}")
        if OSM_ID.search(data) and not named:
            problems.append(f"OpenStreetMap id in {name} (new versions use neutral site names)")
        if Path(name).suffix == ".json" and COORDINATES.search(data):
            problems.append(f"coordinates in {name}")
        if Path(name).suffix in (".jpg", ".png") and (found := picture_metadata(data)):
            problems.append(f"metadata in {name}: {', '.join(sorted(set(found)))}")
    return problems


def claim_problems(hub: Path, report: dict) -> list[str]:
    """The texts may not promise more than the numbers support."""
    texts = {n: (hub / n).read_text() for n in ("README.md", "DATA.md", "eval/README.md") if (hub / n).is_file()}
    out = [f"{n} states an accuracy in percent; the result is an error of the total and an error per site" for n, t in texts.items() if report.get("kind") == "sealed" and ACCURACY.search(t)]
    if report.get("kind") != "sealed":
        return [f"{n} claims an error within 1 %, which this evaluation cannot support" for n, t in texts.items() if any(float(v) <= 1 for v in WITHIN.findall(t))]
    s = report["sealed"]
    lo, hi = s["biasInterval"]
    supported = next((limit for limit in CLAIM_LIMITS if -limit <= lo and hi <= limit), None)
    if s.get("claim") != supported:
        out.append("the claim in eval/report.json does not follow from its interval")
    for n, t in texts.items():
        if any(supported is None or abs(float(v) / 100 - supported) > 1e-9 for v in WITHIN.findall(t)):
            out.append(f"{n} names a limit for the error that the interval does not support")
    if "A single lot is less certain" not in texts["README.md"]:
        out.append("the card does not give the error per site beside the total")
    rows = json.loads((hub / "eval" / "sealed-test.json").read_text())["perSite"].values()
    true, found = (sum(sum(r[k]) for r in rows) for k in ("expected", "predicted"))
    if (true, found) != (s["vehicles"], s["predicted"]) or abs(found / true - 1 - s["bias"]) > 6e-5:
        out.append("the counts per site do not add up to the result")
    return out


def verify(hub: Path) -> list[str]:
    """Problems with the folder; empty when it may be published."""
    problems: list[str] = []
    if not (hub / "SHA256SUMS").is_file():
        return [f"{hub} has no SHA256SUMS"]
    try:
        sums = read_sums(hub)
    except ValueError as e:
        return [str(e)]
    present = {str(f.relative_to(hub)) for f in hub.rglob("*") if f.is_file() or f.is_symlink()} - {"SHA256SUMS"}
    for f in hub.rglob("*"):
        if f.is_symlink():
            problems.append(f"symlink not allowed: {f.relative_to(hub)}")
    for name in sorted(present - set(sums)):
        problems.append(f"not in SHA256SUMS: {name}")
    for name, digest in sorted(sums.items()):
        path = hub / name
        if not path.is_file():
            problems.append(f"missing: {name}")
        elif sha256(path) != digest:
            problems.append(f"checksum mismatch: {name}")
    for name in REQUIRED:
        if name not in sums:
            problems.append(f"required file missing: {name}")
    # Named without the path itself: this output lands in public CI logs.
    for name in sorted(present):
        if (hub / name).is_file() and has_local_path(hub / name):
            problems.append(f"local path in {name} (run scrub.py on the folder)")
        if (hub / name).is_file() and Path(name).suffix in TEXT_SUFFIXES and EMAIL.search((hub / name).read_bytes()):
            problems.append(f"e-mail address in {name}")
    if problems:
        return problems
    # Whoever fine-tunes from best.pt loads its pickle: it may hold a model and nothing else.
    problems += [f"best.pt: {p}" for p in checkpoints.problems(hub / "best.pt")]

    report = json.loads((hub / "eval" / "report.json").read_text())
    if report.get("kind") not in ALLOWED:
        return [*problems, "unknown kind of report"]
    if unexpected := sorted(present - ALLOWED[report.get("kind")]):
        problems.append(f"files that do not belong into a release: {', '.join(unexpected)}")
    if report.get("kind") == "sealed" and (missing := {"DATA.md", "eval/sealed-test.json", "eval/app-val.json"} - present):
        return [*problems, f"required file missing: {', '.join(sorted(missing))}"]
    problems += place_problems(hub, present, report)
    problems += claim_problems(hub, report)
    if not report.get("publishable"):
        failed = [g["gate"] for g in report.get("gates", []) if not g.get("passed")]
        problems.append(f"report is not publishable (failed gates: {', '.join(failed) or 'unknown'})")
    # A documented exception is possible for the label-quality gate only, and the card must show it.
    for g in report.get("gates", []):
        if g.get("passed"):
            continue
        if g.get("gate") not in WAIVABLE or not g.get("waived"):
            problems.append(f"gate failed without a permitted exception: {g.get('gate')}")
        elif "Documented exception" not in (hub / "README.md").read_text():
            problems.append(f"the card does not state the exception for {g.get('gate')}")
    if report.get("testPartial"):
        problems.append("scored on a partial test split")
    passport = json.loads((hub / "passport.json").read_text())
    lineage = passport.get("lineageSources") or []
    bad = research_only(lineage) + [s for s in lineage if s == "unknown-ancestry"]
    if not lineage:
        problems.append("passport has no lineageSources")
    if bad:
        problems.append(f"lineage contains research-only or unknown sources: {', '.join(bad)}")
    if private(lineage):
        problems.append("the weights or their ancestors were trained on sites from the app")
    if passport.get("status", "finished") != "finished":
        problems.append(f"the training did not finish (passport status {passport['status']})")
    onnx_sha = sums[f"{MODEL}.onnx"]
    if passport.get("weightsSha256") and passport["weightsSha256"] != sums["best.pt"]:
        problems.append("passport weightsSha256 does not match best.pt")

    manifest = json.loads((hub / f"{MODEL}.json").read_text())
    for key in MANIFEST_KEYS:
        if key not in manifest:
            problems.append(f"manifest lacks {key}")
    if manifest.get("schemaVersion") != 1:
        problems.append("manifest schemaVersion is not 1")
    if manifest.get("sha256") and manifest["sha256"] != onnx_sha:
        problems.append("manifest sha256 does not match the ONNX file")
    conf = manifest.get("defaultConfidence")
    if conf is not None and not 0.05 <= conf <= 0.95:
        problems.append(f"manifest defaultConfidence {conf} out of range")
    if any("unknown ancestry" in str(s).lower() for s in manifest.get("trainingData", [])):
        problems.append("manifest trainingData says unknown ancestry")

    card = (hub / "README.md").read_text()
    head = card.split("---", 2)
    if not card.startswith("---\n") or len(head) < 3:
        problems.append("model card has no YAML header")
    else:
        for key in CARD_KEYS:
            if key not in head[1]:
                problems.append(f"model card header lacks `{key}`")
    if MISSING_YEAR in (hub / "NOTICE").read_text():
        problems.append("NOTICE lacks the year of an imagery source (fetch_tiles.py --backfill-meta, then release_candidate.py --render-only)")
    if "<owner>" in card:
        problems.append("model card still has the <owner> placeholder (pass --repo-id to release_candidate.py)")
    return problems


def smoke(hub: Path) -> str:
    """Runs the ONNX file once on a blank image and checks the output layout."""
    import numpy as np  # noqa: PLC0415
    import onnxruntime as ort  # noqa: PLC0415

    manifest = json.loads((hub / f"{MODEL}.json").read_text())
    size = int(manifest["imgsz"])
    session = ort.InferenceSession(str(hub / f"{MODEL}.onnx"), providers=["CPUExecutionProvider"])
    inp = session.get_inputs()[0]
    out = session.run(None, {inp.name: np.zeros((1, 3, size, size), dtype=np.float32)})[0]
    nc = len(manifest["classes"])
    fmt = manifest.get("outputFormat", "raw")
    if fmt == "raw":
        want = 4 + nc + (1 if manifest["task"] == "obb" else 0)
        if out.ndim != 3 or out.shape[1] != want:
            raise SystemExit(f"output shape {out.shape}, expected [1, {want}, N] for {nc} classes ({manifest['task']}, raw)")
    else:
        want = 7 if manifest["task"] == "obb" else 6
        if out.ndim != 3 or out.shape[2] != want:
            raise SystemExit(f"output shape {out.shape}, expected [1, N, {want}] (end2end)")
    if not np.isfinite(out).all():
        raise SystemExit("output holds NaN or infinity")
    return f"ONNX ok: input {inp.name} {list(inp.shape)}, output {list(out.shape)}"


def bundle(hub: Path, out: Path) -> Path:
    """A reproducible tar.gz of the folder (sorted, fixed times and owners)."""
    names = ["SHA256SUMS", *sorted(read_sums(hub))]
    with out.open("wb") as raw:
        import gzip  # noqa: PLC0415

        with gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0) as gz, tarfile.open(fileobj=gz, mode="w") as tar:
            for name in names:
                data = (hub / name).read_bytes()
                info = tarfile.TarInfo(f"hub/{name}")
                info.size, info.mtime, info.mode = len(data), 0, 0o644
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                tar.addfile(info, io.BytesIO(data))
    return out


def unpack(archive: Path, dest: Path) -> Path:
    """Extracts a bundle, accepting regular files under hub/ only."""
    if archive.stat().st_size > MAX_BUNDLE_BYTES:
        raise SystemExit("bundle too large")
    if dest.exists() and any(dest.iterdir()):
        raise SystemExit(f"{dest} is not empty")
    dest.mkdir(parents=True, exist_ok=True)
    total = 0
    with tarfile.open(archive, "r:gz") as tar:
        members = tar.getmembers()
        if len(members) > MAX_MEMBERS:
            raise SystemExit("bundle has too many members")
        for m in members:
            parts = Path(m.name).parts
            if not m.isfile() or not parts or parts[0] != "hub" or len(parts) < 2 or ".." in parts or m.name.startswith("/"):
                raise SystemExit(f"refusing bundle member {m.name!r}")
            total += m.size
            if total > MAX_BUNDLE_BYTES:
                raise SystemExit("bundle expands too large")
            target = dest.joinpath(*parts[1:])
            target.parent.mkdir(parents=True, exist_ok=True)
            src = tar.extractfile(m)
            assert src is not None
            with target.open("wb") as f:
                while chunk := src.read(1 << 20):
                    f.write(chunk)
    return dest


HF_TOKEN_URL = "https://huggingface.co/oauth/token"
HF_AUDIENCE = "https://huggingface.co"


def oidc_token(repo_id: str) -> str:
    """Trades the GitHub Actions OIDC token for a short-lived Hub token scoped to repo_id
    (Hugging Face Trusted Publishing). Needs `permissions: id-token: write`."""
    import urllib.parse  # noqa: PLC0415
    import urllib.request  # noqa: PLC0415

    url, bearer = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL"), os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    if not url or not bearer:
        raise SystemExit("no GitHub OIDC token available (run in Actions with id-token: write)")
    sep = "&" if "?" in url else "?"
    req = urllib.request.Request(f"{url}{sep}audience={urllib.parse.quote(HF_AUDIENCE, safe='')}", headers={"Authorization": f"Bearer {bearer}"})
    with urllib.request.urlopen(req, timeout=30) as r:  # noqa: S310 — URL comes from the Actions runner
        github_jwt = json.load(r)["value"]
    body = json.dumps({
        "grant_type": "urn:ietf:params:oauth:grant-type:token-exchange",
        "subject_token_type": "urn:ietf:params:oauth:token-type:id_token",
        "subject_token": github_jwt,
        "resource": repo_id,
    }).encode()
    req = urllib.request.Request(HF_TOKEN_URL, data=body, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:  # noqa: S310 — fixed https URL
            token = json.load(r)["access_token"]
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Hugging Face refused the token exchange ({e.code}); is a Trusted Publisher set up for {repo_id} with this repository, branch and workflow?") from None
    if os.environ.get("GITHUB_ACTIONS") == "true":
        print(f"::add-mask::{token}")
    return token


def hub_tag_exists(repo_id: str, tag: str, token: str) -> bool:
    """Whether the Hub repo has this tag, asked through a file of that revision.

    The refs endpoint answers 401 to the repo-scoped token of Trusted Publishing while the
    repo is private; reading files works with it. Only the Hub's own "revision not found"
    counts as no: any other error stops the upload."""
    from huggingface_hub import get_hf_file_metadata, hf_hub_url  # noqa: PLC0415
    from huggingface_hub.errors import RevisionNotFoundError  # noqa: PLC0415

    # .gitattributes is in every Hub repo from its first commit.
    get_hf_file_metadata(hf_hub_url(repo_id, ".gitattributes", revision="main"), token=token)
    try:
        get_hf_file_metadata(hf_hub_url(repo_id, ".gitattributes", revision=tag), token=token)
    except RevisionNotFoundError:
        return False
    return True


def version_key(version: str) -> tuple:
    """Orders versions by date, then by the revision number after the dot (2026-12-22.10 is
    newer than 2026-12-22.2), then by the rest."""
    m = re.match(r"(\d{4}-\d{2}-\d{2})(?:\.(\d+))?(.*)", version)
    return (m[1], int(m[2] or 0), m[3]) if m else ("", 0, version)


def hub_version(repo_id: str, token: str) -> str | None:
    """The version now on the Hub repo's main branch, from its eval/report.json."""
    from huggingface_hub import hf_hub_download  # noqa: PLC0415
    from huggingface_hub.errors import EntryNotFoundError  # noqa: PLC0415

    try:
        path = hf_hub_download(repo_id, "eval/report.json", revision="main", token=token)
    except EntryNotFoundError:
        return None  # a repo without a model yet
    return json.loads(Path(path).read_text())["version"]


def tag_on_hub(api, repo_id: str, tag: str, revision: str) -> bool:
    """Sets the Hub tag if the token may. Trusted Publishing tokens may not (401 or 403,
    seen 2026-12-22); the commit id then names the version. Other errors are raised."""
    from huggingface_hub.errors import HfHubHTTPError  # noqa: PLC0415

    try:
        api.create_tag(repo_id, tag=tag, tag_message=f"GitHub release {tag}", revision=revision, repo_type="model")
    except HfHubHTTPError as e:
        if getattr(e.response, "status_code", None) not in (401, 403):
            raise SystemExit(f"the files are on https://huggingface.co/{repo_id} at {revision}, but the tag {tag} was not created: {e}") from e
        return False
    return True


def upload(hub: Path, repo_id: str, tag: str, use_oidc: bool = False) -> str:
    if not REPO_ID.fullmatch(repo_id):
        raise SystemExit(f"invalid repo id {repo_id!r}")
    if not TAG.fullmatch(tag):
        raise SystemExit(f"invalid tag {tag!r} (expected model-...)")
    token = oidc_token(repo_id) if use_oidc else os.environ.get("HF_TOKEN")
    if not token:
        raise SystemExit("HF_TOKEN is not set")
    report = json.loads((hub / "eval" / "report.json").read_text())
    if tag.removeprefix("model-dealer-vehicles-") != report["version"]:
        raise SystemExit(f"tag {tag} does not belong to version {report['version']}")
    from huggingface_hub import HfApi  # noqa: PLC0415

    api = HfApi(token=token)
    if hub_tag_exists(repo_id, tag, token):
        raise SystemExit(f"tag {tag} already exists on {repo_id}; Hub tags are never moved")
    # Versions start with their date. Tags can be missing, so this is what keeps a second
    # run, or the run of an older release, from replacing what the Hub shows.
    current = hub_version(repo_id, token)
    if current and version_key(current) >= version_key(report["version"]):
        raise SystemExit(f"{repo_id} already holds version {current}; {report['version']} is not newer")
    info = api.upload_folder(
        repo_id=repo_id,
        repo_type="model",
        folder_path=str(hub),
        commit_message=f"Release {tag}",
        commit_description=f"Files and checksums from GitHub release {tag}. See eval/report.json for the gates.",
    )
    revision = getattr(info, "oid", None)
    if tag_on_hub(api, repo_id, tag, revision):
        return f"uploaded to https://huggingface.co/{repo_id} at {revision}, tagged {tag}"
    return f"uploaded to https://huggingface.co/{repo_id} at {revision}, without a Hub tag (the token may not set one); use the commit id as the version"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("verify", "smoke"):
        sub.add_parser(name).add_argument("hub", type=Path)
    b = sub.add_parser("bundle")
    b.add_argument("hub", type=Path)
    b.add_argument("--out", type=Path, help="default: <hub>/../hub-bundle.tar.gz")
    u = sub.add_parser("unpack")
    u.add_argument("archive", type=Path)
    u.add_argument("dest", type=Path)
    p = sub.add_parser("upload")
    p.add_argument("hub", type=Path)
    p.add_argument("--repo-id", required=True)
    p.add_argument("--tag", required=True)
    p.add_argument("--oidc", action="store_true", help="get the token through Trusted Publishing (GitHub Actions only)")
    args = ap.parse_args()

    if args.cmd == "unpack":
        print(unpack(args.archive, args.dest))
        return
    problems = verify(args.hub)
    if problems:
        for line in problems:
            print(f"  FAIL  {line}")
        raise SystemExit(1)
    if args.cmd == "verify":
        print(f"{args.hub}: checksums, report, lineage, manifest and card ok")
    elif args.cmd == "smoke":
        print(smoke(args.hub))
    elif args.cmd == "bundle":
        print(bundle(args.hub, args.out or args.hub.parent / "hub-bundle.tar.gz"))
    elif args.cmd == "upload":
        done = upload(args.hub, args.repo_id, args.tag, use_oidc=args.oidc)
        print(done)
        if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(summary, "a", encoding="utf-8") as f:
                f.write(done + "\n")


if __name__ == "__main__":
    main()
