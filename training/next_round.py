"""From the owner's last answer to a measured model, in one command that can be repeated.

    python next_round.py --background             # everything that is still to do; goes on when the terminal or an app is closed
    python next_round.py                          # the same in this terminal
    python next_round.py --stop                   # stops it; the next start goes on from there
    python next_round.py --status                 # what is done, what is missing
    python next_round.py --rehearse               # the same chain, very short, only in a copy (TRAINING_DATA_DIR)

Steps, each done once and noted in `data/studio/next-round/<tag>/state.json`:

1. val       the answers about the validation sites become labels (site_check.py finish)
2. train     the answers about the training sites become labels (train_check.py finish)
3. dataset   label snapshot, then make_dataset.py
4. plan      an entry in the experiment log, written before the first training
5. seeds     three trainings with RECIPE (train.py)
6. measure   each seed and the shipped model with the app's pipeline on the validation sites,
             each at the threshold the existing rule picks (app_benchmark.py)
7. report    comparison site by site, `bericht.md` in German, experiment entry closed

Start it again after a crash, a restart or an empty battery: finished steps are skipped and a
training goes on from its last epoch. On battery power it pauses and goes on by itself when the
charger is back; below 15 GB of free disk it stops with a message and loses nothing.

It never opens the test sites, never installs a model in the app and never publishes. The
report says what the numbers are; adopting the model or a threshold is the owner's decision.
"""

from __future__ import annotations

import argparse
import contextlib
import datetime as dt
import json
import os
import re
import shutil
import signal
import statistics
import subprocess
import sys
import time
from pathlib import Path

import app_benchmark
import experiment
import passport
import snapshot
import stats
import train_candidates
from common import DATA, ROOT, RUNS, SANDBOX, base_weight_dirs, dataset_record, find_base_weights, sha256_file, write_json_atomic, write_text_atomic

FOLDER = DATA / "studio" / "next-round"
SEEDS = (0, 1, 2)
# `release` without its early stop, so that the last ten epochs, in which whole tiles are seen, really run.
RECIPE = "release-full"
START = "yolo11s-obb.pt"
# The model the app ships and the threshold it uses there.
SHIPPED = "cand-2026-12-s0"
SHIPPED_CONF = 0.55
MIN_FREE_GB = 15.0
# So long the charger may be gone before a training pauses; pulling the plug to move the Mac is fine.
BATTERY_PATIENCE_S = 120
CHECK_EVERY_S = 20
MAX_CRASHES = 3
ANSWERS_MISSING = 3  # exit code of site_check.py finish and train_check.py finish
RULE = "the paired 95 % interval of the site errors, averaged over the seeds, against the shipped model lies entirely below 0"


class Stop(SystemExit):
    """Ends the run with a message; what is done stays done."""


def now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def say(text: str) -> None:
    print(f"{dt.datetime.now():%H:%M} {text}", flush=True)


# --- the machine ------------------------------------------------------------------------


def on_mains() -> bool:
    if sys.platform != "darwin":
        return True
    return "AC Power" in subprocess.run(["pmset", "-g", "batt"], capture_output=True, text=True).stdout


def free_gb() -> float:
    return shutil.disk_usage(DATA).free / 1e9


def check_disk() -> None:
    if (free := free_gb()) < MIN_FREE_GB:
        raise Stop(f"only {free:.1f} GB free, {MIN_FREE_GB:.0f} GB are needed: free some space and start next_round.py again")


def wait_for_mains() -> None:
    if not on_mains():
        say("on battery: waiting for the charger")
        while not on_mains():
            time.sleep(CHECK_EVERY_S)
        say("charger connected, going on")


def alive(pid: int, script: str) -> bool:
    """Whether this process still runs our script (a pid alone may belong to something else by now)."""
    found = subprocess.run(["ps", "-o", "command=", "-p", str(pid)], capture_output=True, text=True).stdout
    return script in found


