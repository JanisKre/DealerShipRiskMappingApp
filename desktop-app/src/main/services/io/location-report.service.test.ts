import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import type { AnalyzedDealership, HailHistory } from "@shared/types";

const dir = mkdtempSync(join(tmpdir(), "drm-location-report-"));
const mocks = vi.hoisted(() => ({ next: "", tiles: true, folder: "" }));

vi.mock("electron", () => ({
  dialog: {
    showSaveDialog: async () =>
      mocks.next
        ? { canceled: false, filePath: mocks.next }
        : { canceled: true, filePath: undefined },
    showOpenDialog: async () =>
      mocks.folder
        ? { canceled: false, filePaths: [mocks.folder] }
        : { canceled: true, filePaths: [] },
  },
}));
vi.mock("jspdf-autotable", async (importOriginal) => {
  const real = await importOriginal<typeof import("jspdf-autotable")>();
  return { autoTable: real.autoTable, default: { notCallable: true } };
});
// No network: a grey mosaic for the image, a fixed history.
vi.mock("../imagery/tiles.service", () => ({
  aerialImageForBbox: async (bbox: [number, number, number, number]) => ({
    rgba: new Uint8Array(2400 * 2400 * 4).fill(128),
    width: 2400,
    height: 2400,
    bbox,
    originLon: bbox[0] - 0.001,
    originLat: bbox[3] + 0.001,
    lonSpan: bbox[2] - bbox[0] + 0.002,
    latSpan: bbox[3] - bbox[1] + 0.002,
    zoom: 19,
    validTileCount: mocks.tiles ? 4 : 0,
    tileCount: 4,
  }),
}));
vi.mock("../hail/hail-history/hail-history.service", () => ({
  getHailHistory: async (): Promise<HailHistory> => history,
}));

import {
  addressWithoutName,
  batchFileNames,
  buildCombinedReportPdf,
  type CombinedReportPart,
  buildLocationReportPdf,
  evidenceLines,
  exportLocationReport,
  exportLocationReports,
  reportBbox,
  safeFileName,
  toPixel,
} from "./location-report.service";

const history: HailHistory = {
  searchRadiusKm: 30,
  stations: [
    {
      stationId: "01048",
      name: "Dresden-Klotzsche",
      distanceKm: 8.4,
      firstYear: 1961,
      lastYear: 2011,
      yearsObserved: 51,
      hailDays: 102,
      hailDaysPerYear: 2,
      recentHailDates: ["2009-07-04"],
      hailDaysByYear: [{ year: 2009, days: 2 }],
    },
  ],
  evidence: {
    source: "DWD",
    retrievedAt: "2026-11-13T00:00:00Z",
    method: "test",
    confidence: 0.5,
    fallbackUsed: false,
    limitations: [],
  },
};

