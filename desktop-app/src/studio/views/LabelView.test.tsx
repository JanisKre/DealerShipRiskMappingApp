// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  api,
  ApiError,
  type Queue,
  type QueueSite,
  type Round,
  type Status,
} from "@studio/api";
import { saveQueue } from "@studio/editor/TileEditor";
import {
  advance,
  controlTimers,
  makeJob,
  makeStatus,
  renderStudio,
  stubImages,
  suggestion,
} from "@studio/test/renderStudio";
import { LabelView } from "./LabelView";

const site = (
  name: string,
  tiles: [done: boolean, questions: number][],
  more: Partial<QueueSite> = {},
): QueueSite => ({
  site: name,
  state: name.slice(0, 2),
  tiles: tiles.map(([done, questions], i) => ({
    stem: `${name}__0_${i}`,
    done,
    questions,
  })),
  done: tiles.filter(([done]) => done).length,
  questions: tiles.reduce((a, [, q]) => a + q, 0),
  heldOut: false,
  ...more,
});
const queue = (...sites: QueueSite[]): Queue => ({
  mode: "label",
  sites,
  skipped: [],
  locked: false,
});

async function open(
  q: Queue,
  more: Partial<Status> = {},
): Promise<{
  reload: ReturnType<typeof vi.fn>;
  update: (more: Partial<Status>) => Promise<void>;
}> {
  vi.mocked(api.queue).mockResolvedValue(q);
  const reload = vi.fn();
  const view = (m: Partial<Status>): React.JSX.Element => (
    <LabelView status={makeStatus(m)} reload={reload} />
  );
  const { rerender } = renderStudio(view(more));
  await advance(0);
  return {
    reload,
    update: async (m) => {
      rerender(view(m));
      await advance(0);
    },
  };
}

const click = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await advance(0);
};
const pick = async (role: "radio" | "tab", name: string): Promise<void> => {
  const el = screen.getByRole(role, { name });
  fireEvent.mouseDown(el, { button: 0 }); // tabs
  fireEvent.click(el); // toggles
  await advance(0);
};
/** The tile shown in the editor. */
const shown = (): string | null =>
  screen.getByRole("application").getAttribute("aria-label");

beforeEach(() => {
  controlTimers();
  stubImages();
  vi.spyOn(api, "queue");
  vi.spyOn(api, "tile").mockResolvedValue({
    image: "x.jpg",
    done: false,
    boxes: [suggestion(100, 100)],
  });
  vi.spyOn(api, "saveTile").mockResolvedValue({
    ok: true,
    done: true,
    questions: 0,
  });
});

