import { describe, expect, it, vi } from "vitest";
import { tileKey } from "./hash";
import { demoTileUrl } from "./images";

vi.stubGlobal("location", { origin: "https://example.github.io" });

const BASEMAP_DE = (z: number, x: number, y: number): string =>
  `https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/${z}/${y}/${x}.png`;

describe("demoTileUrl", () => {
  const recorded = "https://www.wms.nrw.de/geobasis/wms_nw_dop?BBOX=1,2,3,4";
  const tiles = {
    [tileKey(recorded)]: "webp",
    [tileKey(BASEMAP_DE(8, 133, 85))]: "webp",
  };

  it("points a recorded tile at its local copy", () => {
    expect(demoTileUrl(recorded, tiles)).toBe(
      `/tiles/${tileKey(recorded)}.webp`,
    );
  });

  it("draws Esri and OpenStreetMap tiles from basemap.de at the same place", () => {
    const local = `/tiles/${tileKey(BASEMAP_DE(8, 133, 85))}.webp`;
    expect(
      demoTileUrl(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/8/85/133",
        tiles,
      ),
    ).toBe(local);
    expect(
      demoTileUrl("https://a.tile.openstreetmap.org/8/133/85.png", tiles),
    ).toBe(local);
    expect(
      demoTileUrl("https://b.tile.opentopomap.org/8/133/85.png", tiles),
    ).toBe(local);
  });

  it("never lets a tile that was not recorded reach the network", () => {
    expect(demoTileUrl("https://www.wms.nrw.de/other", tiles)).toBe(
      "/tiles/missing.png",
    );
    expect(
      demoTileUrl(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/9/1/1",
        tiles,
      ),
    ).toBe("/tiles/missing.png");
  });

  it("matches hosts by domain, not by a suffix or prefix of the URL", () => {
    expect(demoTileUrl("https://notopentopomap.org/8/133/85.png", tiles)).toBe(
      "/tiles/missing.png",
    );
    expect(
      demoTileUrl(
        "https://evilarcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/8/85/133",
        tiles,
      ),
    ).toBe("/tiles/missing.png");
    expect(
      demoTileUrl("https://example.github.io.evil.test/icon.png", tiles),
    ).toBe("/tiles/missing.png");
  });

  it("leaves local and inline images alone", () => {
    expect(demoTileUrl("data:image/png;base64,AAAA", tiles)).toBe(
      "data:image/png;base64,AAAA",
    );
    expect(demoTileUrl("blob:https://example.github.io/1", tiles)).toBe(
      "blob:https://example.github.io/1",
    );
    expect(demoTileUrl("https://example.github.io/demo/icon.png", tiles)).toBe(
      "https://example.github.io/demo/icon.png",
    );
  });
});
