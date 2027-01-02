// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { notify } from "@renderer/lib/notify";
import { useMapStore } from "@renderer/store/mapStore";
import {
  CENTER,
  at,
  credits,
  drawn,
  lot,
  pass,
  renderOnMap,
} from "@renderer/test/renderMap";
import { HailZoneLayer } from "./HailZoneLayer";

const overlay = {
  areas: [
    {
      postcode: "99999",
      zone: 4 as const,
      polygons: [lot().coordinates as [number, number][][]],
    },
  ],
  attribution: "© Musteramt, https://daten.example/plz",
  dataDate: "2026-01-01",
};
type Overlay = Awaited<ReturnType<Window["api"]["hailZoneOverlay"]>>;

const canvas = (): HTMLCanvasElement | null =>
  document.querySelector("canvas.leaflet-zoom-animated, canvas");

beforeEach(() => vi.useFakeTimers());

describe("postcode areas by hail zone", () => {
  it("draws the areas, credits the source and takes both away again", async () => {
    const progress = vi.spyOn(notify, "progress");
    const { map, update } = renderOnMap(<HailZoneLayer />, {
      api: { hailZoneOverlay: async () => overlay },
    });
    await pass(50);
    expect(canvas()).toBeTruthy();
    expect(drawn.some((call) => call.method === "fill")).toBe(true);
    expect(credits(map)).toContain("© Musteramt");
    expect(screen.getByRole("link", { name: "© Musteramt" })).toHaveProperty(
      "href",
      "https://daten.example/plz",
    );
    // Quick answers show no loading notice.
    await pass(1000);
    expect(progress).not.toHaveBeenCalled();

    update(null);
    expect(credits(map)).not.toContain("© Musteramt");
    drawn.length = 0;
    act(() => void map.panBy([10, 0], { animate: false }));
    await pass(50);
    expect(drawn.some((call) => call.method === "fill")).toBe(false);
  });

  it("names postcode and zone under the pointer", async () => {
    const { map } = renderOnMap(<HailZoneLayer />, {
      api: { hailZoneOverlay: async () => overlay },
    });
    await pass(50);
    const move = (lat: number, lon: number): void => {
      fireEvent.mouseMove(canvas()!, at(map, lat, lon));
    };
    move(CENTER.lat, CENTER.lon);
    expect(document.querySelector(".leaflet-tooltip")?.textContent).toBe(
      "PLZ 99999 · Hagelzone 4",
    );
    await pass(50);
    move(CENTER.lat + 0.002, CENTER.lon);
    expect(document.querySelector(".leaflet-tooltip")).toBeNull();
  });

  it("says that it is loading once that takes a while", async () => {
    const progress = vi.spyOn(notify, "progress");
    const dismiss = vi.spyOn(notify, "dismiss");
    let answer: (value: Overlay) => void = () => {};
    renderOnMap(<HailZoneLayer />, {
      api: { hailZoneOverlay: () => new Promise((done) => (answer = done)) },
    });
    await pass(400);
    expect(progress).not.toHaveBeenCalled();
    await pass(200);
    expect(progress.mock.calls[0][0]).toBe(
      "Postleitzahl-Flächen werden geladen…",
    );
    dismiss.mockClear();
    await act(async () => answer(overlay));
    expect(dismiss).toHaveBeenCalled();
  });

  it("switches the layer off again when it cannot be loaded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const error = vi.spyOn(notify, "error");
    useMapStore.getState().setLayers({ hailZones: true });
    renderOnMap(<HailZoneLayer />, {
      api: {
        hailZoneOverlay: async () => {
          throw new Error("offline");
        },
      },
    });
    await pass(50);
    expect(error.mock.calls[0][0]).toBe(
      "Die Hagelzonen-Ebene konnte nicht geladen werden",
    );
    expect(useMapStore.getState().layers.hailZones).toBe(false);
  });

  it("ignores an answer after the layer was switched off", async () => {
    const error = vi.spyOn(notify, "error");
    const pending: {
      done: (value: Overlay) => void;
      fail: (reason: Error) => void;
    }[] = [];
    const { map, update } = renderOnMap(<HailZoneLayer key="1" />, {
      api: {
        hailZoneOverlay: () =>
          new Promise((done, fail) => pending.push({ done, fail })),
      },
    });
    update(<HailZoneLayer key="2" />);
    update(null);
    await act(async () => {
      pending[0].done(overlay);
      pending[1].fail(new Error("offline"));
    });
    expect(credits(map)).not.toContain("© Musteramt");
    expect(error).not.toHaveBeenCalled();
  });
});
