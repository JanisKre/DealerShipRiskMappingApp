import { describe, expect, it, vi } from "vitest";
import type { Pt } from "./geometry";
import {
  clickAt,
  LatestSaver,
  nextSection,
  questionView,
  section,
  sectionView,
  SECTIONS,
  SITE_PX,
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

describe("sections", () => {
  it("cover the whole site once", () => {
    const area = Array.from({ length: SECTIONS }, (_, i) => section(i)).reduce(
      (a, s) => a + s.w * s.h,
      0,
    );
    expect(area).toBe(SITE_PX * SITE_PX);
    expect(section(5)).toEqual({ x: 1280, y: 640, w: 640, h: 640 });
  });

  it("show a little of their neighbours, so a vehicle on the border is whole", () => {
    expect(sectionView(4)).toEqual({ x: 592, y: 592, w: 736, h: 736 });
  });

  it("go on with the next one not looked at, also backwards around", () => {
    expect(nextSection([], 0)).toBe(1);
    expect(nextSection([0, 1, 2], 1)).toBe(3);
    expect(nextSection([1, 2, 3, 4, 5, 6, 7, 8], 8)).toBe(0);
    expect(nextSection([0, 1, 2, 3, 4, 5, 6, 7, 8], 8)).toBeNull();
  });
});

describe("questionView", () => {
  it("centres on the box and leaves room around it", () => {
    expect(questionView(mask)).toEqual({ x: -7, y: -20.5, w: 260, h: 260 });
  });
});

describe("clickAt", () => {
  it("sets a point where nothing is", () => {
    const r = clickAt([], [300.04, 200], "unsure", [mask], "a");
    expect(r).toEqual({
      type: "add",
      points: [{ id: "a", x: 300, y: 200, kind: "unsure" }],
    });
  });

  it("does nothing on a covered vehicle or off the site", () => {
    expect(clickAt([], [110, 110], "vehicle", [mask], "a").type).toBe("masked");
    expect(clickAt([], [-1, 5], "vehicle", [], "a").type).toBe("outside");
    expect(clickAt([], [5, SITE_PX + 1], "vehicle", [], "a").points).toEqual(
      [],
    );
  });

  it("takes the nearest point away, but not that of the car next to it", () => {
    const points = [point("a", 300, 300), point("b", 300, 312)];
    const r = clickAt(points, [300, 307], "vehicle", [], "c");
    expect(r.type).toBe("remove");
    expect(r.points.map((p) => p.id)).toEqual(["a"]);
    expect(clickAt(points, [300, 325], "vehicle", [], "c").type).toBe("add");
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
