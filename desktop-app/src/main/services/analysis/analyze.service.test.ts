import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoundaryResult, DetectionResult } from "@shared/types";

const mocks = vi.hoisted(() => ({
  detectBoundary: vi.fn(),
  detectVehiclesInContext: vi.fn(),
  detectVehicles: vi.fn(),
  maskRoofDetections: vi.fn(),
  prefetchRoofFootprints: vi.fn(),
  geocodeCandidates: vi.fn(),
  officialHouseCoordinate: vi.fn(),
  cadastreAddressPoint: vi.fn(),
  aerialImageForContext: vi.fn(),
  osmEvidenceBy: vi.fn(),
  websiteFromEvidence: vi.fn(),
  resolveNatCatSource: vi.fn(),
  order: [] as string[],
}));

vi.mock("../boundary/boundary.service", () => ({
  detectBoundary: (...args: unknown[]) => {
    mocks.order.push("boundary");
    return mocks.detectBoundary(...args);
  },
}));
vi.mock("../imagery/detection.service", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../imagery/detection.service")>();
  return {
    attachImageryProvenance: (d: DetectionResult) => d,
    filterDetectionToBoundary: actual.filterDetectionToBoundary,
    isUnseenZero: actual.isUnseenZero,
    hasNoImagery: actual.hasNoImagery,
    detectVehicles: mocks.detectVehicles,
    detectVehiclesInContext: (...args: unknown[]) => {
      mocks.order.push("detect");
      return mocks.detectVehiclesInContext(...args);
    },
  };
});
vi.mock("../imagery/detection/roof-mask.service", () => ({
  maskRoofDetections: mocks.maskRoofDetections,
  prefetchRoofFootprints: mocks.prefetchRoofFootprints,
  OFFICIAL_BUILDINGS_WAIT_MS: 5000,
}));
vi.mock("../search/house-coordinates.service", () => ({
  officialHouseCoordinate: mocks.officialHouseCoordinate,
}));
vi.mock("../search/cadastre-address.service", () => ({
  cadastreAddressPoint: mocks.cadastreAddressPoint,
}));
vi.mock("../search/geocoding.service", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../search/geocoding.service")>();
  return { ...actual, geocodeCandidates: mocks.geocodeCandidates };
});
vi.mock("../imagery/tiles.service", () => ({
  aerialImageForContext: mocks.aerialImageForContext,
  CONTEXT_CAPTURE_RADIUS_M: 125,
  WIDE_CONTEXT_CAPTURE_RADIUS_M: 190,
}));
vi.mock("../boundary/osm-evidence.service", () => ({
  osmEvidenceBy: mocks.osmEvidenceBy,
}));
vi.mock("../search/osmDetails.service", () => ({
  websiteFromEvidence: mocks.websiteFromEvidence,
}));
vi.mock("./natcat.service", () => ({
  resolveNatCatSource: mocks.resolveNatCatSource,
}));
vi.mock("../hail/hail-zone-overlay/overlay.service", () => ({
  cachedHailZoneAt: async () => null,
}));
vi.mock("./risk.service", () => ({ scoreRisk: async () => ({}) }));

import {
  analyzeDealership,
  extractPostalCode,
  lotReachesImageEdge,
  OSM_WAIT_MS,
  wideCaptureFrame,
} from "./analyze.service";

const LAT = 51.05;
const LON = 13.7;

function square(half: number): BoundaryResult["polygon"] {
  return {
    type: "Polygon",
    coordinates: [
      [
        [LON - half, LAT - half],
        [LON + half, LAT - half],
        [LON + half, LAT + half],
        [LON - half, LAT + half],
        [LON - half, LAT - half],
      ],
    ],
  };
}

const boundary: BoundaryResult = {
  polygon: square(0.0002),
  source: "fused",
  areaSqm: 1000,
  confidence: 0.8,
  quality: { reasons: [] } as unknown as BoundaryResult["quality"],
} as BoundaryResult;

