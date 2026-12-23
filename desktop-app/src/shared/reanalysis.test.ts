import { describe, expect, it, vi } from "vitest";
import { DEFAULT_RISK_PARAMETERS } from "./parameters";
import {
  analysisInputOf,
  keepCorrections,
  reanalysisKeepOf,
  reanalysisRequestOf,
  ReanalysisRequestSchema,
} from "./reanalysis";
import type { RecomputeDeps } from "./recompute-site";
import type {
  AnalyzedDealership,
  BoundaryResult,
  DetectionResult,
  RiskAssessment,
} from "./types";

const polygon: BoundaryResult["polygon"] = {
  type: "Polygon",
  coordinates: [
    [
      [7, 51],
      [7.001, 51],
      [7.001, 51.001],
      [7, 51],
    ],
  ],
};
const manualBoundary: BoundaryResult = {
  source: "manual",
  polygon,
  areaSqm: 2_000,
  confidence: 1,
};
const autoBoundary: BoundaryResult = {
  source: "osm",
  polygon,
  areaSqm: 3_000,
  confidence: 0.6,
};
const storedDetection: DetectionResult = {
  vehicleCount: 12,
  confidence: 0.8,
  model: "m",
  boxes: [{ x: 0, y: 0, w: 1, h: 1, score: 0.9 }],
  manualVehicleCount: 15,
  manualVehiclePoints: [{ lat: 51, lon: 7 }],
};
const stored = {
  id: "a",
  name: "Autohaus A",
  lat: 51,
  lon: 7,
  notes: "Gate locked at night",
  boundary: manualBoundary,
  boundaryBeforeManualEdit: autoBoundary,
  detection: storedDetection,
  hailZone: 3,
  risk: { overallScore: 1, computedAt: "old" },
} as AnalyzedDealership;

const fresh = {
  id: "a",
  name: "Autohaus A",
  lat: 51,
  lon: 7,
  boundary: autoBoundary,
  detection: { vehicleCount: 30, confidence: 0.9, model: "m", boxes: [] },
  risk: { overallScore: 9, computedAt: "fresh" },
} as unknown as AnalyzedDealership;

function deps(): RecomputeDeps & {
  score: ReturnType<typeof vi.fn>;
  recount: ReturnType<typeof vi.fn>;
} {
  return {
    score: vi.fn(
      async () => ({ overallScore: 5, computedAt: "kept" }) as RiskAssessment,
    ),
    recount: vi.fn(async (): Promise<DetectionResult> => ({
      vehicleCount: 20,
      confidence: 0.7,
      model: "m",
    })),
  };
}

describe("re-analysis request", () => {
  it("sends the input fields only, no boxes, outlines or risk", () => {
    const input = analysisInputOf(stored);
    expect(input).toMatchObject({ id: "a", name: "Autohaus A", lat: 51 });
    expect(input).not.toHaveProperty("detection");
    expect(input).not.toHaveProperty("boundary");
    expect(input).not.toHaveProperty("risk");
  });

  it("keeps a manual or confirmed boundary, the manual count and points", () => {
    expect(reanalysisKeepOf(stored)).toEqual({
      boundary: manualBoundary,
      boundaryBeforeManualEdit: autoBoundary,
      manual: {
        manualVehicleCount: 15,
        manualVehiclePoints: [{ lat: 51, lon: 7 }],
      },
      hailZone: 3,
    });
    const confirmed = { ...autoBoundary, confirmedAt: "2026-11-01T10:00:00Z" };
    expect(reanalysisKeepOf({ ...stored, boundary: confirmed }).boundary).toBe(
      confirmed,
    );
    // A detected boundary and no manual count: nothing is kept.
    expect(
      reanalysisKeepOf({
        ...stored,
        boundary: autoBoundary,
        detection: { vehicleCount: 1, confidence: 1, model: "m" },
      }),
    ).toEqual({});
  });

  it("looks a guessed place up again unless a boundary settles it", () => {
    const guessed: AnalyzedDealership = {
      ...stored,
      boundary: autoBoundary,
      positionImprecise: true,
    };
    expect(reanalysisRequestOf(guessed).input.positionImprecise).toBe(true);
    const confirmed = {
      ...guessed,
      boundary: { ...guessed.boundary!, confirmedAt: "2026-12-01T00:00:00Z" },
    };
    expect(
      reanalysisRequestOf(confirmed).input.positionImprecise,
    ).toBeUndefined();
  });

  it("passes the IPC schema", () => {
    expect(
      ReanalysisRequestSchema.safeParse(reanalysisRequestOf(stored)).success,
    ).toBe(true);
  });
});

