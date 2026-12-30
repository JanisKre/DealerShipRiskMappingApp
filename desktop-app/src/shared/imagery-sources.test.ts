import { describe, expect, it } from "vitest";
import {
  alternateEndpointLimitations,
  bestCaptureIndex,
  buildStateTileUrl,
  CUSTOM_IMAGERY_LABEL,
  customImageryCandidate,
  describeImagerySelection,
  fillTileTemplate,
  FLIGHT_INDEX_SILENT_NOTE,
  flightIndexLimitations,
  GERMAN_STATES,
  IMAGERY_TOLERANCE_DAYS,
  type ImageryCandidate,
  type ImagerySelection,
  parseStateFlightDate,
  rankImagery,
  resolutionYield,
  resolveStateService,
  selectImagery,
  STATE_DOP_SERVICES,
  stateAttribution,
  stateImageryDrawableAt,
  stateTileTemplate,
  tileBboxEpsg3857,
  unstatedResolutionLimitations,
  wmtsGridOfTemplate,
  type WmtsGridService,
  wmtsTileParts,
} from "./imagery-sources";
import { provenanceText } from "./provenance-text";

function candidate(
  id: string,
  capturedAt: string | null,
  resolutionM: number | null,
  kind: ImageryCandidate["kind"] = id.startsWith("dop") ? "state-dop" : "esri",
): ImageryCandidate {
  return {
    id,
    kind,
    label: id,
    capturedAt,
    dateSource: capturedAt ? "esri-metadata" : "none",
    resolutionM,
    zoom: 20,
    attribution: "",
  };
}

describe("selectImagery", () => {
  // Fixtures mirror the live comparison from October 2026.
  it("prefers a sharper orthophoto that is less than 6 months older (Düsseldorf)", () => {
    const esri19 = candidate("esri:z19", "2025-06-18", 0.34);
    const esri20 = candidate("esri:z20", "2023-06-01", 0.1);
    const dop = candidate("dop:NW", "2025-04-07", 0.1);
    const { chosen, reason } = selectImagery([esri20, esri19, dop], esri20);
    expect(chosen.id).toBe("dop:NW");
    expect(reason).toBe("sharper-within-tolerance");
  });

  it("keeps the newer satellite scene when the orthophoto is much older (Munich)", () => {
    const esri19 = candidate("esri:z19", "2025-06-22", 0.5);
    const dop = candidate("dop:BY", "2024-08-24", 0.2);
    const { chosen, reason } = selectImagery([esri19, dop], esri19);
    expect(chosen.id).toBe("esri:z19");
    expect(reason).toBe("newest");
  });

  it("never counts on Esri's old z20 orthophoto when z19 is years newer (Dresden)", () => {
    const esri20 = candidate("esri:z20", "2020-07-01", 0.2);
    const esri19 = candidate("esri:z19", "2025-02-04", 0.46);
    const dop = candidate("dop:SN", "2024-03-19", 0.2);
    expect(selectImagery([esri20, esri19, dop], esri20).chosen.id).toBe(
      "esri:z19",
    );
  });

  it("excludes sources too coarse to resolve cars", () => {
    const coarse = candidate("esri:z11", "2026-01-01", 15);
    const fine = candidate("dop:BB", "2024-04-30", 0.2);
    expect(selectImagery([coarse, fine], coarse).chosen.id).toBe("dop:BB");
  });

  it("reports dated but too-coarse sources as no sharp source", () => {
    const fallback = candidate("esri:z19", "2025-06-22", 0.5);
    const result = selectImagery([fallback], fallback, {
      maxResolutionM: 0.25,
    });
    expect(result).toEqual({ chosen: fallback, reason: "no-sharp-source" });
  });

  it("falls back when nothing is dated", () => {
    const fallback = candidate("esri:z19", null, 0.5);
    const result = selectImagery(
      [fallback, candidate("esri:z20", null, 0.2)],
      fallback,
    );
    expect(result).toEqual({ chosen: fallback, reason: "no-dated-source" });
  });

  it("reports a single dated source as the only option", () => {
    const only = candidate("esri:z19", "2025-03-19", 0.34);
    expect(selectImagery([only], only).reason).toBe("only-option");
  });

  it("breaks resolution ties in favour of the newer source", () => {
    const older = candidate("esri:z20", "2025-02-15", 0.2);
    const newer = candidate("dop:HH", "2025-02-18", 0.2);
    expect(selectImagery([older, newer], older).chosen.id).toBe("dop:HH");
  });

  it("honours a custom tolerance", () => {
    const esri = candidate("esri:z19", "2025-06-18", 0.34);
    const dop = candidate("dop:NW", "2025-04-07", 0.1);
    expect(
      selectImagery([esri, dop], esri, { toleranceDays: 30 }).chosen.id,
    ).toBe("esri:z19");
  });
});