const detection = {
  vehicleCount: 2,
  boxes: [
    { x: 0, y: 0, w: 0.01, h: 0.01, score: 0.9, lon: LON, lat: LAT },
    // Far outside the boundary: evidence, but not counted.
    { x: 0, y: 0, w: 0.01, h: 0.01, score: 0.7, lon: LON + 0.01, lat: LAT },
  ],
} as unknown as DetectionResult;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.order.length = 0;
  mocks.aerialImageForContext.mockResolvedValue({ imagery: undefined });
  mocks.detectVehiclesInContext.mockResolvedValue(detection);
  mocks.maskRoofDetections.mockImplementation(async (d: DetectionResult) => d);
  mocks.detectBoundary.mockResolvedValue(boundary);
  mocks.osmEvidenceBy.mockResolvedValue({ evidence: null, status: "pending" });
  mocks.websiteFromEvidence.mockReturnValue(undefined);
  mocks.officialHouseCoordinate.mockResolvedValue(null);
  mocks.cadastreAddressPoint.mockResolvedValue(null);
  mocks.resolveNatCatSource.mockResolvedValue({});
});

const record = {
  id: "1",
  name: "Autohaus Test",
  lat: LAT,
  lon: LON,
} as Parameters<typeof analyzeDealership>[0];

describe("analyzeDealership", () => {
  it("detects vehicles once, before the boundary, and passes them as evidence", async () => {
    const result = await analyzeDealership({
      id: "1",
      name: "Autohaus Test",
      lat: LAT,
      lon: LON,
    } as Parameters<typeof analyzeDealership>[0]);

    expect(mocks.order).toEqual(["detect", "boundary"]);
    expect(mocks.detectVehiclesInContext).toHaveBeenCalledTimes(1);
    expect(mocks.detectVehicles).not.toHaveBeenCalled();
    const vehicles = mocks.detectBoundary.mock.calls[0][5];
    expect(vehicles).toEqual([
      [LON, LAT],
      [LON + 0.01, LAT],
    ]);
    // The boundary still clips the count afterwards.
    expect(result.detection?.boxes).toHaveLength(1);
  });

  it("records a failed hail source on the screening risk", async () => {
    mocks.resolveNatCatSource.mockResolvedValue({
      failure: { provider: "swissre-catnet", reason: "request timed out" },
    });
    const result = await analyzeDealership(record);
    expect(result.natCat).toBeUndefined();
    expect(result.risk?.evidence?.[0]).toMatchObject({
      source: "swissre-catnet",
      fallbackUsed: true,
    });
    expect(result.risk?.limitations).toContain(
      "Selected hail source swissre-catnet failed (request timed out); the screening model scored hail instead",
    );
  });

  it("passes no vehicle evidence when the detector produced no boxes", async () => {
    mocks.detectVehiclesInContext.mockResolvedValue({ vehicleCount: 0 });
    mocks.detectVehicles.mockResolvedValue({ vehicleCount: 3 });
    await analyzeDealership({
      id: "1",
      name: "Autohaus Test",
      lat: LAT,
      lon: LON,
    } as Parameters<typeof analyzeDealership>[0]);
    expect(mocks.detectBoundary.mock.calls[0][5]).toBeNull();
  });

  it("anchors on the scored geocoding hit and flags ambiguity for review", async () => {
    mocks.geocodeCandidates.mockImplementation(async (query: string) =>
      query.startsWith("Autohaus")
        ? []
        : [
            { label: "a", lat: LAT, lon: LON, postcode: "01159" },
            { label: "b", lat: LAT + 0.01, lon: LON, postcode: "01159" },
          ],
    );
    const result = await analyzeDealership({
      id: "1",
      name: "Autohaus Test",
      address: "Industriestraße 12, 01159 Dresden",
    } as Parameters<typeof analyzeDealership>[0]);

    expect(mocks.geocodeCandidates).toHaveBeenCalledTimes(2);
    expect(result.lat).toBe(LAT);
    expect(result.boundary?.reviewRequired).toBe(true);
    expect(result.boundary?.quality?.reasons.join(" ")).toMatch(
      /geocoding ambiguous/,
    );
    // The flag gives the reviewer the reason and outlasts a new threshold;
    // the next analysis asks for the address again.
    expect(result.boundary?.quality?.reviewFlags).toContain("addressAmbiguous");
    expect(result.positionImprecise).toBe(true);
  });

  const streetOnly = [
    {
      label: "street",
      lat: LAT,
      lon: LON,
      postcode: "01159",
      placeRank: 26,
    },
  ];
  const byAddress = {
    id: "1",
    name: "Autohaus Test",
    address: "Industriestraße 12, 01159 Dresden",
  } as Parameters<typeof analyzeDealership>[0];

  it("marks a site of which only the street was found", async () => {
    mocks.geocodeCandidates.mockResolvedValue(streetOnly);
    const result = await analyzeDealership(byAddress);
    expect(result.positionImprecise).toBe(true);
    expect(mocks.detectBoundary.mock.calls[0][6]).toMatchObject({
      anchorImprecise: true,
    });
  });

  it("goes to the parcel with the address instead of the street's middle", async () => {
    mocks.geocodeCandidates.mockResolvedValue(streetOnly);
    mocks.cadastreAddressPoint.mockResolvedValue({
      lat: LAT + 0.002,
      lon: LON,
      state: "Hessen",
    });
    // Also on the next analysis of a site stored at the middle of its street.
    const result = await analyzeDealership({
      ...byAddress,
      lat: LAT,
      lon: LON,
      positionImprecise: true,
    });
    expect(result.lat).toBe(LAT + 0.002);
    expect(result.positionImprecise).toBeUndefined();
  });

  it("keeps the stored place when the address cannot be asked for", async () => {
    mocks.geocodeCandidates.mockRejectedValue(new Error("offline"));
    const result = await analyzeDealership({
      ...byAddress,
      lat: LAT,
      lon: LON,
      positionImprecise: true,
    });
    expect(result.lat).toBe(LAT);
    expect(result.positionImprecise).toBe(true);
  });

  it("asks for the first number of a list the geocoder does not know", async () => {
    mocks.geocodeCandidates.mockImplementation(async (query: string) =>
      query.startsWith("Industriestraße 12,")
        ? [{ ...streetOnly[0], lat: LAT + 0.003, houseNumber: "12" }]
        : streetOnly,
    );
    const result = await analyzeDealership({
      ...byAddress,
      address: "Industriestraße 12;14, 01159 Dresden",
    });
    expect(result.lat).toBe(LAT + 0.003);
    expect(result.positionImprecise).toBeUndefined();
  });

  it("moves the anchor to the official house coordinate and says so", async () => {
    mocks.geocodeCandidates.mockImplementation(async (query: string) =>
      query.startsWith("Autohaus")
        ? []
        : [{ label: "street", lat: LAT, lon: LON, postcode: "01159" }],
    );
    mocks.officialHouseCoordinate.mockResolvedValue({
      lat: LAT + 0.001,
      lon: LON,
      state: "Sachsen",
    });
    mocks.detectBoundary.mockResolvedValue({
      ...boundary,
      evidence: {
        source: "test",
        retrievedAt: "2026-11-11T00:00:00Z",
        method: "parcel union",
        confidence: 0.8,
        fallbackUsed: false,
        limitations: [],
      },
    });
    const result = await analyzeDealership({
      id: "1",
      name: "Autohaus Test",
      address: "Industriestraße 12, 01159 Dresden",
    } as Parameters<typeof analyzeDealership>[0]);

    expect(result.lat).toBe(LAT + 0.001);
    expect(result.boundary?.evidence?.method).toBe(
      "parcel union; anchor: official house coordinate (ALKIS Sachsen)",
    );
  });

  it("keeps the dealership's own POI over a house coordinate", async () => {
    mocks.geocodeCandidates.mockImplementation(async (query: string) =>
      query.startsWith("Autohaus")
        ? [
            {
              label: "poi",
              lat: LAT,
              lon: LON,
              name: "Autohaus Test",
              category: "shop",
              type: "car",
              postcode: "01159",
            },
          ]
        : [],
    );
    const result = await analyzeDealership({
      id: "1",
      name: "Autohaus Test",
      address: "Industriestraße 12, 01159 Dresden",
    } as Parameters<typeof analyzeDealership>[0]);

    expect(mocks.officialHouseCoordinate).not.toHaveBeenCalled();
    expect(result.lat).toBe(LAT);
  });

  it("never waits for OpenStreetMap", async () => {
    const before = Date.now();
    await analyzeDealership(record);
    const [, , , , , , options] = mocks.detectBoundary.mock.calls[0];
    expect(OSM_WAIT_MS).toBe(0);
    expect(options.osmDeadline).toBeGreaterThanOrEqual(before);
    expect(options.osmDeadline).toBeLessThanOrEqual(Date.now());
  });

  it("gives every OSM consumer the same deadline", async () => {
    mocks.osmEvidenceBy.mockResolvedValue({
      evidence: { areas: [], lines: [], addressNodes: [], namedPlaces: [] },
      status: "answered",
    });
    mocks.websiteFromEvidence.mockReturnValue("https://autohaus-test.de/");
    const result = await analyzeDealership(record);

    const roofDeadline = mocks.maskRoofDetections.mock.calls[0][3];
    expect(mocks.detectBoundary.mock.calls[0][6].osmDeadline).toBe(
      roofDeadline,
    );
    expect(mocks.osmEvidenceBy).toHaveBeenCalledWith(LAT, LON, roofDeadline);
    expect(result.website).toBe("https://autohaus-test.de/");
    expect(result.websiteSource).toBe("osm");
  });

  it("does not look up a website the record already has", async () => {
    await analyzeDealership({ ...record, website: "https://known.de/" });
    expect(mocks.websiteFromEvidence).not.toHaveBeenCalled();
  });
});

