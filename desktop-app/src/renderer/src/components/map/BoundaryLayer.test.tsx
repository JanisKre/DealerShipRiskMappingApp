// @vitest-environment jsdom
import { act, fireEvent } from "@testing-library/react";
import L from "leaflet";
import "@geoman-io/leaflet-geoman-free";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { useAppStore } from "@renderer/store/appStore";
import {
  CENTER,
  editableSites,
  lot,
  makeBoundary,
  makeRisk,
  makeSite,
  renderOnMap,
  settle,
  shapes,
} from "@renderer/test/renderMap";
import { BoundaryLayer } from "./BoundaryLayer";

function Layer({ editable = false }: { editable?: boolean }): ReactNode {
  const dealerships = useAppStore((s) => s.dealerships);
  return <BoundaryLayer dealerships={dealerships} editable={editable} />;
}
const show = (ui: ReactNode = <Layer />): ReturnType<typeof renderOnMap> =>
  renderOnMap(ui, { api: { scoreRisk: async () => makeRisk() } });

const outlines = (map: L.Map): L.Polygon[] => {
  const found: L.Polygon[] = [];
  map.eachLayer((l) => void (l instanceof L.Polygon && found.push(l)));
  return found;
};
/** A corner was dragged: Geoman moves the points, then tells the layer. */
async function edit(polygon: L.Polygon, latlngs: unknown): Promise<void> {
  await act(async () => {
    polygon.setLatLngs(latlngs as L.LatLngExpression[]);
    polygon.fire("pm:edit", { layer: polygon });
  });
  await settle();
}
const stored = (): NonNullable<ReturnType<typeof makeSite>["boundary"]> =>
  useAppStore.getState().dealerships[0].boundary!;

const { lat, lon } = CENTER;
/** A square ring of half the given size, as [lat, lon]. */
const ring = (half: number, dx = 0): [number, number][] => [
  [lat - half, lon + dx - half],
  [lat - half, lon + dx + half],
  [lat + half, lon + dx + half],
  [lat + half, lon + dx - half],
];

describe("boundaries on the map", () => {
  it("draws each outline in the colour of its source, a guess dashed", () => {
    editableSites(
      makeSite("a"),
      makeSite("b", { boundary: makeBoundary({ source: "synthetic" }) }),
      makeSite("c", { boundary: makeBoundary({ source: "manual" }) }),
      makeSite("d", { boundary: undefined }),
    );
    const { map } = show();
    expect(
      shapes(map).map((s) => [
        s.getAttribute("stroke"),
        s.getAttribute("stroke-dasharray"),
      ]),
    ).toEqual([
      ["#2563eb", null],
      ["#f59e0b", "6 4"],
      ["#16a34a", null],
    ]);
  });

  it("names the corner handles while the boundaries are edited", async () => {
    editableSites(makeSite("a"));
    const { map, update } = show();
    const handles = (): (string | null)[] =>
      [...map.getContainer().querySelectorAll(".marker-icon")].map((h) =>
        h.getAttribute("aria-label"),
      );
    expect(handles()).toHaveLength(0);
    update(<Layer editable />);
    await settle();
    expect(handles()).toHaveLength(8);
    expect(new Set(handles())).toEqual(
      new Set([
        "Grenzpunkt – zum Verschieben ziehen",
        "Hier einen Grenzpunkt einfügen – ziehen",
      ]),
    );
    update(<Layer />);
    expect(handles()).toHaveLength(0);
  });

  it("leaves no edit mode behind when the map page is left", () => {
    editableSites(makeSite("a"));
    const { map, update } = show(<Layer editable />);
    expect(map.pm.globalEditModeEnabled()).toBe(true);
    update(null);
    expect(map.pm.globalEditModeEnabled()).toBe(false);
  });
});

describe("dragging a corner", () => {
  it("stores the new outline as drawn by hand, with its area", async () => {
    editableSites(makeSite("a"));
    const { map } = show(<Layer editable />);
    await edit(outlines(map)[0], ring(0.001));
    expect(stored()).toMatchObject({ source: "manual", provider: "manual" });
    // Four times the lot: twice the length on both sides.
    expect(stored().areaSqm).toBeGreaterThan(30_000);
    const [outer] = stored().polygon.coordinates as [number, number][][];
    // Closed, and longitude first as GeoJSON wants it.
    expect(outer).toHaveLength(5);
    expect(outer[0]).toEqual(outer[4]);
    expect(outer[0]).toEqual([lon - 0.001, lat - 0.001]);
    expect(useAppStore.getState().boundaryEditIds).toEqual(["a"]);
  });

  it("takes a corner out with a right click on it", async () => {
    editableSites(makeSite("a"));
    const { map } = show(<Layer editable />);
    await settle();
    const corner = map
      .getContainer()
      .querySelector(".marker-icon:not(.marker-icon-middle)")!;
    await act(async () => void fireEvent.contextMenu(corner));
    await settle();
    const [outer] = stored().polygon.coordinates as [number, number][][];
    expect(outer).toHaveLength(4);
    // Half of the square is left.
    expect(stored().areaSqm).toBeCloseTo(3874, 0);
  });

  it("keeps a courtyard", async () => {
    editableSites(makeSite("a"));
    const { map } = show(<Layer editable />);
    await edit(outlines(map)[0], [ring(0.001), ring(0.0002)]);
    expect(stored().polygon.type).toBe("Polygon");
    expect(stored().polygon.coordinates).toHaveLength(2);
  });

  it("keeps a lot on both sides of a road", async () => {
    const west = lot(lat, lon - 0.002).coordinates;
    const east = lot(lat, lon + 0.002).coordinates;
    editableSites(
      makeSite("a", {
        boundary: makeBoundary({
          polygon: {
            type: "MultiPolygon",
            coordinates: [west, east] as [number, number][][][],
          },
        }),
      }),
    );
    const { map } = show(<Layer editable />);
    await edit(outlines(map)[0], [
      [ring(0.0005, -0.002)],
      [ring(0.0008, 0.002)],
    ]);
    expect(stored().polygon.type).toBe("MultiPolygon");
    expect(stored().polygon.coordinates).toHaveLength(2);
    expect(stored().source).toBe("manual");
  });

  it("ignores an outline with fewer than three corners", async () => {
    editableSites(makeSite("a"));
    const { map } = show(<Layer editable />);
    const before = stored();
    await edit(outlines(map)[0], ring(0.001).slice(0, 2));
    await edit(outlines(map)[0], [ring(0.001), ring(0.0002).slice(0, 2)]);
    expect(stored()).toBe(before);
  });
});