describe("tile templates", () => {
  it("computes Web Mercator tile bounds", () => {
    const [minX, minY, maxX, maxY] = tileBboxEpsg3857(0, 0, 0);
    expect(minX).toBeCloseTo(-20037508.34, 1);
    expect(maxY).toBeCloseTo(20037508.34, 1);
    expect(maxX).toBeCloseTo(20037508.34, 1);
    expect(minY).toBeCloseTo(-20037508.34, 1);
    const [a, , c] = tileBboxEpsg3857(19, 272008, 174991);
    // One z19 tile is ~76 m wide in Web Mercator units.
    expect(c - a).toBeCloseTo(76.437, 2);
  });

  it("fills XYZ templates for Bavaria", () => {
    expect(
      fillTileTemplate(
        stateTileTemplate(STATE_DOP_SERVICES.BY!),
        19,
        279001,
        181951,
      ),
    ).toBe("https://wmtsod1.bayernwolke.de/wmts/by_dop/smerc/19/279001/181951");
  });

  it("renders one WMS tile per request for WMS states", () => {
    const url = new URL(
      fillTileTemplate(
        stateTileTemplate(STATE_DOP_SERVICES.NW!),
        19,
        272008,
        174991,
      ),
    );
    expect(url.searchParams.get("REQUEST")).toBe("GetMap");
    expect(url.searchParams.get("LAYERS")).toBe("nw_dop_rgb");
    expect(url.searchParams.get("CRS")).toBe("EPSG:3857");
    expect(url.searchParams.get("WIDTH")).toBe("256");
    expect(url.searchParams.get("BBOX")).toBe(
      tileBboxEpsg3857(19, 272008, 174991).join(","),
    );
  });

  it("keeps existing query parameters of a WMS base URL", () => {
    const url = new URL(
      fillTileTemplate(stateTileTemplate(STATE_DOP_SERVICES.HE!), 18, 1, 1),
    );
    expect(url.searchParams.get("language")).toBe("ger");
    expect(url.searchParams.get("LAYERS")).toBe("he_dop20_rgb");
  });
});

