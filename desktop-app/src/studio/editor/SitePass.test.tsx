// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, type SiteView } from "@studio/api";
import {
  advance,
  canvas,
  CANVAS,
  controlTimers,
  rect,
  renderStudio,
  stubImages,
} from "@studio/test/renderStudio";
import { tilesOf, type SitePoint } from "./site";
import { SitePass } from "./SitePass";

const SITE = "NW-demo";

const save = (): ReturnType<typeof vi.mocked<typeof api.saveSitePass>> =>
  vi.mocked(api.saveSitePass);
/** What the last save stored. */
const stored = (): Parameters<typeof api.saveSitePass>[2] =>
  save().mock.lastCall![2];

async function open(
  more: Partial<SiteView> = {},
  props: Partial<React.ComponentProps<typeof SitePass>> = {},
): Promise<{
  onSaved: ReturnType<typeof vi.fn>;
  onDone: ReturnType<typeof vi.fn>;
}> {
  vi.mocked(api.sitePass).mockResolvedValue({
    site: SITE,
    pass: "blind",
    layout: "tiles",
    need: [0, 4],
    tiles: tilesOf(SITE),
    points: [],
    sections: [],
    done: false,
    readOnly: false,
    ...more,
  });
  const [onSaved, onDone] = [vi.fn(), vi.fn()];
  renderStudio(
    <SitePass
      site={SITE}
      pass={more.pass ?? "blind"}
      onSaved={onSaved}
      onDone={onDone}
      {...props}
    />,
  );
  await advance(0);
  return { onSaved, onDone };
}

const clickAt = async (
  x: number,
  y: number,
  more: MouseEventInit = {},
): Promise<void> => {
  const { svg, at } = canvas();
  fireEvent.pointerDown(svg, { ...at(x, y), button: 0 });
  fireEvent.pointerUp(svg, { ...at(x, y), ...more });
  await advance(0);
};
const press = async (
  key: string,
  more: KeyboardEventInit = {},
): Promise<void> => {
  fireEvent.keyDown(document.body, { key, ...more });
  await advance(0);
};
const point = (more: Partial<SitePoint> = {}): SitePoint => ({
  id: "p1",
  x: 100,
  y: 100,
  kind: "vehicle",
  ...more,
});

let images: string[];
beforeEach(() => {
  controlTimers();
  images = stubImages();
  vi.spyOn(api, "sitePass");
  vi.spyOn(api, "saveSitePass").mockResolvedValue({
    ok: true,
    points: 0,
    done: false,
  });
});

