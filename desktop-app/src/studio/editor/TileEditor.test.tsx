// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, type LabelMode, type SaveResult } from "@studio/api";
import {
  advance,
  canvas,
  rect,
  renderStudio,
  suggestion,
  controlTimers,
} from "@studio/test/renderStudio";
import type { TileBox, TileData } from "./boxes";
import { fromCorners } from "./geometry";
import { saveQueue, TileEditor, type TileEditorProps } from "./TileEditor";

const STEM = "NW-demo__1_1";
/** The pause after the last change before a draft is stored. */
const AUTOSAVE = 1300;

const sure = (x: number, y: number, more: Partial<TileBox> = {}): TileBox =>
  suggestion(x, y, { bucket: "sure", ...more });

const saved = (more: Partial<SaveResult> = {}): SaveResult => ({
  ok: true,
  done: false,
  questions: 0,
  ...more,
});

const saveTile = (): ReturnType<typeof vi.mocked<typeof api.saveTile>> =>
  vi.mocked(api.saveTile);
/** The boxes of the last save. */
const stored = (): TileBox[] => saveTile().mock.lastCall![2];

const props = (more: Partial<TileEditorProps> = {}): TileEditorProps => ({
  mode: "label",
  stem: STEM,
  stems: new Set([STEM]),
  position: "Kachel 5 von 9",
  locked: false,
  hasPrev: true,
  hasNext: true,
  onNavigate: vi.fn(),
  onSaved: vi.fn(),
  ...more,
});

/** Opens a tile and waits until it is there. */
async function open(
  boxes: TileBox[],
  more: Partial<TileEditorProps> = {},
  tile: Partial<TileData> = {},
): Promise<TileEditorProps & ReturnType<typeof renderStudio>> {
  vi.mocked(api.tile).mockResolvedValue({
    image: `${more.stem ?? STEM}.jpg`,
    done: false,
    boxes,
    ...tile,
  });
  const p = props(more);
  const result = renderStudio(<TileEditor {...p} />);
  await advance(0);
  return { ...p, ...result };
}

const key = (k: string, more: KeyboardEventInit = {}): boolean =>
  fireEvent.keyDown(canvas().svg, { key: k, ...more });

const click = (name: string | RegExp): boolean =>
  fireEvent.click(screen.getByRole("button", { name }));

/** Presses at the first point, moves over the others, lets go. */
function drag(from: [number, number], ...to: [number, number][]): void {
  const { svg, at } = canvas();
  // Fixed once: panning moves the image under the pointer.
  const points = [from, ...to].map((p) => at(...p));
  fireEvent.pointerDown(svg, { ...points[0], button: 0, pointerId: 1 });
  for (const p of points.slice(1)) fireEvent.pointerMove(svg, p);
  fireEvent.pointerUp(svg, points[points.length - 1]);
}

beforeEach(() => {
  controlTimers();
  vi.spyOn(api, "tile");
  vi.spyOn(api, "saveTile").mockResolvedValue(saved());
  vi.spyOn(api, "job").mockResolvedValue({ job: null });
});

afterEach(() => {
  // No draft of one test may reach the next.
  cleanup();
  for (const mode of ["label", "audit"] as LabelMode[])
    saveQueue.takeDraft(mode, STEM);
});