describe("WMTS on its own grid (Sachsen)", () => {
  const sachsen = STATE_DOP_SERVICES.SN!.wmts!;

  it("is recognised from the template the map and capture share", () => {
    const template = stateTileTemplate(STATE_DOP_SERVICES.SN!);
    expect(wmtsGridOfTemplate(template)).toBe(sachsen);
    expect(new URL(template).searchParams.get("REQUEST")).toBe("GetTile");
    expect(
      wmtsGridOfTemplate(stateTileTemplate(STATE_DOP_SERVICES.NW!)),
    ).toBeNull();
  });

  it("draws an XYZ tile from the four WMTS tiles it overlaps", () => {
    // Dresden-Leubnitz at z18 (matrix 13). Checked live in December 2026:
    // the composed tile matches the WMS GetMap tile, and a one-pixel shift
    // makes the difference larger.
    const parts = wmtsTileParts(sachsen, 18, 141101, 87744);
    expect(parts.map((p) => [p.dx, p.dy])).toEqual([
      [-82, -60],
      [174, -60],
      [-82, 196],
      [174, 196],
    ]);
    const first = new URL(parts[0]!.url);
    expect(first.searchParams.get("TILEMATRIX")).toBe("13");
    expect(first.searchParams.get("TILEMATRIXSET")).toBe("grid_3857");
    // Each part's corner lies on the WMTS grid: origin + whole tiles.
    const resolution = (2 * Math.PI * 6378137) / 256 / 2 ** 18;
    const [minX, , , maxY] = tileBboxEpsg3857(18, 141101, 87744);
    const col = Number(first.searchParams.get("TILECOL"));
    const row = Number(first.searchParams.get("TILEROW"));
    expect(
      minX +
        parts[0]!.dx * resolution -
        (sachsen.originX + col * 256 * resolution),
    ).toBeLessThan(resolution);
    expect(
      sachsen.originY -
        row * 256 * resolution -
        (maxY - parts[0]!.dy * resolution),
    ).toBeLessThan(resolution);
  });

  it("needs one part when the grids line up, none outside the levels", () => {
    const aligned: WmtsGridService = {
      ...sachsen,
      originX: -Math.PI * 6378137,
      originY: Math.PI * 6378137,
      zoomOffset: 0,
      maxLevel: 20,
    };
    expect(wmtsTileParts(aligned, 5, 3, 7).map((p) => [p.dx, p.dy])).toEqual([
      [0, 0],
    ]);
    expect(wmtsTileParts(sachsen, 4, 8, 5)).toEqual([]);
    expect(wmtsTileParts(sachsen, 21, 1, 1)).toEqual([]);
  });
});

describe("STATE_DOP_SERVICES", () => {
  it("only lists HTTPS services with a layer for every WMS entry", () => {
    for (const service of Object.values(STATE_DOP_SERVICES)) {
      expect(service.url.startsWith("https://")).toBe(true);
      expect(GERMAN_STATES).toContain(service.state);
      if (service.kind === "wms") expect(service.layer).toBeTruthy();
      expect(service.resolutionM).toBeLessThanOrEqual(0.2);
    }
    // Hamburg and Sachsen-Anhalt have no verified open endpoint yet.
    // All states but Hamburg (closed Maxar imagery in its open series).
    expect(Object.keys(STATE_DOP_SERVICES)).toHaveLength(15);
    expect(STATE_DOP_SERVICES.HH).toBeUndefined();
  });

  it("inserts the retrieval year into attributions", () => {
    expect(stateAttribution(STATE_DOP_SERVICES.NI!, 2026)).toBe(
      "© LGLN (2026), CC BY 4.0",
    );
  });
});

describe("describeImagerySelection", () => {
  it("summarises source, date, resolution and reason", () => {
    const dop = candidate("dop:NW", "2025-04-07", 0.1);
    expect(
      describeImagerySelection({
        mode: "auto",
        chosen: { ...dop, label: "DOP10 Nordrhein-Westfalen" },
        reason: "sharper-within-tolerance",
        candidates: [dop],
        toleranceDays: 183,
        resolvedAt: "2026-10-04T00:00:00.000Z",
      }),
    ).toBe(
      "Vehicles counted on DOP10 Nordrhein-Westfalen (2025-04-07, 0.1 m, z20; selection: sharper-within-tolerance)",
    );
  });

  it("names the zoom the capture stepped down to", () => {
    const dop = candidate("dop:NW", "2025-04-07", 0.1);
    expect(
      describeImagerySelection({
        mode: "auto",
        chosen: { ...dop, label: "DOP10 Nordrhein-Westfalen", zoom: 19 },
        reason: "newest",
        candidates: [dop],
        requestedZoom: 20,
        toleranceDays: 183,
        resolvedAt: "2026-10-04T00:00:00.000Z",
      }),
    ).toBe(
      "Vehicles counted on DOP10 Nordrhein-Westfalen (2025-04-07, 0.1 m, z19, stepped down from z20; selection: newest)",
    );
  });
});