const site: AnalyzedDealership = {
  id: "a",
  name: "Autohaus Test, Dresden",
  address: "Industriestraße 1, 01219 Dresden",
  lat: 51.02,
  lon: 13.78,
  insured: true,
  notes: "PRIVATE NOTE",
  productLimitEur: 2_000_000,
  boundary: {
    source: "alkis",
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [13.779, 51.0195],
          [13.781, 51.0195],
          [13.781, 51.0205],
          [13.779, 51.0205],
          [13.779, 51.0195],
        ],
      ],
    },
    areaSqm: 15_600,
    confidence: 0.9,
    reviewRequired: true,
    evidence: {
      source: "ALKIS",
      retrievedAt: "2026-11-13T00:00:00Z",
      method: "parcel",
      confidence: 0.9,
      fallbackUsed: false,
      limitations: ["Parcel may include neighbouring land"],
    },
  },
  detection: { vehicleCount: 120, confidence: 0.8, model: "yolo" },
  hailZone: 3,
  risk: {
    overallScore: 40,
    perils: [],
    eal: 4_032,
    exposureEur: 3_000_000,
    ealBreakdown: {
      hail: 4_032,
      total: 4_032,
      hailDetail: {
        vehicles: 120,
        exposedVehicles: 120,
        vehicleSource: "detected",
        zone: 3,
        zoneSource: "postcode",
        frequency: 0.07,
        meanSeverityEur: 480,
      },
    },
    evidence: [
      {
        source: "Postcode hail zones",
        retrievedAt: "2026-11-13T00:00:00Z",
        method: "zone table",
        confidence: 0.7,
        fallbackUsed: false,
        limitations: [
          "Parcel may include neighbouring land",
          "Zone is a postcode average",
        ],
      },
    ],
    computedAt: "2026-11-13T00:00:00Z",
  },
} as AnalyzedDealership;

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("location report", () => {
  it("frames the lot with a margin and at least ±60 m", () => {
    const [w, s, e, n] = reportBbox(site);
    expect(w).toBeLessThan(13.779);
    expect(e).toBeGreaterThan(13.781);
    expect(s).toBeLessThan(51.0195);
    expect(n).toBeGreaterThan(51.0205);
    const point = reportBbox({ ...site, boundary: undefined });
    expect((point[3] - point[1]) * 111_320).toBeGreaterThanOrEqual(119);
  });

  it("projects coordinates into the Web Mercator mosaic", () => {
    const capture = {
      originLon: 13,
      originLat: 52,
      lonSpan: 1,
      latSpan: 1,
      width: 1000,
      height: 1000,
    };
    expect(toPixel(capture, 13, 52)).toEqual([0, 0]);
    const [x, y] = toPixel(capture, 13.5, 51.5);
    expect(x).toBe(500);
    // Mercator: the middle latitude sits slightly below the middle row.
    expect(y).toBeGreaterThan(495);
    expect(y).toBeLessThan(505);
    expect(toPixel(capture, 14, 51)[1]).toBeCloseTo(1000, 6);
  });

  it("drops the name from the address line", () => {
    expect(
      addressWithoutName({
        ...site,
        address: "Autohaus Test, Dresden, 01219 Dresden",
      }),
    ).toBe("01219 Dresden");
    expect(addressWithoutName(site)).toBe(site.address);
  });

  it("makes a safe file name", () => {
    expect(safeFileName('Autohaus "A/B": Nord')).toBe("Autohaus A B Nord");
    expect(safeFileName("   ")).toBe("location");
  });

  it("lists every source once with its limitations", () => {
    const lines = evidenceLines(site, "de");
    // A method of an old or foreign file is shown as stored.
    expect(lines).toContain("PLZ-Hagelzonen: zone table");
    expect(lines).toContain("ALKIS-Kataster: parcel");
    expect(
      lines.filter((l) => l === "Parcel may include neighbouring land"),
    ).toHaveLength(1);
  });

  it("never drops a limitation, however many sources a site has", () => {
    const limitations = Array.from({ length: 30 }, (_, i) => `Limit ${i}`);
    const lines = evidenceLines(
      { ...site, risk: { ...site.risk!, limitations } },
      "de",
    );
    for (const limitation of limitations) expect(lines).toContain(limitation);
  });

  it("keeps how the boundary was chosen", () => {
    const reason = "stage 1: parcel at the point, 5668 m² with 25 vehicles";
    const withReason = {
      ...site,
      boundary: {
        ...site.boundary!,
        quality: {
          geometryValid: true,
          pointRelation: "inside",
          sourceAgreement: 1,
          areaPlausibility: 1,
          boundaryFit: 1,
          reasons: [reason],
        },
      },
    } satisfies AnalyzedDealership;
    expect(evidenceLines(withReason, "de")).toContain(
      "Grenzermittlung: Flurstück am Punkt, 5.668 m², Fahrzeuge darauf: 25",
    );
    for (const locale of ["de", "fr"] as const)
      expect(evidenceLines(withReason, locale).join("\n")).not.toMatch(
        /stage 1|Postcode/,
      );
  });

  it("builds one document with a contents page for several sites", () => {
    const part = (name: string): CombinedReportPart => ({
      input: {
        dealership: { ...site, id: name, name },
        locale: "de" as const,
        reviewNotes: [],
      },
      image: null,
      history,
      series: null,
    });
    const pdf = Buffer.from(
      buildCombinedReportPdf(
        [part("Autohaus Alpha"), part("Autohaus Beta")],
        new Date("2026-11-13T00:00:00Z"),
      ),
    ).toString("latin1");
    // Contents page plus one page per site.
    expect(pdf).toContain("/Count 3");
    expect(pdf).toContain("Autohaus Alpha");
    expect(pdf).toContain("Autohaus Beta");
    expect(pdf).toContain("Inhalt");
  });

  it("builds a one-page PDF without the local notes", async () => {
    const jpeg = await sharp({
      create: { width: 40, height: 30, channels: 3, background: "#777" },
    })
      .jpeg()
      .toBuffer();
    const pdf = Buffer.from(
      buildLocationReportPdf(
        {
          dealership: site,
          locale: "de",
          reviewNotes: ["Grundstücksgrenze prüfen"],
        },
        {
          dataUri: `data:image/jpeg;base64,${jpeg.toString("base64")}`,
          width: 40,
          height: 30,
          caption: "Test imagery",
        },
        history,
        new Date("2026-11-13T00:00:00Z"),
      ),
    );
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text).toContain("/Count 1");
    // A long source list runs onto further pages, uncut, not into the footer.
    const long = Buffer.from(
      buildLocationReportPdf(
        {
          dealership: {
            ...site,
            risk: {
              ...site.risk!,
              limitations: Array.from({ length: 40 }, (_, i) =>
                `Limitation ${i} `.repeat(80),
              ),
            },
          },
          locale: "en",
          reviewNotes: [],
        },
        null,
        history,
        new Date("2026-11-13T00:00:00Z"),
      ),
    ).toString("latin1");
    expect(Number(/\/Count (\d+)/.exec(long)?.[1])).toBeGreaterThan(2);
    expect(long).toContain("Limitation 39");
    expect(text).not.toContain("PRIVATE NOTE");
  });

  it("prints the state flights of the image series and withholds Esri's", () => {
    const figures = {
      images: 2,
      counted: 2,
      comparable: 2,
      failed: 0,
      queued: 0,
      excluded: 0,
      typical: 48,
      highest: { key: "b", capturedAt: "2010-04-17", count: 52 },
      lowest: { key: "a", capturedAt: "2019-06-17", count: 44 },
      peakConfirmed: true,
      spanYears: 9.2,
      grade: "insufficient" as const,
    };
    const text = Buffer.from(
      buildLocationReportPdf(
        { dealership: site, locale: "en", reviewNotes: [] },
        null,
        history,
        new Date("2026-11-13T00:00:00Z"),
        {
          rows: [
            {
              capturedAt: "2019-06-17",
              label: "Historische DOP NRW 2019",
              resolutionM: 0.1,
              comparability: "comparable",
              count: 44,
              band: { low: 40, high: 49 },
              byHand: false,
              excluded: false,
            },
            {
              capturedAt: "2010-04-17",
              label: "Historische DOP NRW 2010",
              resolutionM: 0.1,
              comparability: "comparable",
              count: 52,
              band: null,
              byHand: true,
              excluded: false,
            },
          ],
          figures,
          withheld: 7,
          attributions: ["GeoBasis-DE / NRW (2019), dl-de/zero-2-0"],
        },
      ),
    ).toString("latin1");
    expect(text).toContain("Vehicle stock on archived state aerial images");
    expect(text).toContain("Historische DOP NRW 2010");
    expect(text).toContain(String.raw`52 \(by hand\)`);
    expect(text).toContain("7 further images from Esri World Imagery Wayback");
    expect(text).toContain(String.raw`GeoBasis-DE / NRW \(2019\)`);
  });

  it("writes 'no vehicle count' instead of an EAL of 0", () => {
    const uncounted = {
      ...site,
      name: "Autohaus Łódź",
      detection: undefined,
      risk: {
        ...site.risk!,
        eal: 0,
        ealBreakdown: {
          ...site.risk!.ealBreakdown!,
          hailDetail: {
            ...site.risk!.ealBreakdown!.hailDetail!,
            vehicles: 0,
            exposedVehicles: 0,
            vehicleSource: "none" as const,
          },
        },
      },
    } as AnalyzedDealership;
    const text = Buffer.from(
      buildLocationReportPdf(
        { dealership: uncounted, locale: "de", reviewNotes: [] },
        null,
        history,
        new Date("2026-11-13T00:00:00Z"),
      ),
    ).toString("latin1");
    expect(text).toContain("keine Fahrzeugzahl");
    // The name stays readable in the standard font (no UTF-16 bytes).
    expect(text).toContain("Autohaus L");
    expect(text).not.toContain("\u00fe\u00ff");
  });

  it("prints the hail history of the station the dialog opens on", () => {
    // The nearest station stopped in 2004; a farther one observed until 2011.
    const twoStations: HailHistory = {
      ...history,
      stations: [
        {
          ...history.stations[0]!,
          stationId: "03147",
          name: "Mainburg",
          distanceKm: 18.8,
          firstYear: 1978,
          lastYear: 2004,
        },
        {
          ...history.stations[0]!,
          stationId: "03158",
          name: "Mallersdorf",
          distanceKm: 22.2,
          firstYear: 2000,
          lastYear: 2011,
        },
      ],
    };
    const text = Buffer.from(
      buildLocationReportPdf(
        { dealership: site, locale: "de", reviewNotes: [] },
        null,
        twoStations,
        new Date("2026-11-13T00:00:00Z"),
      ),
    ).toString("latin1");
    expect(text).toContain("Mallersdorf");
    expect(text).not.toContain("Mainburg");
  });

  it("writes the file with image and history, and honours cancel", async () => {
    mocks.next = join(dir, "report.pdf");
    const path = await exportLocationReport({
      dealership: site,
      locale: "en",
      reviewNotes: [],
    });
    expect(path).toBe(mocks.next);
    const pdf = readFileSync(mocks.next);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    // The aerial image is embedded as a JPEG.
    expect(pdf.toString("latin1")).toContain("/DCTDecode");

    mocks.tiles = false;
    mocks.next = join(dir, "no-image.pdf");
    expect(
      await exportLocationReport({
        dealership: site,
        locale: "fr",
        reviewNotes: [],
      }),
    ).toBe(mocks.next);
    expect(readFileSync(mocks.next).toString("latin1")).not.toContain(
      "/DCTDecode",
    );

    mocks.next = "";
    expect(
      await exportLocationReport({
        dealership: site,
        locale: "de",
        reviewNotes: [],
      }),
    ).toBeNull();
  });

  it("prints the review status, and notes and history only on request", () => {
    const decided: AnalyzedDealership = {
      ...site,
      notes: "Zaun Richtung Bahn offen",
      review: {
        status: "decline",
        reason: "Freifläche ohne Schutz",
        editor: "JK",
        at: "2026-12-01T10:00:00Z",
      },
      history: [
        {
          at: "2026-12-01T10:00:00Z",
          kind: "reviewStatusChanged",
          value: "decline",
          editor: "JK",
        },
      ],
    };
    const build = (includeNotes: boolean): string =>
      Buffer.from(
        buildLocationReportPdf(
          { dealership: decided, locale: "de", reviewNotes: [], includeNotes },
          null,
          history,
          new Date("2026-12-02T00:00:00Z"),
        ),
      ).toString("latin1");
    const plain = build(false);
    expect(plain).toContain("Ablehnen");
    expect(plain).not.toContain("Zaun Richtung Bahn");
    expect(plain).not.toContain("Freifl");
    const full = build(true);
    expect(full).toContain("Zaun Richtung Bahn offen");
    expect(full).toContain("Freifl");
    expect(full).toContain("Verlauf");
  });

  it("prints an approved AI commentary, labelled, and only on the current result", () => {
    const build = (d: AnalyzedDealership): string =>
      Buffer.from(
        buildLocationReportPdf(
          { dealership: d, locale: "de", reviewNotes: [] },
          null,
          history,
          new Date("2026-12-02T00:00:00Z"),
        ),
      ).toString("latin1");
    const aiCommentary = {
      sentences: ["Sie beruht auf 120 erkannten Fahrzeugen."],
      model: "gpt-test-2026",
      promptId: "evidenceMemo@1",
      createdAt: "2026-12-01T09:00:00.000Z",
      basedOn: site.risk!.computedAt,
      approvedAt: "2026-12-01T10:00:00.000Z",
    };
    expect(build(site)).not.toContain("KI-Kommentar");
    const withCommentary = build({ ...site, aiCommentary });
    expect(withCommentary).toContain("KI-Kommentar \\(KI-generiert\\)");
    expect(withCommentary).toContain("erkannten Fahrzeugen");
    expect(withCommentary).toContain("gpt-test-2026");
    const outdated = build({
      ...site,
      aiCommentary: { ...aiCommentary, basedOn: "2026-01-01T00:00:00Z" },
    });
    expect(outdated).not.toContain("KI-Kommentar");
  });

  it("names batch files once per site", () => {
    expect(batchFileNames(["A/B", "Autohaus", "autohaus", "Autohaus"])).toEqual(
      ["A B.pdf", "Autohaus.pdf", "autohaus (2).pdf", "Autohaus (3).pdf"],
    );
    // A site that is itself called "Name (2)" gets a file of its own.
    expect(
      batchFileNames(["Autohaus Nord", "Autohaus Nord", "Autohaus Nord (2)"]),
    ).toEqual([
      "Autohaus Nord.pdf",
      "Autohaus Nord (2).pdf",
      "Autohaus Nord (2) (2).pdf",
    ]);
  });

  it("writes one report per site into the chosen folder", async () => {
    mocks.tiles = false;
    mocks.folder = mkdtempSync(join(dir, "batch-"));
    const result = await exportLocationReports(
      [
        { dealership: site, locale: "de", reviewNotes: [] },
        { dealership: { ...site, id: "2" }, locale: "de", reviewNotes: [] },
      ],
      () => null,
    );
    expect(result).toEqual({ folder: mocks.folder, count: 2 });
    expect(
      readFileSync(join(mocks.folder, `${safeFileName(site.name)}.pdf`))
        .subarray(0, 5)
        .toString("latin1"),
    ).toBe("%PDF-");
    expect(
      readFileSync(join(mocks.folder, `${safeFileName(site.name)} (2).pdf`))
        .length,
    ).toBeGreaterThan(1_000);
    mocks.folder = "";
    expect(
      await exportLocationReports(
        [{ dealership: site, locale: "de", reviewNotes: [] }],
        () => null,
      ),
    ).toBeNull();
  });
});