describe("TileEditor: answering", () => {
  it("starts at the first open question, in reading order", async () => {
    await open([suggestion(300, 400), suggestion(100, 50), sure(500, 500)]);
    expect(screen.getByText("Ist das ein Fahrzeug?")).toBeTruthy();
    expect(screen.getByText("1 / 2")).toBeTruthy();
    click("Ja");
    await advance(AUTOSAVE);
    expect(stored().map((b) => b.decision)).toEqual([null, "car", null]);
  });

  it("stores the answers by itself and reports what the server stored", async () => {
    const { onSaved } = await open([suggestion(100, 50), suggestion(300, 400)]);
    click("Ja");
    expect(screen.getByText("1 / 1")).toBeTruthy();
    click("Nein");
    expect(screen.getByText("Speichert…")).toBeTruthy();
    expect(saveTile()).not.toHaveBeenCalled();
    await advance(AUTOSAVE);
    expect(saveTile()).toHaveBeenCalledExactlyOnceWith(
      "label",
      STEM,
      [
        expect.objectContaining({ decision: "car" }),
        expect.objectContaining({ decision: "no" }),
      ],
      false,
    );
    expect(screen.getByText("Gespeichert")).toBeTruthy();
    expect(onSaved).toHaveBeenCalledWith(STEM, saved());
  });

  it("answers with J and N and takes answers back", async () => {
    await open([suggestion(100, 50), suggestion(300, 400)]);
    key("j");
    key("N"); // Caps lock must not matter
    await advance(AUTOSAVE);
    expect(stored().map((b) => b.decision)).toEqual(["car", "no"]);
    key("z", { metaKey: true });
    await advance(AUTOSAVE);
    expect(stored().map((b) => b.decision)).toEqual(["car", null]);
    key("z", { ctrlKey: true, shiftKey: true });
    await advance(AUTOSAVE);
    expect(stored().map((b) => b.decision)).toEqual(["car", "no"]);
    click("Rückgängig");
    click("Rückgängig");
    expect(screen.getByRole("button", { name: "Rückgängig" })).toHaveProperty(
      "disabled",
      true,
    );
    click("Wiederholen");
    key("y", { ctrlKey: true });
    key("y", { ctrlKey: true }); // nothing left to repeat
    await advance(AUTOSAVE);
    expect(stored().map((b) => b.decision)).toEqual(["car", "no"]);
  });

  it("accepts all open suggestions at once, but not rejected ones", async () => {
    await open([
      suggestion(100, 50),
      suggestion(300, 400),
      suggestion(200, 500, { decision: "no" }),
    ]);
    click("Alle 2 = Fahrzeug");
    await advance(AUTOSAVE);
    expect(stored().map((b) => b.decision)).toEqual(["car", "car", "no"]);
  });

  it("leaves questions for later and finds them again", async () => {
    await open([suggestion(100, 50), suggestion(300, 400)]);
    click("Später");
    expect(screen.getByText("2 / 2")).toBeTruthy();
    key("Tab");
    expect(screen.getByText("1 / 2")).toBeTruthy();
    key("j");
    click("Später"); // the only one left: just left open
    expect(screen.queryByText("Ist das ein Fahrzeug?")).toBeNull();
    click(/Nächste Frage/);
    expect(screen.getByText("Ist das ein Fahrzeug?")).toBeTruthy();
  });

  it("shows what Claude answered", async () => {
    await open([suggestion(100, 50, { claude: "kein Fahrzeug" })]);
    expect(screen.getByText("Claude: kein Fahrzeug")).toBeTruthy();
  });

  it("asks about a label of yours and keeps it when you do not answer", async () => {
    await open([suggestion(100, 50, { origin: "label" })], { mode: "audit" });
    expect(screen.getByText("Ist dieses Label richtig?")).toBeTruthy();
    click("Abgelehnte einblenden");
    click("Nein");
    drag([110, 60]);
    expect(screen.getByText("Antwort: Nein, wird entfernt")).toBeTruthy();
    click("Ja");
    drag([110, 60]);
    expect(screen.getByText("Antwort: Ja, bleibt")).toBeTruthy();
    click("Rückgängig");
    click("Rückgängig");
    click(/Kachel fertig/);
    await screen.findByText(/1 unbeantwortetes Label bleibt/);
    expect(stored()[0].decision).toBeNull();
  });

  it("asks in the audit whether a label is missing", async () => {
    await open(
      [suggestion(100, 50)],
      { mode: "audit" },
      { existing: [{ cls: 0, corners: rect(10, 10) }] },
    );
    expect(screen.getByText("Fehlt hier ein Fahrzeug-Label?")).toBeTruthy();
    expect(
      document
        .querySelector('polygon[stroke="var(--box-existing)"]')
        ?.getAttribute("points"),
    ).toBe("10,10 56,10 56,30 10,30");
  });
});