describe("describeImagerySelection with the own source", () => {
  it("says which own source was asked for and why it was not used", () => {
    const dop = candidate("dop:SN", "2024-04-07", 0.2);
    expect(
      describeImagerySelection({
        mode: "wms",
        chosen: { ...dop, label: "DOP20 Sachsen" },
        reason: "only-option",
        candidates: [dop],
        fallbackFrom: { label: "DOP Hamburg", gap: "blank" },
        toleranceDays: 183,
        resolvedAt: "2026-11-19T00:00:00.000Z",
      }),
    ).toBe(
      "Vehicles counted on DOP20 Sachsen (2024-04-07, 0.2 m, z20; selection: only-option); " +
        'own source "DOP Hamburg" has no image at this location (blank tile, outside its coverage)',
    );
  });
});

describe("stateImageryDrawableAt", () => {
  it("draws state orthophotos from the selection zoom on", () => {
    expect(stateImageryDrawableAt("NW", 14)).toBe(false);
    expect(stateImageryDrawableAt("NW", 15)).toBe(true);
  });

  it("respects a service's own scale limit (Hessen is blank up to z15)", () => {
    expect(stateImageryDrawableAt("HE", 15)).toBe(false);
    expect(stateImageryDrawableAt("HE", 16)).toBe(true);
  });

  it("is false without an open service", () => {
    expect(stateImageryDrawableAt("HH", 19)).toBe(false);
    expect(stateImageryDrawableAt(undefined, 19)).toBe(false);
  });
});

describe("state flight dates and vintages", () => {
  it("reads the flight date of NRW, Bayern and Sachsen", () => {
    expect(
      parseStateFlightDate(
        "GetFeatureInfo results:\n\nLayer 'nw_dop_utm_info'\n  Feature 20117: \n    Kachelname = '32356_5645'\n    Bildflugdatum = '11.05.2025'\n",
      ),
    ).toBe("2025-05-11");
    expect(
      parseStateFlightDate(
        "Layer 'by_dop20_info'\n    nummer = '124028'\n    ua = '24.08.2024'\n",
      ),
    ).toBe("2024-08-24");
    // Several flight days: the latest.
    expect(
      parseStateFlightDate(
        "Sachdatenabfrage - Kartenebene: 'sn_dop_020_info'|\nGebiet: Dresden|\nDatum: 19.03. + 07.04.2024|\n",
      ),
    ).toBe("2024-04-07");
    expect(parseStateFlightDate("no feature")).toBeNull();
  });

  it("serves the flight year the BKG lists for a service published per year", () => {
    expect(resolveStateService("HB", 2023)?.layer).toBe(
      "dop10_2023_HB,dop10_2023_BHV",
    );
    expect(resolveStateService("BE", 2025)?.url).toContain(
      "dop_2025_fruehjahr",
    );
    expect(resolveStateService("BE", 2019)?.layer).toBe("truedop_2024");
    expect(resolveStateService("NW", 2023)).toBe(STATE_DOP_SERVICES.NW);
  });
});

describe("custom imagery source", () => {
  it("carries what the user stated into the candidate", () => {
    expect(
      customImageryCandidate(
        {
          name: "DOP Hamburg",
          attribution: "© FHH, LGV (2026), dl-de/by-2-0",
          resolutionM: 0.2,
        },
        20,
      ),
    ).toMatchObject({
      kind: "custom",
      label: "DOP Hamburg",
      attribution: "© FHH, LGV (2026), dl-de/by-2-0",
      resolutionM: 0.2,
      capturedAt: null,
      dateSource: "none",
      zoom: 20,
    });
  });

  it("falls back to a generic label and unknown resolution", () => {
    expect(customImageryCandidate(undefined, 19)).toMatchObject({
      label: CUSTOM_IMAGERY_LABEL,
      attribution: "",
      resolutionM: null,
    });
  });

  it("notes an unstated resolution on counts made on the custom source only", () => {
    const unstated = customImageryCandidate(undefined, 20);
    expect(unstatedResolutionLimitations(unstated)).toEqual([
      expect.stringContaining("not stated"),
    ]);
    expect(
      unstatedResolutionLimitations(
        customImageryCandidate({ resolutionM: 0.2 }, 20),
      ),
    ).toEqual([]);
    expect(
      unstatedResolutionLimitations(candidate("esri:z20", null, null)),
    ).toEqual([]);
    expect(unstatedResolutionLimitations(undefined)).toEqual([]);
  });
});