def running(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        pass
    return True


@contextlib.contextmanager
def heavy_job(lock: Path | None, what: str):
    """One heavy job at a time on this computer: whoever creates the folder `lock` may compute.
    A lock whose process is gone does not count."""
    if lock is None:
        yield
        return
    owner, waiting = lock / "owner.txt", False
    while True:
        try:
            lock.mkdir()
            break
        except FileExistsError:
            pid = re.search(r"pid (\d+)", owner.read_text()) if owner.exists() else None
            if pid and not running(int(pid[1])):
                shutil.rmtree(lock, ignore_errors=True)
                continue
        if not waiting:
            say(f"another heavy job is running, waiting for {lock}")
            waiting = True
        time.sleep(CHECK_EVERY_S)
    try:
        owner.write_text(f"next_round.py, pid {os.getpid()}, start {now()}, {what}\n")
        yield
    finally:
        shutil.rmtree(lock, ignore_errors=True)


def keep_awake() -> None:
    """No idle sleep while this process runs on mains power (macOS)."""
    if sys.platform == "darwin":
        subprocess.Popen(["caffeinate", "-s", "-w", str(os.getpid())], start_new_session=True)


def in_background(args: list[str], log: Path) -> int:
    """Starts this script again in a session of its own, so that closing the terminal or the app
    it was started from does not end it. Returns its pid."""
    log.parent.mkdir(parents=True, exist_ok=True)
    with log.open("a", encoding="utf-8") as out:
        return subprocess.Popen([sys.executable, str(Path(__file__).resolve()), *args], cwd=ROOT, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT, start_new_session=True, preexec_fn=listen_to_interrupts if os.name == "posix" else None).pid


def listen_to_interrupts() -> None:
    """Runs in a new child: started in the background, it would inherit "ignore" for the signal end() sends."""
    signal.signal(signal.SIGINT, signal.SIG_DFL)


def end(child: subprocess.Popen) -> None:
    """Ends a training between two steps; its last finished epoch is on disk."""
    child.send_signal(signal.SIGINT)
    try:
        child.wait(60)
    except subprocess.TimeoutExpired:
        child.kill()
        child.wait()


# --- the round ---------------------------------------------------------------------------


class Round:
    def __init__(self, tag: str, rehearse: bool, seeds: tuple[int, ...] = SEEDS, recipe: str = RECIPE, accept_open: bool = False, lock: Path | None = None):
        self.tag, self.rehearse, self.accept_open, self.lock = tag, rehearse, accept_open, lock
        self.folder = FOLDER / tag
        self.path = self.folder / "state.json"
        self.state = json.loads(self.path.read_text()) if self.path.exists() else {"tag": tag, "created": now(), "rehearse": rehearse, "seeds": list(seeds), "recipe": recipe, "steps": {}}
        if self.state["rehearse"] != rehearse:
            raise Stop(f"round {tag} was started {'as a rehearsal' if self.state['rehearse'] else 'for real'}: use another --tag")
        self.seeds = self.state["seeds"]

    def save(self) -> None:
        write_json_atomic(self.path, self.state, indent=2)

    def done(self, step: str) -> bool:
        return "finished" in self.state["steps"].get(step, {})

    def finish(self, step: str, **result) -> None:
        self.state["steps"][step] = {**self.state["steps"].get(step, {}), **result, "finished": now()}
        self.save()

    def run_name(self, seed: int) -> str:
        return f"cand-{self.tag}-s{seed}"

    def call(self, step: str, script: str, *args: str, training: bool = False) -> int | None:
        """Runs one of our scripts, its output in `<step>.log`. Returns its exit code, or None when a
        training was paused because the charger went away."""
        with heavy_job(self.lock, script):
            return self.run(step, script, *args, training=training)

    def run(self, step: str, script: str, *args: str, training: bool) -> int | None:
        self.folder.mkdir(parents=True, exist_ok=True)
        check_disk()
        with (self.folder / f"{step}.log").open("a", encoding="utf-8") as log:
            log.write(f"\n--- {now()} {script} {' '.join(args)}\n")
            log.flush()
            child = subprocess.Popen([sys.executable, str(ROOT / script), *args], cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, preexec_fn=listen_to_interrupts if os.name == "posix" else None)
            self.state["child"] = {"pid": child.pid, "script": script}
            self.save()
            unplugged = None
            try:
                while (code := child.poll()) is None:
                    try:
                        child.wait(CHECK_EVERY_S)
                        continue
                    except subprocess.TimeoutExpired:
                        pass
                    if free_gb() < MIN_FREE_GB:
                        end(child)
                        check_disk()
                    if training:
                        unplugged = None if on_mains() else unplugged or time.monotonic()
                        if unplugged and time.monotonic() - unplugged > BATTERY_PATIENCE_S:
                            say("charger gone: training paused after its last finished epoch")
                            end(child)
                            return None
            except BaseException:
                if child.poll() is None:
                    end(child)
                raise
            finally:
                self.state.pop("child", None)
                self.save()
        return code

    def must(self, step: str, script: str, *args: str) -> None:
        if code := self.call(step, script, *args):
            raise Stop(f"{script} failed (exit code {code}): {self.folder / f'{step}.log'}")

    def wait_for_orphan(self) -> None:
        """A training that outlived the next_round.py that started it is not started a second time."""
        child = self.state.get("child")
        if child and alive(child["pid"], child["script"]):
            say(f"{child['script']} of the last run is still working, waiting for it")
            while alive(child["pid"], child["script"]):
                time.sleep(CHECK_EVERY_S)
        self.state.pop("child", None)

    # steps ---------------------------------------------------------------------------------

    def answers(self, step: str, script: str) -> None:
        out = self.folder / f"{step}.json"
        # site_check.py makes no answers up: a rehearsal needs them in its copy.
        extra = [*(["--rehearse"] if self.rehearse else []), *(["--accept-open"] if self.accept_open else [])] if step == "train" else []
        code = self.call(step, script, "finish", "--json", str(out), *extra)
        if code == ANSWERS_MISSING:
            raise Stop(f"the owner's answers about the {'validation' if step == 'val' else 'training'} sites are not complete yet; nothing was changed ({self.folder / f'{step}.log'})" + (". Questions left open on purpose: --accept-open" if step == "train" else ""))
        if code:
            raise Stop(f"{script} failed (exit code {code}): {self.folder / f'{step}.log'}")
        self.finish(step, result=str(out))

    def dataset(self) -> None:
        self.must("dataset", "make_dataset.py")
        record = dataset_record()
        if not record["datasetSha256"]:
            raise Stop("the dataset has no manifest: look at dataset.log")
        self.finish("dataset", **record)

    def check_dataset(self) -> None:
        """Every seed and every number of a round belong to the same labels."""
        if (have := dataset_record()["datasetSha256"]) != (want := self.state["steps"]["dataset"]["datasetSha256"]):
            raise Stop(f"the dataset was rebuilt since this round began ({str(want)[:12]} → {str(have)[:12]}): start a new round with --tag")

    def plan(self) -> None:
        change = f"train labels checked with train_check.py; runs cand-{self.tag}-s*"
        mine = [i for i, e in experiment.entries().items() if e["state"] == "registered" and e["change"] == change]
        if not mine:
            self.must(
                "plan", "experiment.py", "open",
                "--question", f"Does {self.state['recipe']} on checked labels count better than the shipped model?" + (" (rehearsal)" if self.rehearse else ""),
                "--change", change, "--baseline", SHIPPED, "--adopt-if", RULE,
                "--stop-if", "the mean over the seeds is not better than the shipped model", "--seeds", *map(str, self.seeds),
            )
            mine = [i for i, e in experiment.entries().items() if e["state"] == "registered" and e["change"] == change]
        self.finish("plan", experiment=mine[0])

    def trained(self, run: str) -> bool:
        p = passport.load(run)
        return bool(p) and not passport.unfinished(p) and (RUNS / run / "weights" / "best.pt").exists()

    def train(self, seed: int) -> None:
        """One training, however often it is interrupted."""
        run, step = self.run_name(seed), f"seed-{seed}"
        short = ["--epochs", "2", "--fraction", "0.03"] if self.rehearse else []
        start = find_base_weights(START)
        if start is None:
            raise Stop(f"{START} is missing in {base_weight_dirs()[0]}")
        crashes = 0
        while not self.trained(run):
            check_disk()
            if not self.rehearse:
                wait_for_mains()
            resume = passport.load(run) is not None and (RUNS / run / "weights" / "last.pt").exists()
            args = ["--name", run, "--resume"] if resume else [
                "--recipe", self.state["recipe"], "--seed", str(seed), "--name", run, "--model", str(start), "--device", "auto",
                "--experiment", self.state["steps"]["plan"]["experiment"], *short,
            ]
            say(f"{'going on with' if resume else 'training'} {run}")
            if self.call(step, "train.py", *args, training=not self.rehearse) and not self.trained(run):
                if all_epochs_ran(run):  # it died between its last epoch and the passport
                    passport.finish(run, {"completedBy": "next_round.py"})
                    continue
                crashes += 1
                say(f"{run} stopped unexpectedly ({crashes} of {MAX_CRASHES})")
                if crashes >= MAX_CRASHES:
                    raise Stop(f"{run} failed {MAX_CRASHES} times: {self.folder / f'{step}.log'}")
        self.finish(step, run=run, weightsSha256=sha256_file(RUNS / run / "weights" / "best.pt"))

    def measure(self) -> None:
        if not (RUNS / SHIPPED / "weights" / "best.pt").exists():
            raise Stop(f"the weights of the shipped model are missing: {RUNS / SHIPPED}")
        with heavy_job(self.lock, "app benchmark"):
            train_candidates.measure_app(SHIPPED)
        self.must("measure", "train_candidates.py", "--recipe", self.state["recipe"], "--tag", self.tag, "--seeds", *map(str, self.seeds), "--skip-trained", "--experiment", self.state["steps"]["plan"]["experiment"])
        summary = json.loads((train_candidates.EVALS / f"candidates-{self.tag}.json").read_text())
        if not summary["picked"]:
            raise Stop("no seed was picked: the app benchmark did not run (npm, desktop-app/node_modules)")
        self.finish("measure", picked=summary["picked"])

    def report(self) -> None:
        found = compare([self.run_name(s) for s in self.seeds], self.state["steps"]["measure"]["picked"])
        write_json_atomic(self.folder / "comparison.json", found, indent=2)
        write_text_atomic(self.folder / "bericht.md", german_report(self, found))
        entry = self.state["steps"]["plan"]["experiment"]
        if experiment.entries()[entry]["state"] == "registered":
            d = found["meanOverSeeds"]
            self.must("report", "experiment.py", "close", entry, "--decision", found["decision"], "--lesson",
                      f"mean over {len(self.seeds)} seeds: {d['difference']:+.2f} vehicles per site against the shipped model ({d['interval'][0]:+.2f} to {d['interval'][1]:+.2f})")
        self.finish("report", decision=found["decision"])

    def steps(self) -> list[tuple[str, object]]:
        return [
            ("val", lambda: self.answers("val", "site_check.py")),
            ("train", lambda: self.answers("train", "train_check.py")),
            ("dataset", self.dataset),
            ("plan", self.plan),
            *((f"seed-{s}", lambda s=s: self.train(s)) for s in self.seeds),
            ("measure", self.measure),
            ("report", self.report),
        ]

    def go(self) -> None:
        self.wait_for_orphan()
        for name, step in self.steps():
            if self.done(name):
                continue
            if self.done("dataset"):
                self.check_dataset()
            say(f"step {name}")
            step()
        snapshot.take_or_warn(f"next_round.py {self.tag} finished")
        say(f"done: {self.folder / 'bericht.md'}")


def all_epochs_ran(run: str) -> bool:
    rows, wanted = RUNS / run / "results.csv", ((passport.load(run) or {}).get("train") or {}).get("epochs")
    if not wanted or not rows.exists() or not (RUNS / run / "weights" / "best.pt").exists():
        return False
    last = rows.read_text().strip().splitlines()[-1].split(",")[0].strip()
    return last.isdigit() and int(last) >= wanted


# --- the comparison ------------------------------------------------------------------------


def counted(run: str, conf: float | None = None) -> tuple[dict, dict[str, int], dict[str, int]]:
    """(numbers, labelled and counted vehicles per site) of a run, at the threshold the rule picks or at `conf`."""
    report = json.loads(experiment.eval_path(run).read_text())
    picked, rows = app_benchmark.choose_threshold(report)
    conf = picked if conf is None else conf
    row = next(r for r in rows if abs(r["conf"] - conf) < 1e-9)
    return {"run": run, **row}, *app_benchmark.per_site(report, conf)


def decide(difference: float, interval: list[float]) -> str:
    if interval[1] < 0:
        return "adopted"
    return "rejected" if difference >= 0 else "unclear"


def compare(runs: list[str], picked: str) -> dict:
    """Every seed against the shipped model on the same validation sites; negative: the new model counts better."""
    base, expected, shipped = counted(SHIPPED)
    today = counted(SHIPPED, SHIPPED_CONF)[0]
    sites = sorted(expected)
    seeds, errors = [], []
    for run in runs:
        row, truth, predicted = counted(run)
        if truth != expected:
            raise Stop(f"{run} and {SHIPPED} were measured against different labels")
        paired = stats.paired_difference(expected, predicted, shipped, sites)
        seeds.append({**row, "difference": paired["meanAbsErrorDifference"], "interval": paired["interval"]})
        errors.append({s: abs(predicted[s] - expected[s]) for s in sites})
    mean = [statistics.mean(e[s] for e in errors) - abs(shipped[s] - expected[s]) for s in sites]
    interval = [round(v, 3) for v in stats.bca_interval(mean, statistics.mean)]
    difference = round(statistics.mean(mean), 3)
    chosen = counted(picked)[2]
    return {
        "sites": len(sites), "vehicles": sum(expected.values()), "shipped": base, "shippedToday": today, "seeds": seeds, "picked": picked,
        "meanOverSeeds": {"difference": difference, "interval": interval},
        "decision": decide(difference, interval),
        "perSite": [{"site": s, "labelled": expected[s], "shipped": shipped[s], "new": chosen[s]} for s in sites],
    }


def de(value: float, digits: int = 1, sign: bool = False) -> str:
    return f"{value:{'+' if sign else ''}.{digits}f}".replace(".", ",").replace("-", "−")


def german_report(r: Round, found: dict) -> str:
    def row(name: str, m: dict) -> str:
        return f"| {name} | {de(m['conf'], 2)} | {de(100 * m['wape'])} % | {de(100 * m['bias'], 1, True)} % | {de(m['mae'])} |"

    d, picked = found["meanOverSeeds"], next(s for s in found["seeds"] if s["run"] == found["picked"])
    verdict = {
        "adopted": "**Das neue Modell zählt besser als das ausgelieferte**, und der Unterschied ist größer als der Zufall zwischen den Standorten.",
        "unclear": "**Ein Vorteil des neuen Modells ist nicht nachgewiesen.** Der Unterschied kann Zufall zwischen den Standorten sein. Nach der vorher festgelegten Regel bleibt es beim ausgelieferten Modell.",
        "rejected": "**Das neue Modell zählt nicht besser.** Nach der vorher festgelegten Regel bleibt es beim ausgelieferten Modell.",
    }[found["decision"]]
    runs = "Ein Lauf" if len(found["seeds"]) == 1 else f"Im Mittel über {len(found['seeds'])} Läufe"
    moved = sorted(found["perSite"], key=lambda s: abs(s["new"] - s["labelled"]) - abs(s["shipped"] - s["labelled"]))
    show = [*moved[:5], *(s for s in moved[-5:] if s not in moved[:5])]
    train = Path(r.state["steps"]["train"]["result"])
    checked = json.loads(train.read_text()) if train.exists() else {}
    labels = [f"- Trainingsstandorte: {checked.get('added', 0)} Fahrzeuge ergänzt, {checked.get('removed', 0)} Labels entfernt, {checked.get('ignored', 0)} unklare Stellen ausgegraut."] if checked else []
    return "\n".join([
        *(["> **Probelauf mit erfundenen Antworten und Kurztraining. Die Zahlen bedeuten nichts.**", ""] if r.rehearse else []),
        f"# Neue Runde {r.tag}", "",
        verdict, "",
        f"{runs}: {de(d['difference'], 2, True)} Fahrzeuge Fehler je Standort gegenüber dem ausgelieferten Modell, beide mit ihrer Schwelle nach der Regel (95 %: {de(d['interval'][0], 2, True)} bis {de(d['interval'][1], 2, True)}; negativ ist besser).", "",
        f"## Zahlen auf {found['sites']} Validierungsstandorten ({found['vehicles']} Fahrzeuge)", "",
        "| Modell | Schwelle | Zählfehler je Standort (WAPE) | Gesamtabweichung | Fahrzeuge je Standort daneben |", "| --- | --- | --- | --- | --- |",
        row("Ausgeliefert, Schwelle wie heute in der App", found["shippedToday"]),
        row("Ausgeliefert, Schwelle nach der Regel", found["shipped"]),
        *(row(f"Neu, Lauf {s['run'].rsplit('-s', 1)[1]}{' (ausgewählt)' if s['run'] == found['picked'] else ''}", s) for s in found["seeds"]), "",
        "## Standorte mit der größten Änderung", "",
        "| Standort | Labels | Ausgeliefert | Neu |", "| --- | --- | --- | --- |",
        *(f"| {s['site']} | {s['labelled']} | {s['shipped']} | {s['new']} |" for s in show), "",
        "## Grundlage", "",
        *labels,
        f"- Datensatz {str(r.state['steps']['dataset']['datasetSha256'])[:12]}, Label-Stand {str(r.state['steps']['dataset']['labelSnapshot'])[:12]}, Versuch {r.state['steps']['plan']['experiment']}.",
        f"- Ausgewählt ist der Lauf mit dem kleinsten Zählfehler ({picked['run']}). Seine Zahl ist deshalb etwas zu günstig; der Mittelwert über die Läufe ist ehrlicher.",
        "- Schwelle und Auswahl stammen von denselben Validierungsstandorten. Ein Nachweis ist erst die einmalige Messung auf neuen Teststandorten.",
        "- Nicht angefasst: Teststandorte, das Modell in der App, veröffentlichte Dateien.", "",
        "## Deine Entscheidung", "",
        "1. Soll dieser Lauf der Kandidat für den Nachweis auf den neuen Teststandorten werden?" if found["decision"] == "adopted" else "1. Beim ausgelieferten Modell bleiben (Regel) oder erst weitere Versuche abwarten?",
        f"2. Soll die Schwelle der App von {de(SHIPPED_CONF, 2)} auf {de((picked if found['decision'] == 'adopted' else found['shipped'])['conf'], 2)} geändert werden? Das ändert Fahrzeugzahlen und Hagelschaden aller Standorte.", "",
    ])


def latest_tag(rehearse: bool) -> str | None:
    """The round that is still open, so that a second start needs no name."""
    open_rounds = []
    for path in FOLDER.glob("*/state.json"):
        state = json.loads(path.read_text())
        if state["rehearse"] == rehearse and "finished" not in state["steps"].get("report", {}):
            open_rounds.append((state["created"], state["tag"]))
    return max(open_rounds)[1] if open_rounds else None


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tag", help="name of the round (default: the open one, else today's date)")
    ap.add_argument("--seeds", type=int, nargs="+", default=list(SEEDS))
    ap.add_argument("--recipe", default=RECIPE, help=f"recipe of train.py (default {RECIPE})")
    ap.add_argument("--accept-open", action="store_true", help="go on although important questions about training sites are open (those places are greyed out)")
    ap.add_argument("--lock", type=Path, metavar="FOLDER", help="share the computer with other jobs: compute only while this folder is ours")
    ap.add_argument("--rehearse", action="store_true", help="tiny trainings, only with TRAINING_DATA_DIR set to a copy")
    ap.add_argument("--background", action="store_true", help="go on without this terminal; output in next-round/<tag>/next_round.log")
    ap.add_argument("--stop", action="store_true", help="stop the running round; the next start goes on from there")
    ap.add_argument("--status", action="store_true")
    args = ap.parse_args()
    lock = FOLDER / "running.pid"
    pid = int(lock.read_text() or 0) if lock.exists() else 0
    active = pid if pid and alive(pid, "next_round.py") else None
    if args.stop:
        if active:
            os.kill(active, signal.SIGINT)
        print(f"stopping (pid {active}), a training after its last finished epoch" if active else "no round is running")
        return
    if args.rehearse and not SANDBOX:
        ap.error("--rehearse needs TRAINING_DATA_DIR pointing at a copy of the data")
    tag = args.tag or latest_tag(args.rehearse) or f"{dt.date.today():%Y-%m-%d}{'-probe' if args.rehearse else ''}"
    r = Round(tag, args.rehearse, tuple(args.seeds), args.recipe, args.accept_open, args.lock)
    if args.status:
        for name, _ in r.steps():
            print(f"  {name:10} {r.state['steps'].get(name, {}).get('finished', 'open')}")
        print(f"running, pid {active}" if active else "not running")
        return
    if not app_benchmark.available():
        raise Stop("npm or desktop-app/node_modules is missing: run `npm ci` in desktop-app/ first")
    if active:
        raise Stop(f"next_round.py is running already (pid {active})")
    if args.background:
        log = r.folder / "next_round.log"
        started = in_background([*(a for a in sys.argv[1:] if a != "--background"), *([] if args.tag else ["--tag", tag])], log)
        print(f"round {tag} runs in the background (pid {started})\n  output: {log}\n  state:  python next_round.py --status\n  stop:   python next_round.py --stop")
        return
    keep_awake()
    FOLDER.mkdir(parents=True, exist_ok=True)
    lock.write_text(str(os.getpid()))
    try:
        r.go()
    finally:
        lock.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