describe("cascade v3 analysis steps", () => {
  const cascadeBoundary = (stage: number): BoundaryResult =>
    ({
      ...boundary,
      source: "alkis",
      quality: {
        reasons: [],
        usedEngine: "cascade",
        cascadeStage: stage,
        pointRelation: "inside",
      },
    }) as unknown as BoundaryResult;

  it("starts the footprint requests with the analysis, before detection", async () => {
    await analyzeDealership(record);
    expect(mocks.prefetchRoofFootprints).toHaveBeenCalledWith(
      mocks.maskRoofDetections.mock.calls[0][1],
      mocks.maskRoofDetections.mock.calls[0][2],
    );
    expect(
      mocks.prefetchRoofFootprints.mock.invocationCallOrder[0],
    ).toBeLessThan(mocks.maskRoofDetections.mock.invocationCallOrder[0]);
  });

  it("gives roof mask and boundary the same bounded wait for official footprints", async () => {
    const before = Date.now();
    await analyzeDealership(record);
    const buildingsDeadline = mocks.maskRoofDetections.mock.calls[0][4];
    expect(buildingsDeadline).toBeGreaterThan(before);
    expect(mocks.detectBoundary.mock.calls[0][6].buildingsDeadline).toBe(
      buildingsDeadline,
    );
  });

  it("sends a boundary on winter imagery to review and says why", async () => {
    mocks.detectBoundary.mockResolvedValue(cascadeBoundary(1));
    mocks.aerialImageForContext.mockResolvedValue({
      imagery: { chosen: { capturedAt: "2025-02-01" } },
    });
    const result = await analyzeDealership(record);
    expect(result.boundary?.quality?.reviewFlags).toEqual(["winterImagery"]);
    expect(result.boundary?.reviewRequired).toBe(true);
  });

  it("sends a boundary on imagery four or more years old to review", async () => {
    mocks.detectBoundary.mockResolvedValue(cascadeBoundary(1));
    mocks.aerialImageForContext.mockResolvedValue({
      imagery: { chosen: { capturedAt: "2020-05-01" } },
    });
    const result = await analyzeDealership(record);
    expect(result.boundary?.quality?.reviewFlags).toContain("staleImagery");
    expect(result.boundary?.reviewRequired).toBe(true);
  });

  it("does not flag spring imagery", async () => {
    mocks.detectBoundary.mockResolvedValue(cascadeBoundary(1));
    mocks.aerialImageForContext.mockResolvedValue({
      imagery: {
        chosen: {
          capturedAt: `${new Date().getUTCFullYear() - 1}-04-12`,
        },
      },
    });
    const result = await analyzeDealership(record);
    expect(result.boundary?.quality?.reviewFlags).toBeUndefined();
  });

  it("captures a wider image when the lot reaches the edge of the first", async () => {
    // Context bbox ±0.0001° around the point; the boundary covers all of it,
    // and three vehicles stand right at its eastern edge.
    const bbox: [number, number, number, number] = [
      LON - 0.0001,
      LAT - 0.0001,
      LON + 0.0001,
      LAT + 0.0001,
    ];
    mocks.aerialImageForContext.mockResolvedValue({ bbox, imagery: undefined });
    mocks.detectBoundary.mockResolvedValue(cascadeBoundary(1));
    mocks.detectVehiclesInContext.mockResolvedValue({
      vehicleCount: 3,
      boxes: [0, 1, 2].map((i) => ({
        x: 0,
        y: 0,
        w: 0.01,
        h: 0.01,
        score: 0.9,
        lon: LON + 0.00009,
        lat: LAT + i * 0.00002,
      })),
    });
    const result = await analyzeDealership(record);
    // Kept with the count, for a later recount of the same image.
    expect(result.detection?.capture?.radiusM).toBe(190);
    expect(result.detection?.capture?.lat).toBeCloseTo(LAT, 4);
    const radii = mocks.aerialImageForContext.mock.calls.map((call) => call[3]);
    expect(radii).toEqual([125, 190]);
    // The wider image is centred on the site, which here is centred on the
    // point; the boundary step reads no second set of parcels for it.
    const [, wideLat, wideLon] = [
      0,
      ...mocks.aerialImageForContext.mock.calls[1],
    ];
    expect(wideLat).toBeCloseTo(LAT, 4);
    expect(wideLon).toBeCloseTo(LON, 4);
  });

  it("keeps the first image where only a coarser source covers the wider one", async () => {
    const bbox: [number, number, number, number] = [
      LON - 0.0001,
      LAT - 0.0001,
      LON + 0.0001,
      LAT + 0.0001,
    ];
    const on = (id: string, resolutionM: number): object => ({
      bbox,
      rgba: new Uint8Array(4),
      width: 1,
      height: 1,
      imagery: { chosen: { id, resolutionM, capturedAt: "2025-01-01" } },
    });
    mocks.detectBoundary.mockResolvedValue(cascadeBoundary(1));
    mocks.detectVehiclesInContext.mockResolvedValue({
      vehicleCount: 3,
      boxes: [0, 1, 2].map((i) => ({
        x: 0,
        y: 0,
        w: 0.01,
        h: 0.01,
        score: 0.9,
        lon: LON + 0.00009,
        lat: LAT + i * 0.00002,
      })),
    });
    const radiusAfter = async (wide: object): Promise<unknown> => {
      mocks.detectVehiclesInContext.mockClear();
      mocks.aerialImageForContext
        .mockResolvedValueOnce(on("dop:BW", 0.2))
        .mockResolvedValueOnce(wide);
      return (await analyzeDealership(record)).detection?.capture?.radiusM;
    };
    expect(await radiusAfter(on("esri:z19", 0.34))).toBe(125);
    // The coarser image is not even counted on.
    expect(mocks.detectVehiclesInContext).toHaveBeenCalledTimes(1);
    expect(await radiusAfter({ ...on("dop:BW", 0.2), rgba: undefined })).toBe(
      125,
    );
    expect(await radiusAfter(on("dop:BW", 0.2))).toBe(190);
    expect(await radiusAfter(on("esri:z20", 0.1))).toBe(190);
  });
});