describe("falling back from a source without an image", () => {
  const dop = (state: "BW" | "NW", capturedAt: string): ImageryCandidate => ({
    ...candidate(`dop:${state}`, capturedAt, 0.2),
    kind: "state-dop",
    state,
  });
  const selectionOf = (
    chosen: ImageryCandidate,
    candidates: ImageryCandidate[],
    mode: ImagerySelection["mode"] = "auto",
  ): ImagerySelection => ({
    mode,
    chosen,
    reason: "newest",
    candidates,
    toleranceDays: IMAGERY_TOLERANCE_DAYS,
    resolvedAt: "2026-12-29T00:00:00.000Z",
  });

  it("weighs the resolution by the measured share of vehicles found", () => {
    expect(resolutionYield(0.1)).toBe(1);
    expect(resolutionYield(0.25)).toBe(1);
    expect(resolutionYield(0.285)).toBeCloseTo(0.725);
    expect(resolutionYield(0.32)).toBeCloseTo(0.45);
    expect(resolutionYield(0.41)).toBeCloseTo(0.35);
    expect(resolutionYield(0.5)).toBeCloseTo(0.25);
    expect(resolutionYield(null)).toBeCloseTo(0.25);
    expect(resolutionYield(5)).toBe(0.1);
  });

  it("takes the first nearly complete image, else the best yield", () => {
    const at = (
      coverage: number,
      resolutionM: number | null,
    ): { coverage: number; resolutionM: number | null } => ({
      coverage,
      resolutionM,
    });
    expect(bestCaptureIndex([])).toBe(-1);
    expect(bestCaptureIndex([at(0.2, 0.2), at(0.96, 0.5), at(1, 0.2)])).toBe(1);
    // 0.6 of a sharp image shows more than most of a coarse one …
    expect(bestCaptureIndex([at(0.6, 0.2), at(0.9, 0.5)])).toBe(0);
    // … but less than half of the place is no image to count on.
    expect(bestCaptureIndex([at(0.45, 0.2), at(0.9, 0.5)])).toBe(1);
    expect(bestCaptureIndex([at(0.45, 0.2), at(0.4, 0.5)])).toBe(0);
    expect(bestCaptureIndex([at(0.9, 0.2), at(0.9, 0.2)])).toBe(0);
  });

  it("tries the second endpoint directly after its state source", () => {
    const bw = dop("BW", "2023-08-18");
    const z20 = candidate("esri:z20", "2021-06-01", 0.2);
    const z19 = candidate("esri:z19", "2025-06-01", 0.5);
    const ranked = rankImagery(selectionOf(bw, [z20, z19, bw]));
    expect(
      ranked.map((r) => [r.candidate.id, r.candidate.endpoint, r.reason]),
    ).toEqual([
      ["dop:BW", undefined, "newest"],
      ["dop:BW", "alternate", "newest"],
      ["esri:z20", undefined, "only-option"],
      ["esri:z19", undefined, "no-sharp-source"],
    ]);
  });

  it("gives a state its endpoint also when Esri was chosen first", () => {
    const bw = dop("BW", "2020-08-18");
    const z20 = candidate("esri:z20", "2025-06-01", 0.2);
    expect(
      rankImagery(selectionOf(z20, [z20, bw])).map((r) => r.candidate.endpoint),
    ).toEqual([undefined, undefined, "alternate"]);
  });

  it("has no second endpoint to offer elsewhere, and stays with Esri only", () => {
    const nw = dop("NW", "2025-05-01");
    expect(rankImagery(selectionOf(nw, [nw]))).toHaveLength(1);
    const z20 = candidate("esri:z20", "2021-06-01", 0.2);
    const z19 = candidate("esri:z19", "2025-06-01", 0.5);
    const ranked = rankImagery(selectionOf(z20, [z20, z19], "esri"));
    expect(ranked[1]).toMatchObject({
      candidate: { id: "esri:z19" },
      reason: "fixed-provider",
    });
  });

  it("resolves the second endpoint to a plain tile service", () => {
    const service = resolveStateService("BW", undefined, "alternate")!;
    expect(service.kind).toBe("xyz");
    expect(service.layer).toBeUndefined();
    const url = buildStateTileUrl(service, 20, 550945, 362031);
    expect(url).toContain("TILEMATRIX=GoogleMapsCompatible:20");
    expect(url).toContain("TILEROW=362031&TILECOL=550945");
    expect(resolveStateService("NW", undefined, "alternate")).toBeUndefined();
  });

  it("names what was tried first in the provenance line", () => {
    const bw = dop("BW", "2023-08-18");
    const line = describeImagerySelection({
      ...selectionOf({ ...bw, endpoint: "alternate" }, [bw]),
      unavailable: [
        { id: "dop:BW", label: 'DOP20 "BW"', gap: "blank" },
        {
          id: "dop:BW",
          label: "DOP20 BW",
          endpoint: "alternate",
          gap: "partial",
        },
      ],
    });
    expect(line).toMatch(
      /; tried first: "DOP20 'BW'" \(blank tiles\), "DOP20 BW" second endpoint \(image incomplete here\)$/,
    );
  });

  it("ranks undated state images after a dated sharp source, before a coarse one", () => {
    const undated = (state: "BW" | "BY"): ImageryCandidate => ({
      ...candidate(`dop:${state}`, null, 0.2),
      state,
      note: FLIGHT_INDEX_SILENT_NOTE,
    });
    const z20 = candidate("esri:z20", "2021-06-01", 0.2);
    const z19 = candidate("esri:z19", "2025-06-01", 0.5);
    const all = [z20, z19, undated("BW"), undated("BY")];
    const limits = { maxResolutionM: 0.25 };
    expect(selectImagery(all, z20, limits).chosen.id).toBe("esri:z20");
    expect(selectImagery(all.slice(1), z19, limits)).toMatchObject({
      chosen: { id: "dop:BW" },
      reason: "undated-state",
    });
    const ranked = rankImagery(selectionOf(z20, all));
    expect(ranked.map((r) => [r.candidate.id, r.candidate.endpoint])).toEqual([
      ["esri:z20", undefined],
      ["dop:BW", undefined],
      ["dop:BW", "alternate"],
      ["dop:BY", undefined],
      ["esri:z19", undefined],
    ]);
  });

  it("says that the date is unknown because the index did not answer", () => {
    const bw = {
      ...dop("BW", "2023-08-18"),
      note: FLIGHT_INDEX_SILENT_NOTE,
    };
    const undated: ImageryCandidate = {
      ...bw,
      capturedAt: null,
      endpoint: "alternate",
    };
    expect(flightIndexLimitations(undated)).toEqual([
      expect.stringMatching(/^Capture date unknown: .* did not answer/),
    ]);
    // Nothing to say about the date the second endpoint does not have.
    expect(alternateEndpointLimitations(undated)).toEqual([]);
    // The state's own flight-date layer answered.
    expect(flightIndexLimitations(bw)).toEqual([]);
    expect(flightIndexLimitations({ ...undated, note: undefined })).toEqual([]);
    for (const locale of ["de", "fr"] as const) {
      const [line] = flightIndexLimitations(undated);
      expect(provenanceText(line, locale)).not.toBe(line);
    }
  });

  it("limits the date of an image from the second endpoint", () => {
    const bw = dop("BW", "2023-08-18");
    expect(alternateEndpointLimitations(bw)).toEqual([]);
    expect(alternateEndpointLimitations(undefined)).toEqual([]);
    expect(
      alternateEndpointLimitations({ ...bw, endpoint: "alternate" }),
    ).toEqual([expect.stringContaining("can differ")]);
  });
});
