// @vitest-environment jsdom
import L from "leaflet";
import { beforeEach, describe, expect, it } from "vitest";
import { limitDeepTiles } from "./leaflet-react";

/** Real Leaflet: how many tiles a layer drawn from level 20 asks for. */
let map: L.Map;
let requested: string[];

beforeEach(() => {
  document.body.innerHTML = "";
  const box = document.createElement("div");
  Object.defineProperty(box, "clientWidth", { value: 1024 });
  Object.defineProperty(box, "clientHeight", { value: 768 });
  document.body.append(box);
  map = L.map(box, { zoomAnimation: false, minZoom: 0, maxZoom: 19 });
  map.setView([48.78, 9.18], 18);
  requested = [];
  const layer = L.tileLayer("https://tiles.example/{z}/{x}/{y}", {
    maxZoom: 19,
    minNativeZoom: 20,
    maxNativeZoom: 20,
  });
  layer.on("tileloadstart", (e) =>
    requested.push((e as L.TileEvent).coords.z.toString()),
  );
  limitDeepTiles(layer);
  layer.addTo(map);
});

describe("a layer drawn from a deeper level", () => {
  it("loads that level, scaled down", () => {
    expect(new Set(requested)).toEqual(new Set(["20"]));
    // 1024 × 768 px are 4 × 3 tiles; two levels deeper 16 times that.
    expect(requested.length).toBeGreaterThan(150);
    expect(requested.length).toBeLessThan(260);
  });

  it("asks for nothing more once the map is zoomed out further", () => {
    requested = [];
    map.setZoom(15);
    map.panBy([400, 0], { animate: false });
    expect(requested).toEqual([]);
  });

  it("loads again when zoomed back in", () => {
    map.setZoom(15);
    requested = [];
    map.setView([48.9, 9.3], 19);
    expect(requested.length).toBeGreaterThan(0);
  });
});