describe("wideCaptureFrame", () => {
  const box = (
    west: number,
    south: number,
    east: number,
    north: number,
  ): BoundaryResult["polygon"] => ({
    type: "Polygon",
    coordinates: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
  });

  it("centres the wider image on the site and the point, at 190 m", () => {
    // The site runs 0.002° east of the point; the point is its west end.
    const frame = wideCaptureFrame(
      { polygon: box(LON, LAT - 0.0005, LON + 0.002, LAT + 0.0005) },
      [LON, LAT],
    );
    expect(frame.radiusM).toBe(190);
    expect(frame.centre[0]).toBeCloseTo(LON + 0.001, 6);
    expect(frame.centre[1]).toBeCloseTo(LAT, 6);
  });

  it("includes the doubtful neighbours offered as an alternative", () => {
    const frame = wideCaptureFrame(
      {
        polygon: box(LON - 0.0005, LAT - 0.0005, LON + 0.0005, LAT + 0.0005),
        candidates: [
          {
            provider: "alkis-site-extended",
            polygon: box(LON - 0.0005, LAT - 0.0005, LON + 0.0005, LAT + 0.003),
          },
          {
            provider: "alkis-site-core",
            polygon: box(LON - 0.004, LAT - 0.0005, LON + 0.0005, LAT + 0.0005),
          },
        ] as BoundaryResult["candidates"],
      },
      [LON, LAT],
    );
    expect(frame.centre[0]).toBeCloseTo(LON, 6);
    expect(frame.centre[1]).toBeCloseTo(LAT + 0.00125, 6);
  });
});