describe("SitePass", () => {
  it("marks vehicles and stores every click", async () => {
    await open();
    await clickAt(200, 300);
    await clickAt(300, 300, { shiftKey: true }); // cannot be told
    await press("k");
    await clickAt(400, 300);
    expect(stored()).toEqual({
      points: [
        { id: expect.any(String), x: 200, y: 300, kind: "vehicle" },
        { id: expect.any(String), x: 300, y: 300, kind: "unsure" },
        { id: expect.any(String), x: 400, y: 300, kind: "unsure" },
      ],
      sections: [],
      done: false,
    });
    expect(save().mock.lastCall!.slice(0, 2)).toEqual([SITE, "blind"]);
    expect(
      screen.getByText("1 Fahrzeug angeklickt · 2 nicht erkennbar"),
    ).toBeTruthy();
    expect(screen.getByText("Gespeichert")).toBeTruthy();
  });

  it("takes a point away with a click on it, and brings it back", async () => {
    await open({ points: [point()] });
    await clickAt(103, 100);
    expect(stored().points).toEqual([]);
    await press("u");
    expect(stored().points).toEqual([point()]);
    await press("z", { metaKey: true }); // nothing left to undo
    expect(save()).toHaveBeenCalledTimes(2);
  });

  it("goes through the sections and closes the site at the end", async () => {
    const { onSaved, onDone } = await open();
    expect(screen.getByLabelText("Standort NW-demo, Abschnitt 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Abschnitt 1 fertig/ }));
    await advance(0);
    expect(stored()).toMatchObject({ sections: [0], done: false });
    expect(onSaved).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Standort NW-demo, Abschnitt 2")).toBeTruthy();
    expect(
      screen.getByRole("radio", { name: "Abschnitt 1, angesehen" }),
    ).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    await press("Enter");
    expect(stored()).toMatchObject({ sections: [0, 4], done: true });
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("goes back to a section", async () => {
    await open({ sections: [0] });
    expect(screen.getByLabelText("Standort NW-demo, Abschnitt 2")).toBeTruthy();
    await press("Backspace");
    expect(screen.getByLabelText("Standort NW-demo, Abschnitt 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Abschnitt 2" }));
    expect(screen.getByLabelText("Standort NW-demo, Abschnitt 2")).toBeTruthy();
  });

  it("does not count outside the sections of the pass", async () => {
    await open();
    await clickAt(700, 100);
    await screen.findByText(/Hier wird nicht gezählt/);
    expect(save()).not.toHaveBeenCalled();
  });

  it("covers labelled vehicles in the search, or only outlines them", async () => {
    await open({ pass: "search", layout: "wide", masks: [rect(100, 100)] });
    const mask = (): string | null =>
      document
        .querySelector('polygon[points^="100,100"]')!
        .getAttribute("fill");
    expect(mask()).toBe("var(--box-mask)");
    await press("m");
    expect(mask()).toBe("none");
    fireEvent.click(screen.getByRole("button", { name: /Nur Umrisse/ }));
    expect(mask()).toBe("var(--box-mask)");
    await clickAt(110, 110);
    await screen.findByText(/Hier ist schon ein Label/);
    expect(save()).not.toHaveBeenCalled();
  });

  it("stays on the site until everything is stored", async () => {
    const { onDone } = await open({ need: [0] });
    save().mockRejectedValueOnce(new ApiError("Platte voll", "odd", 500));
    await press("Enter");
    expect(screen.getByText("Nicht gespeichert, wird wiederholt")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    const leave = new Event("beforeunload", { cancelable: true });
    expect(window.dispatchEvent(leave)).toBe(false);
    await advance(4000); // tried again by itself
    expect(save()).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Gespeichert")).toBeTruthy();
    await press("Enter");
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("only shows a site whose pass is closed", async () => {
    const { onDone } = await open({
      need: [0],
      points: [point()],
      sections: [0],
      done: true,
      readOnly: true,
    });
    expect(screen.getByText(/Nur ansehen/)).toBeTruthy();
    await clickAt(200, 200);
    await press("u");
    await press("Enter");
    expect(save()).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("uses the images of its set and loads the next site ahead", async () => {
    await open({ pass: "repeat" }, { set: "neue-sites", next: "BY-demo" });
    expect(api.sitePass).toHaveBeenCalledWith(SITE, "repeat", "neue-sites");
    expect(images).toHaveLength(9);
    expect(images[0]).toBe("/api/check/img/BY-demo__0_0?set=neue-sites");
    expect(document.querySelector("image")?.getAttribute("href")).toBe(
      "/api/check/img/NW-demo__0_0?set=neue-sites",
    );
  });

  it("lifts the shadows on request", async () => {
    await open();
    expect(document.querySelector("g[filter]")).toBeNull();
    await press("h");
    expect(document.querySelector("g[filter]")).toBeTruthy();
  });

  it("leaves Enter to a focused button", async () => {
    const { onSaved } = await open();
    fireEvent.keyDown(screen.getByRole("button", { name: /Rückgängig/ }), {
      key: "Enter",
    });
    await advance(0);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("reports a site that cannot be opened", async () => {
    vi.mocked(api.sitePass).mockRejectedValue(
      new ApiError("", "check_blind_first", 409),
    );
    renderStudio(
      <SitePass site={SITE} pass="search" onSaved={vi.fn()} onDone={vi.fn()} />,
    );
    await screen.findByText(/gehört zur Blindkontrolle/);
  });
});

describe("SiteCanvas", () => {
  it("shows the section with a margin, centred", async () => {
    await open();
    const { at, view } = canvas();
    expect(view().z).toBeCloseTo(CANVAS.height / (640 + 96), 3);
    expect(at(320, 320)).toEqual({
      clientX: expect.closeTo(CANVAS.width / 2, 1),
      clientY: expect.closeTo(CANVAS.height / 2, 1),
    });
  });

  it("moves with a drag, which is no click", async () => {
    await open();
    const { svg, view } = canvas();
    const start = view();
    fireEvent.pointerDown(svg, { clientX: 300, clientY: 300, button: 0 });
    fireEvent.pointerMove(svg, { clientX: 302, clientY: 300 }); // still a click
    expect(view()).toEqual(start);
    fireEvent.pointerMove(svg, { clientX: 340, clientY: 320 });
    fireEvent.pointerUp(svg, { clientX: 340, clientY: 320 });
    expect(view().px).toBeCloseTo(start.px + 40);
    expect(view().py).toBeCloseTo(start.py + 20);
    // A cancelled press and the right button do nothing either.
    fireEvent.pointerDown(svg, { clientX: 300, clientY: 300, button: 0 });
    fireEvent.pointerCancel(svg);
    fireEvent.pointerDown(svg, { clientX: 300, clientY: 300, button: 2 });
    fireEvent.pointerUp(svg, { clientX: 300, clientY: 300 });
    await advance(0);
    expect(save()).not.toHaveBeenCalled();
  });

  it("zooms around the pointer, within limits", async () => {
    await open();
    const { svg, view, at } = canvas();
    const before = at(200, 200);
    fireEvent.wheel(svg, { ...before, deltaY: -300 });
    expect(at(200, 200).clientX).toBeCloseTo(before.clientX);
    for (let i = 0; i < 10; i++)
      fireEvent.wheel(svg, { deltaY: -900, ctrlKey: true });
    expect(view().z).toBe(12);
    for (let i = 0; i < 10; i++)
      fireEvent.wheel(svg, { deltaY: 900, ctrlKey: true });
    expect(view().z).toBe(0.2);
  });
});