describe("TileEditor: finishing", () => {
  it("counts unanswered suggestions as no and goes to the next tile", async () => {
    const { onNavigate, onSaved } = await open([
      suggestion(100, 50),
      suggestion(300, 400),
      sure(500, 500),
    ]);
    saveTile().mockResolvedValue(saved({ done: true }));
    key("j");
    key("Enter");
    await screen.findByText(
      "Kachel fertig. 1 unbeantworteter Vorschlag als „kein Fahrzeug“ gespeichert.",
    );
    expect(saveTile()).toHaveBeenCalledExactlyOnceWith(
      "label",
      STEM,
      [
        expect.objectContaining({ decision: "car" }),
        expect.objectContaining({ decision: "no" }),
        expect.objectContaining({ decision: null }),
      ],
      true,
    );
    expect(onSaved).toHaveBeenCalledWith(STEM, saved({ done: true }));
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith(1);
    expect(screen.getByText("Kachel 5 von 9 · fertig")).toBeTruthy();
  });

  it("says so at the end of the list", async () => {
    const { onNavigate } = await open([], { hasNext: false });
    click(/Kachel fertig/);
    await screen.findByText("Das war die letzte Kachel der Liste.");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("does not finish on a held key or twice at once", async () => {
    await open([]);
    key("Enter", { repeat: true });
    await advance(0);
    expect(saveTile()).not.toHaveBeenCalled();
    let answer = (_: SaveResult): void => {};
    saveTile().mockReturnValue(new Promise((r) => (answer = r)));
    key("Enter");
    key("Enter");
    await advance(0);
    answer(saved({ done: true }));
    await advance(0);
    expect(saveTile()).toHaveBeenCalledOnce();
  });

  it("goes back to the tile before", async () => {
    const { onNavigate } = await open([]);
    click("Zurück");
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith(-1);
  });

  it("stays on the tile when finishing is refused", async () => {
    const { onNavigate } = await open([suggestion(100, 50)]);
    saveTile().mockRejectedValue(new ApiError("Box 1 ungültig", "odd", 400));
    key("Enter");
    await screen.findByText("Box 1 ungültig");
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.getByText("Ist das ein Fahrzeug?")).toBeTruthy();
  });
});

describe("TileEditor: boxes", () => {
  it("sets a vehicle with one click, turned like its neighbours", async () => {
    const upright = rect(100, 100, 20, 46);
    await open([sure(0, 0, { corners: upright })]);
    key("a");
    drag([150, 123]);
    await advance(AUTOSAVE);
    const added = stored()[1];
    expect(added).toMatchObject({ origin: "manual", decision: "car", cls: 0 });
    const { cx, cy, angle } = fromCorners(added.corners);
    expect([cx, cy]).toEqual([expect.closeTo(150, 1), expect.closeTo(123, 1)]);
    expect(angle).toBeCloseTo(Math.PI / 2, 2);
    // It is selected and can go again: your own box is deleted, not rejected.
    click("Löschen");
    await advance(AUTOSAVE);
    expect(stored()).toHaveLength(1);
  });

  it("sets no vehicle beside the tile", async () => {
    await open([]);
    fireEvent.click(screen.getByRole("radio", { name: "Fahrzeug setzen" }));
    drag([-20, 100]);
    await advance(AUTOSAVE);
    expect(saveTile()).not.toHaveBeenCalled();
  });

  it("draws a box, but not from a mere click", async () => {
    await open([]);
    key("b");
    drag([50, 60], [52, 61]);
    await advance(AUTOSAVE);
    expect(saveTile()).not.toHaveBeenCalled();
    drag([120, 90], [60, 70], [50, 60]);
    await advance(AUTOSAVE);
    expect(fromCorners(stored()[0].corners)).toMatchObject({
      cx: expect.closeTo(85, 1),
      cy: expect.closeTo(75, 1),
      w: expect.closeTo(70, 1),
      h: expect.closeTo(30, 1),
    });
  });

  it("moves a box and keeps its centre on the tile", async () => {
    await open([sure(100, 100)]);
    drag([110, 110], [110.5, 110]); // a click with a shaky hand
    await advance(AUTOSAVE);
    expect(saveTile()).not.toHaveBeenCalled();
    drag([110, 110], [130, 115]);
    await advance(AUTOSAVE);
    expect(stored()[0].corners[0]).toEqual([
      expect.closeTo(120, 1),
      expect.closeTo(105, 1),
    ]);
    drag([130, 115], [-400, 115]);
    await advance(AUTOSAVE);
    expect(fromCorners(stored()[0].corners).cx).toBeCloseTo(0, 1);
    click("Rückgängig"); // one step per drag
    await advance(AUTOSAVE);
    expect(stored()[0].corners[0][0]).toBeCloseTo(120, 1);
  });

  it("resizes at a corner and turns at the handle", async () => {
    await open([sure(100, 100)]);
    drag([110, 110]); // select
    drag([146, 120], [160, 130]);
    await advance(AUTOSAVE);
    expect(fromCorners(stored()[0].corners)).toMatchObject({
      w: expect.closeTo(60, 1),
      h: expect.closeTo(30, 1),
      angle: 0,
    });
    // The handle sits 22 screen pixels above the top edge; pull it to the right.
    const { z } = canvas().view();
    drag([130, 100 - 22 / z], [300, 115]);
    await advance(AUTOSAVE);
    expect(fromCorners(stored()[0].corners).angle).toBeCloseTo(Math.PI / 2, 2);
  });

  it("turns a vehicle by 90 degrees, but not an open question", async () => {
    await open([suggestion(100, 100), sure(300, 300)]);
    key("r");
    await advance(AUTOSAVE);
    expect(saveTile()).not.toHaveBeenCalled();
    drag([310, 310]);
    key("r");
    await advance(AUTOSAVE);
    expect(fromCorners(stored()[1].corners).angle).toBeCloseTo(Math.PI / 2, 2);
    click("90° drehen");
    await advance(AUTOSAVE);
    expect(Math.abs(fromCorners(stored()[1].corners).angle)).toBeCloseTo(
      Math.PI,
      2,
    );
  });

  it("rejects a model box, shows it on request and takes it back", async () => {
    await open([sure(100, 100)]);
    drag([110, 110]);
    key("Delete");
    await advance(AUTOSAVE);
    expect(stored()[0].decision).toBe("no");
    drag([110, 110]); // hidden: nothing to select
    expect(screen.queryByText("Abgelehnt")).toBeNull();
    click("Abgelehnte einblenden");
    drag([110, 110]);
    expect(screen.getByText("Abgelehnt")).toBeTruthy();
    click("Doch ein Fahrzeug");
    await advance(AUTOSAVE);
    expect(stored()[0].decision).toBe("car");
    click("Abgelehnte ausblenden");
  });

  it("selects the smaller of two boxes on top of each other", async () => {
    await open([
      sure(0, 0, { corners: rect(50, 50, 300, 300) }),
      sure(100, 100),
    ]);
    drag([110, 110]);
    key("Backspace");
    await advance(AUTOSAVE);
    expect(stored().map((b) => b.decision)).toEqual([null, "no"]);
  });
});

describe("TileEditor: view", () => {
  it("shows the neighbouring tiles around the tile", async () => {
    await open([], { stems: new Set([STEM, "NW-demo__1_2", "NW-other__1_0"]) });
    const images = [...document.querySelectorAll("image")];
    expect(images.map((i) => i.getAttribute("href"))).toEqual([
      "/api/label/img/NW-demo__1_2",
      `/api/label/img/${STEM}`,
    ]);
    expect(images[0].getAttribute("x")).toBe("640");
  });

  it("moves by dragging free ground, with space or the middle button", async () => {
    await open([sure(100, 100)]);
    const { svg, view } = canvas();
    const start = view();
    drag([400, 400], [410, 420]);
    expect(view().px).toBeCloseTo(start.px + 10 * start.z);
    expect(view().py).toBeCloseTo(start.py + 20 * start.z);
    // With space held, a drag on a box moves the view, not the box.
    fireEvent.keyDown(svg, { code: "Space", key: " " });
    drag([110, 110], [120, 110]);
    fireEvent.keyUp(svg, { code: "Space", key: " " });
    fireEvent.pointerDown(svg, { clientX: 300, clientY: 300, button: 1 });
    fireEvent.pointerMove(svg, { clientX: 310, clientY: 300 });
    fireEvent.pointerUp(svg);
    expect(view().px).toBeCloseTo(start.px + 20 * start.z + 10);
    await advance(AUTOSAVE);
    expect(saveTile()).not.toHaveBeenCalled();
    click(/Ganze Kachel zeigen/);
    expect(view()).toEqual(start);
  });

  it("zooms around the pointer, within limits", async () => {
    await open([]);
    const { svg, view, at } = canvas();
    const before = at(200, 200);
    fireEvent.wheel(svg, { ...before, deltaY: -400 });
    expect(view().z).toBeGreaterThan(1.5);
    expect(at(200, 200).clientX).toBeCloseTo(before.clientX);
    for (let i = 0; i < 10; i++)
      fireEvent.wheel(svg, { deltaY: -900, ctrlKey: true });
    expect(view().z).toBe(12);
    for (let i = 0; i < 10; i++)
      fireEvent.wheel(svg, { deltaY: 900, ctrlKey: true });
    expect(view().z).toBe(0.3);
  });

  it("brings the next question into view when zoomed in", async () => {
    await open([suggestion(20, 20), suggestion(600, 600)]);
    const { svg, view, at } = canvas();
    fireEvent.wheel(svg, { ...at(20, 20), deltaY: -1200 });
    const zoomed = view();
    key("j");
    expect(view().z).toBe(zoomed.z);
    expect(at(623, 610)).toEqual({
      clientX: expect.closeTo(500),
      clientY: expect.closeTo((800 - 64) / 2),
    });
  });

  it("lists the shortcuts with ? and leaves keys in a field alone", async () => {
    await open([suggestion(100, 50)]);
    key("?", { shiftKey: true });
    await screen.findByText("Diese Übersicht");
    const field = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(field, { key: "j" });
    field.remove();
    // A focused button keeps its own Enter and Tab.
    const button = screen.getByRole("button", { name: "Zurück" });
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.keyDown(button, { key: "Tab" });
    key("j", { altKey: true });
    await advance(AUTOSAVE);
    expect(saveTile()).not.toHaveBeenCalled();
  });
});

describe("TileEditor: when saving does not work", () => {
  it("does not repeat a refused save until you change something", async () => {
    await open([suggestion(100, 50), suggestion(300, 400)]);
    // Takes a moment, as a real request does: the editor shows that it saves.
    saveTile().mockImplementationOnce(
      () =>
        new Promise((_, refuse) =>
          setTimeout(
            () =>
              refuse(new ApiError("Box 1 liegt neben der Kachel", "odd", 400)),
            600,
          ),
        ),
    );
    click("Ja");
    await advance(AUTOSAVE + 600);
    expect(
      screen.getByText("Nicht gespeichert: Box 1 liegt neben der Kachel"),
    ).toBeTruthy();
    expect(screen.getByText("Nicht gespeichert")).toBeTruthy();
    await advance(10_000);
    expect(saveTile()).toHaveBeenCalledOnce();
    click("Nein");
    await advance(AUTOSAVE);
    expect(saveTile()).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Gespeichert")).toBeTruthy();
  });

  it("keeps the edits while the studio is gone and stores them after", async () => {
    await open([suggestion(100, 50)]);
    saveTile().mockRejectedValueOnce(new ApiError("", "offline", 0));
    vi.mocked(api.job).mockRejectedValueOnce(new ApiError("", "offline", 0));
    click("Ja");
    await advance(AUTOSAVE);
    expect(
      screen.getByText("Nicht gespeichert – Studio nicht erreichbar"),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Kachel fertig/ }),
    ).toHaveProperty("disabled", true);
    await advance(3000); // still gone
    expect(saveTile()).toHaveBeenCalledOnce();
    await advance(3000 + AUTOSAVE);
    expect(saveTile()).toHaveBeenCalledTimes(2);
    expect(stored()[0].decision).toBe("car");
    expect(screen.getByText("Gespeichert")).toBeTruthy();
  });

  it("waits while suggestions are being rewritten", async () => {
    await open([suggestion(100, 50)]);
    saveTile().mockRejectedValueOnce(new ApiError("", "labels_locked", 409));
    vi.mocked(api.job).mockResolvedValueOnce({
      job: { status: "running", locked: true } as never,
    });
    click("Ja");
    await advance(AUTOSAVE);
    expect(screen.getByText("Pausiert – wird danach gespeichert")).toBeTruthy();
    await advance(3000);
    expect(saveTile()).toHaveBeenCalledOnce();
    await advance(3000 + AUTOSAVE);
    expect(saveTile()).toHaveBeenCalledTimes(2);
  });

  it("does not save while the page knows of the lock", async () => {
    const { rerender, ...p } = await open([suggestion(100, 50)], {
      locked: true,
    });
    expect(screen.getByText(/Neue Vorschläge werden berechnet/)).toBeTruthy();
    click("Ja");
    key("Enter");
    await advance(AUTOSAVE);
    expect(saveTile()).not.toHaveBeenCalled();
    rerender(<TileEditor {...props(p)} locked={false} />);
    await advance(AUTOSAVE);
    expect(saveTile()).toHaveBeenCalledOnce();
  });

  it("asks for a reload after the studio was restarted", async () => {
    await open([suggestion(100, 50)]);
    saveTile().mockRejectedValue(new ApiError("", "bad_token", 403));
    click("Ja");
    await advance(AUTOSAVE);
    expect(
      screen.getByText("Nicht gespeichert – Seite neu laden"),
    ).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: "Neu laden" }),
    ).toBeTruthy();
    await advance(10_000);
    expect(saveTile()).toHaveBeenCalledOnce();
  });

  it("warns before the page closes with unsaved edits", async () => {
    await open([suggestion(100, 50)]);
    const leave = (): boolean =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(leave()).toBe(true);
    click("Ja");
    expect(leave()).toBe(false);
    await advance(AUTOSAVE);
    expect(leave()).toBe(true);
  });

  it("stores the edits of a tile you leave at once", async () => {
    const { unmount } = await open([suggestion(100, 50)]);
    click("Ja");
    unmount();
    await advance(0);
    expect(saveTile()).toHaveBeenCalledOnce();
    expect(stored()[0].decision).toBe("car");
    expect(saveQueue.pending()).toBe(0);
  });

  it("brings unsaved edits back with the tile", async () => {
    const { unmount } = await open([suggestion(100, 50)]);
    saveTile().mockRejectedValueOnce(new ApiError("", "offline", 0));
    click("Ja");
    unmount();
    await advance(0);
    expect(saveQueue.pending()).toBe(1);
    await open([suggestion(100, 50)]);
    expect(saveQueue.pending()).toBe(0);
    expect(screen.queryByText("Ist das ein Fahrzeug?")).toBeNull();
    await advance(AUTOSAVE);
    expect(stored()[0].decision).toBe("car");
  });

  it("says so when the edits of a tile you left are refused", async () => {
    const { unmount } = await open([suggestion(100, 50)]);
    saveTile().mockRejectedValueOnce(new ApiError("Zu spät", "odd", 400));
    click("Ja");
    renderStudio(<p>andere Seite</p>);
    unmount();
    await screen.findByText(`Änderungen an ${STEM} nicht gespeichert: Zu spät`);
  });

  it("reports a tile that cannot be loaded", async () => {
    vi.mocked(api.tile).mockRejectedValue(new ApiError("", "not_found", 404));
    renderStudio(<TileEditor {...props()} />);
    await screen.findByText("Nicht gefunden.");
    expect(
      screen.getByRole("button", { name: /Kachel fertig/ }),
    ).toHaveProperty("disabled", true);
  });
});