describe("lotReachesImageEdge", () => {
  const image = {
    bbox: [LON - 0.002, LAT - 0.002, LON + 0.002, LAT + 0.002] as [
      number,
      number,
      number,
      number,
    ],
  };
  const stage1 = {
    ...boundary,
    polygon: square(0.0019),
    quality: { reasons: [], cascadeStage: 1 },
  } as unknown as BoundaryResult;
  const edgeCars = (n: number): DetectionResult =>
    ({
      boxes: Array.from({ length: n }, (_, i) => ({
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        score: 1,
        lon: LON + 0.00185,
        lat: LAT + i * 0.0001,
      })),
    }) as unknown as DetectionResult;

  it("needs three lot vehicles at the edge", () => {
    expect(lotReachesImageEdge(stage1, edgeCars(3), image)).toBe(true);
    expect(lotReachesImageEdge(stage1, edgeCars(2), image)).toBe(false);
  });

  it("ignores circles and bare parcels", () => {
    const circle = {
      ...stage1,
      quality: { reasons: [], cascadeStage: 5 },
    } as unknown as BoundaryResult;
    expect(lotReachesImageEdge(circle, edgeCars(5), image)).toBe(false);
  });
});

describe("extractPostalCode", () => {
  it("reads the postcode before the place name", () => {
    expect(extractPostalCode("Gewerbepark 12345 Ost, 80331 München")).toBe(
      "80331",
    );
    expect(extractPostalCode("Straße des 17. Juni 135, 10623 Berlin")).toBe(
      "10623",
    );
    expect(extractPostalCode("D-01067 Dresden")).toBe("01067");
  });

  it("ignores addresses of other countries", () => {
    expect(
      extractPostalCode("12 Rue de Rivoli, 75001 Paris, France"),
    ).toBeNull();
    expect(extractPostalCode("Via Roma 1, 00184 Roma", 41.9, 12.5)).toBeNull();
  });

  it("keeps German sites inside the bounding box", () => {
    expect(extractPostalCode("Hauptstr. 1, 70173 Stuttgart", 48.78, 9.18)).toBe(
      "70173",
    );
  });
});
