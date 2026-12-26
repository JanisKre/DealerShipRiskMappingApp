import { describe, expect, it, vi } from "vitest";
import type { Pt } from "./geometry";
import {
  clickAt,
  LatestSaver,
  nextSection,
  questionView,
  section,
  sectionView,
  SITE_PX,
  tilesOf,
  type Rect,
  type SitePoint,
} from "./site";

const mask: Pt[] = [
  [100, 100],
  [146, 100],
  [146, 119],
  [100, 119],
];
const point = (id: string, x: number, y: number): SitePoint => ({
  id,
  x,
  y,
  kind: "vehicle",
});

const whole: Rect = { x: 0, y: 0, w: SITE_PX, h: SITE_PX };

describe("sections", () => {
  it.each([
    ["tiles", 9],
    ["wide", 6],
  ] as const)("cover the whole site once (%s)", (layout, count) => {
    const area = Array.from({ length: count }, (_, i) =>
      section(i, layout),
    ).reduce((a, s) => a + s.w * s.h, 0);
    expect(area).toBe(SITE_PX * SITE_PX);
  });

  it("lie row by row", () => {
    expect(section(5, "tiles")).toEqual({ x: 1280, y: 640, w: 640, h: 640 });
    expect(section(3, "wide")).toEqual({ x: 960, y: 640, w: 960, h: 640 });
    expect(tilesOf("s")[5]).toBe("s__1_2");
  });

  it("show a little of their neighbours, so a vehicle on the border is whole", () => {
    expect(sectionView(4, "tiles")).toEqual({ x: 592, y: 592, w: 736, h: 736 });
  });

  it("go on with the next one not looked at, also around the end", () => {
    const need = [0, 4, 8];
    expect(nextSection(need, [], -1)).toBe(0);
    expect(nextSection(need, [0], 0)).toBe(4);
    expect(nextSection(need, [4, 8], 8)).toBe(0);
    expect(nextSection(need, need, 8)).toBeNull();
  });
});

describe("questionView", () => {
  it("centres on the box and leaves room around it", () => {
    expect(questionView(mask)).toEqual({ x: 23, y: 9.5, w: 200, h: 200 });
  });
});

describe("clickAt", () => {
  it("sets a point where nothing is", () => {
    const r = clickAt([], [300.04, 200], "unsure", [mask], [whole], "a");
    expect(r).toEqual({
      type: "add",
      points: [{ id: "a", x: 300, y: 200, kind: "unsure" }],
    });
  });

  it("does nothing on a covered vehicle or off the site", () => {
    expect(clickAt([], [110, 110], "vehicle", [mask], [whole], "a").type).toBe(
      "masked",
    );
    expect(clickAt([], [-1, 5], "vehicle", [], [whole], "a").type).toBe(
      "outside",
    );
    expect(
      clickAt([], [5, SITE_PX + 1], "vehicle", [], [whole], "a").points,
    ).toEqual([]);
  });

  it("counts only inside the sections of the pass", () => {
    const area = [section(4, "tiles")];
    expect(clickAt([], [700, 700], "vehicle", [], area, "a").type).toBe("add");
    expect(clickAt([], [630, 700], "vehicle", [], area, "a").type).toBe(
      "outside",
    );
  });

  it("takes the nearest point away, but not that of the car next to it", () => {
    const points = [point("a", 300, 300), point("b", 300, 312)];
    const r = clickAt(points, [300, 307], "vehicle", [], [whole], "c");
    expect(r.type).toBe("remove");
    expect(r.points.map((p) => p.id)).toEqual(["a"]);
    expect(clickAt(points, [300, 325], "vehicle", [], [whole], "c").type).toBe(
      "add",
    );
  });
});

describe("LatestSaver", () => {
  it("sends one state at a time and skips the ones in between", async () => {
    const sent: number[] = [];
    let open: () => void = () => {};
    const saver = new LatestSaver<number>(
      (v) => {
        sent.push(v);
        return new Promise((r) => (open = r));
      },
      () => {},
      () => {},
    );
    const first = saver.set(1);
    void saver.set(2);
    void saver.set(3);
    expect(sent).toEqual([1]);
    open();
    await vi.waitFor(() => expect(sent).toEqual([1, 3]));
    expect(saver.unsaved).toBe(true);
    open();
    await first;
    expect(saver.unsaved).toBe(false);
  });

  it("keeps the state after a failure and sends it on the next flush", async () => {
    const states: string[] = [];
    const errors: unknown[] = [];
    let fail = true;
    const sent: number[] = [];
    const saver = new LatestSaver<number>(
      (v) => {
        if (fail) return Promise.reject(new Error("offline"));
        sent.push(v);
        return Promise.resolve();
      },
      (s) => states.push(s),
      (e) => errors.push(e),
    );
    await saver.set(7);
    expect(saver.unsaved).toBe(true);
    expect(errors).toHaveLength(1);
    fail = false;
    await saver.flush();
    expect(sent).toEqual([7]);
    expect(states).toEqual(["saving", "failed", "saving", "saved"]);
  });
});