describe("TileEditor: an audit tile already in the labels", () => {
  it("can be looked at, not changed", async () => {
    await open(
      [suggestion(100, 50), sure(300, 300), sure(200, 200, { decision: "no" })],
      { mode: "audit" },
      { done: true },
    );
    expect(screen.getByText("Nur ansehen")).toBeTruthy();
    expect(screen.getByText("Offen gelassen")).toBeTruthy();
    for (const k of ["j", "n", "r", "Delete", "Enter"]) key(k);
    drag([310, 310], [350, 350]);
    expect(screen.getByText("Fahrzeug")).toBeTruthy();
    click("Abgelehnte einblenden");
    drag([210, 210]);
    expect(screen.getByText("Abgelehnt")).toBeTruthy();
    key("a");
    drag([500, 500]);
    await advance(AUTOSAVE);
    expect(saveTile()).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /Kachel fertig/ }),
    ).toHaveProperty("disabled", true);
  });

  it("closes when it was merged elsewhere meanwhile", async () => {
    await open([suggestion(100, 50)], { mode: "audit" });
    saveTile().mockRejectedValue(new ApiError("", "audit_merged", 400));
    click("Ja");
    await advance(AUTOSAVE);
    expect(screen.getByText("Nur ansehen")).toBeTruthy();
  });
});