describe("keepCorrections", () => {
  it("counts and scores on the kept boundary with the run's hazard inputs", async () => {
    const d = deps();
    const { site, recountError } = await keepCorrections(
      { ...fresh, hailZone: 4 },
      reanalysisKeepOf(stored),
      DEFAULT_RISK_PARAMETERS,
      d,
    );
    expect(recountError).toBeUndefined();
    expect(site.boundary).toBe(manualBoundary);
    expect(site.boundaryBeforeManualEdit).toBe(autoBoundary);
    expect(d.recount).toHaveBeenCalledWith(
      expect.objectContaining({ lat: 51, lon: 7 }),
      manualBoundary,
      DEFAULT_RISK_PARAMETERS,
    );
    // The recount keeps the manual count and points.
    expect(site.detection).toMatchObject({
      vehicleCount: 20,
      manualVehicleCount: 15,
      manualVehiclePoints: [{ lat: 51, lon: 7 }],
    });
    expect(site.risk?.computedAt).toBe("kept");
    expect(d.score.mock.calls[0][0]).toMatchObject({
      hailZone: 4,
      boundary: { areaSqm: 2_000 },
      detection: { manualVehicleCount: 15 },
    });
  });

  it("falls back to the stored hail zone when the run finds none", async () => {
    const d = deps();
    await keepCorrections(
      fresh,
      reanalysisKeepOf(stored),
      DEFAULT_RISK_PARAMETERS,
      d,
    );
    expect(d.score.mock.calls[0][0]).toMatchObject({ hailZone: 3 });
  });

  it("scores the run's boundary with the kept manual count", async () => {
    const d = deps();
    const { site } = await keepCorrections(
      fresh,
      { manual: { manualVehicleCount: 15 } },
      DEFAULT_RISK_PARAMETERS,
      d,
    );
    expect(d.recount).not.toHaveBeenCalled();
    expect(site.boundary).toBe(autoBoundary);
    expect(site.detection).toMatchObject({
      vehicleCount: 30,
      manualVehicleCount: 15,
    });
    expect(d.score.mock.calls[0][0].detection.manualVehicleCount).toBe(15);
    expect(site.risk?.computedAt).toBe("kept");
  });

  it("leaves a run without corrections as it is", async () => {
    const d = deps();
    const { site } = await keepCorrections(
      fresh,
      {},
      DEFAULT_RISK_PARAMETERS,
      d,
    );
    expect(site).toEqual(fresh);
    expect(d.score).not.toHaveBeenCalled();
  });

  it("reports a failed recount instead of storing the fresh count", async () => {
    const d = deps();
    d.recount.mockRejectedValueOnce(new Error("no model"));
    const { site, recountError } = await keepCorrections(
      fresh,
      reanalysisKeepOf(stored),
      DEFAULT_RISK_PARAMETERS,
      d,
    );
    expect(recountError).toBe("no model");
    expect(site.boundary).toBe(manualBoundary);
  });

  it("passes a cancel on", async () => {
    const d = deps();
    d.recount.mockRejectedValueOnce(
      new DOMException("The operation was aborted.", "AbortError"),
    );
    await expect(
      keepCorrections(
        fresh,
        reanalysisKeepOf(stored),
        DEFAULT_RISK_PARAMETERS,
        d,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("a hand count at a place that may move (December 2026)", () => {
  const near = {
    ...stored,
    boundary: autoBoundary,
    boundaryBeforeManualEdit: undefined,
    positionImprecise: true,
  } as AnalyzedDealership;

  it("remembers where the count was made", () => {
    expect(reanalysisKeepOf(near).manualAt).toEqual({ lat: 51, lon: 7 });
    // A settled place needs no such note.
    expect(reanalysisKeepOf(stored).manualAt).toBeUndefined();
  });

  it("stays while the run finds the same lot and is left behind otherwise", async () => {
    const at = async (lat: number): Promise<AnalyzedDealership> =>
      (
        await keepCorrections(
          { ...fresh, lat },
          reanalysisKeepOf(near),
          DEFAULT_RISK_PARAMETERS,
          deps(),
        )
      ).site;
    expect((await at(51.0001)).detection?.manualVehicleCount).toBe(15);
    const moved = await at(51.01);
    expect(moved.detection?.manualVehicleCount).toBeUndefined();
    expect(moved.detection?.vehicleCount).toBe(30);
  });
});