describe("LabelView", () => {
  it("opens the first tile that is not finished and goes on from there", async () => {
    const { reload } = await open(
      queue(
        site("NW-demo", [
          [true, 0],
          [false, 2],
          [true, 0],
          [false, 1],
        ]),
      ),
    );
    expect(shown()).toBe("Kachel NW-demo__0_1");
    expect(screen.getByText("2 / 4 Kacheln")).toBeTruthy();
    expect(screen.getByText("3 offene Fragen")).toBeTruthy();
    expect(screen.getByText("Kachel 2 von 4")).toBeTruthy();
    await click(/Kachel fertig/);
    await advance(0);
    // The finished one in between is skipped; the list shows what was stored.
    expect(shown()).toBe("Kachel NW-demo__0_3");
    expect(screen.getByText("3 / 4 Kacheln")).toBeTruthy();
    expect(screen.getByText("1 offene Frage")).toBeTruthy();
    expect(reload).toHaveBeenCalledOnce();
    await click("Zurück");
    expect(shown()).toBe("Kachel NW-demo__0_2");
  });

  it("opens a tile from the list", async () => {
    await open(
      queue(site("NW-demo", [[false, 1]]), site("BY-demo", [[true, 0]])),
    );
    expect(screen.getByLabelText("Standort fertig")).toBeTruthy();
    await click("Kachel 1 von BY-demo, fertig");
    expect(shown()).toBe("Kachel BY-demo__0_0");
    expect(
      screen
        .getByRole("button", { name: "Kachel 1 von BY-demo, fertig" })
        .getAttribute("aria-current"),
    ).toBe("true");
  });

  it("shows edits of a tile you left once they are stored", async () => {
    await open(
      queue(
        site("NW-demo", [
          [false, 1],
          [false, 1],
        ]),
      ),
    );
    vi.mocked(api.saveTile).mockResolvedValue({
      ok: true,
      done: false,
      questions: 0,
    });
    await click("Ja");
    await click("Kachel 2 von NW-demo");
    await advance(0);
    expect(vi.mocked(api.saveTile).mock.lastCall![1]).toBe("NW-demo__0_0");
    expect(screen.getByText("1 offene Frage")).toBeTruthy();
    expect(saveQueue.pending()).toBe(0);
  });

  it("asks the audit questions of finished sites", async () => {
    await open(queue(site("NW-demo", [[false, 1]])));
    vi.mocked(api.queue).mockResolvedValue({ ...queue(), mode: "audit" });
    await pick("tab", "Audit");
    expect(api.queue).toHaveBeenLastCalledWith("audit");
    expect(screen.getByText(/^Keine Audit-Fragen/)).toBeTruthy();
    expect(screen.getByText("Keine Kachel ausgewählt.")).toBeTruthy();
  });

  it("takes answered audit tiles over together, test sites excepted", async () => {
    vi.spyOn(api, "questions").mockResolvedValue({
      mode: "audit",
      questions: [],
      boxes: {},
      heldOut: 0,
      left: 0,
    });
    const finish = vi
      .spyOn(api, "finishAnswered")
      .mockResolvedValue({ ok: true, finished: 2 });
    const { reload } = await open(
      queue(
        site("NW-demo", [
          [false, 0],
          [false, 0],
          [false, 1],
          [true, 0],
        ]),
        site("BY-test", [[false, 0]], { heldOut: true }),
      ),
    );
    await pick("tab", "Audit");
    await pick("radio", "Schnellprüfung");
    await click("2 beantwortete Kacheln übernehmen");
    await click("Abbrechen");
    expect(finish).not.toHaveBeenCalled();
    await click("2 beantwortete Kacheln übernehmen");
    await click("Übernehmen");
    await screen.findByText("2 Kacheln übernommen.");
    expect(reload).toHaveBeenCalledOnce();
    finish.mockRejectedValue(new ApiError("", "labels_locked", 409));
    await click("2 beantwortete Kacheln übernehmen");
    await click("Übernehmen");
    await screen.findByText(/Vorschläge werden gerade neu berechnet/);
  });

  it("goes from the quick check to a tile", async () => {
    vi.spyOn(api, "questions").mockResolvedValue({
      mode: "label",
      questions: [
        {
          stem: "NW-demo__0_1",
          index: 0,
          corners: suggestion(50, 50).corners,
          kind: "check",
        },
      ],
      boxes: {},
      heldOut: 0,
      left: 0,
    });
    await open(
      queue(
        site("NW-demo", [
          [false, 1],
          [false, 1],
        ]),
      ),
    );
    await pick("radio", "Schnellprüfung");
    await click("In der Kachel öffnen");
    expect(shown()).toBe("Kachel NW-demo__0_1");
  });

  it("leads a fresh setup to its next step", async () => {
    const none = { ...makeStatus().review, tiles: 0 };
    await open(queue(), {
      review: none,
      audit: none,
      sites: { ...makeStatus().sites, sites: 0, tiles: 0 },
    });
    expect(
      screen.getByRole("heading", { name: "Standortliste anlegen" }),
    ).toBeTruthy();
    expect(screen.getByText(/^Noch nichts zu labeln/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Händler-CSV hochladen" }),
    ).toBeTruthy();
  });

  it("says when nothing is open", async () => {
    await open(queue());
    expect(screen.getByText(/^Keine offenen Kacheln/)).toBeTruthy();
  });

  it("counts what is new since the last round that finished", async () => {
    const round = (run: string, state: Round["state"]): Round =>
      ({ run, state, checkedTiles: 80, finishedSites: 8 }) as Round;
    await open(queue(), {
      rounds: [round("round-02", "done"), round("round-03", "failed")],
    });
    expect(
      screen.getByText((_, el) =>
        Boolean(
          el?.tagName === "P" &&
          /seit Runde 02: Kacheln 12 · ganze Standorte 2/.test(el.textContent),
        ),
      ),
    ).toBeTruthy();
    await click("Speichern & neu trainieren");
    expect(
      screen.getByRole("heading", { name: "Speichern & neu trainieren" }),
    ).toBeTruthy();
  });

  it("shows a running round and loads the list again after the lock", async () => {
    const { update } = await open(queue(site("NW-demo", [[false, 1]])), {
      job: makeJob({
        step: "round",
        locked: true,
        stages: [{ key: "suggest_open", name: "x" }],
      }),
    });
    expect(
      screen.getByText(/Neue Vorschläge für offene Kacheln \(1\/1\)/),
    ).toBeTruthy();
    const before = vi.mocked(api.queue).mock.calls.length;
    await update({ job: null });
    expect(api.queue).toHaveBeenCalledTimes(before + 1);
  });

  it("reports a list that cannot be loaded", async () => {
    vi.mocked(api.queue).mockRejectedValue(new ApiError("", "http", 500));
    renderStudio(<LabelView status={makeStatus()} reload={vi.fn()} />);
    expect((await screen.findAllByText("Fehler 500.")).length).toBeTruthy();
  });
});
