import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { aggregateAsIf, type AsIfHistory } from "@shared/as-if-history";
import {
  HAIL_EVENT_GONE,
  buildEventExport,
  type GeneratedStorm,
} from "@shared/event-export";
import {
  NO_SHIFT,
  computeHailEventImpact,
  classDamageFromParameters,
  eventSiteScope,
  summarizeEvent,
  type HailEventCell,
  type HailEventDetail,
  type HailEventSource,
} from "@shared/hail-events";
import { asIfSitesOf } from "@shared/event-export";
import { ipcRequest } from "@shared/ipc-schema";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type { RadarHailClass } from "@shared/radar-hail";
import type { AnalyzedDealership, Session } from "@shared/types";

const dir = mkdtempSync(join(tmpdir(), "drm-event-export-"));
const mocks = vi.hoisted(() => ({
  next: "",
  proposed: "",
  detail: vi.fn(),
  asIf: vi.fn(),
}));

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp", isPackaged: false, getAppPath: () => "/tmp" },
  dialog: {
    showSaveDialog: async (options: { defaultPath: string }) => {
      mocks.proposed = options.defaultPath;
      return { canceled: mocks.next === "", filePath: mocks.next };
    },
  },
  BrowserWindow: { getAllWindows: () => [] },
  clipboard: {},
  ClipboardItem: class {},
}));
vi.mock("../hail/hail-history/hail-events.service", () => ({
  hailEventDetail: mocks.detail,
}));
vi.mock("../hail/hail-history/as-if-history.service", () => ({
  asIfHistory: mocks.asIf,
}));

import {
  asIfDocument,
  documentCsv,
  documentWorkbook,
  eventDocument,
  exportAsIfHistory,
  exportHailEvent,
} from "./event-export.service";

const P = DEFAULT_RISK_PARAMETERS;
const DAMAGE = classDamageFromParameters(P);

function site(
  id: string,
  lat: number,
  lon: number,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return {
    id,
    name: `Autohaus ${id}`,
    address: "Industriestraße 1, 01219 Dresden",
    lat,
    lon,
    insured: true,
    detection: {
      vehicleCount: 40,
      confidence: 0.9,
      model: "yolo",
      imagery: { chosen: { capturedAt: "2025-05-04" } },
    },
    risk: {
      overallScore: 70,
      perils: [],
      eal: 1000,
      exposureEur: 1_000_000,
      confidence: 0.6,
      modelVersion: "screening-test",
      computedAt: "2026-11-13T00:00:00Z",
    },
    ...extra,
  } as unknown as AnalyzedDealership;
}

function square(
  t: number,
  lat: number,
  lon: number,
  c: RadarHailClass,
  track = 0,
): HailEventCell {
  const [w, s, e, n] = [lon - 0.02, lat - 0.02, lon + 0.02, lat + 0.02];
  return {
    t,
    track,
    c,
    d: 55,
    p: [lon, lat],
    b: [w, s, e, n],
    r: [[w, s, e, s, e, n, w, n]],
  };
}

// 22:30 UTC in July is 00:30 of the next day in Germany.
const T0 = Date.UTC(2025, 6, 12, 22, 30);
const CELLS = [
  square(T0, 51.0, 13.7, "hail"),
  square(T0 + 5 * 60_000, 51.0, 13.8, "large", 1),
];

function event(
  source: HailEventSource,
  name: string | null = null,
  timed = true,
): HailEventDetail {
  return {
    summary: summarizeEvent(`${source}-1`, source, name, timed, CELLS),
    cells: CELLS,
    evidence: {
      source: "test",
      retrievedAt: "2026-12-22T00:00:00Z",
      method: "test",
      dataVersion: "archive v1",
      confidence: 0.4,
      fallbackUsed: false,
      limitations: [],
    },
  };
}

const SITES = [
  site("a", 51.0, 13.7, {
    contractId: "V-001",
    declaredVehicles: 55,
    salesPartner: "Makler Nord",
    deductibleEur: 10_000,
    productLimitEur: 100_000,
  }),
  site("b", 51.0, 13.8, { deductibleText: "10 % des Schadens" }),
  site("new", 51.0, 13.7, { insured: undefined }),
  site("far", 48.0, 9.0),
];
const session = {
  id: "s1",
  name: "Testbestand",
  createdAt: "",
  updatedAt: "",
  dealerships: SITES,
  parameters: P,
} as Session;

const OPTIONS = { shift: NO_SHIFT, radiusKm: 1, includeNewBusiness: false };
const CONTEXT = {
  timeZone: "Europe/Berlin",
  now: new Date("2026-12-22T10:00:00Z"),
};

/** Cells of a CSV without quoted separators (enough for these fixtures). */
function rowOf(csvText: string, name: string): Record<string, string> {
  const lines = csvText.split("\n");
  const header = lines.find((l) => l.startsWith("Rang;"))!.split(";");
  const cells = lines.find((l) => l.includes(`;${name};`))!.split(";");
  return Object.fromEntries(header.map((h, i) => [h, cells[i]]));
}

beforeEach(() => {
  mocks.next = "";
  mocks.proposed = "";
  mocks.detail.mockReset();
  mocks.asIf.mockReset();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("event export rows", () => {
  it("adds nothing for a site whose lot is only the fallback circle", () => {
    const circle = site("a", 51.0, 13.7, {
      boundary: {
        source: "synthetic",
        polygon: { type: "Polygon", coordinates: [] },
        areaSqm: 70_000,
        confidence: 0.1,
      },
    });
    const result = buildEventExport(event("radar"), [circle], P, OPTIONS);
    expect(result.totals).toMatchObject({ grossLossEur: 0, netLossEur: 0 });
    expect(result.rows.flatMap((row) => row.remarks)).toEqual(
      result.rows.map(() => "noVehicleCount"),
    );
    expect(asIfSitesOf([circle])[0].exposureEur).toBe(0);
    // Confirmed by a user it counts like any other outline.
    circle.boundary!.confirmedAt = "2026-12-23T10:00:00Z";
    expect(asIfSitesOf([circle])[0].exposureEur).toBe(1_000_000);
  });

  it("counts the sites and sums of the event card", () => {
    for (const includeNewBusiness of [false, true]) {
      const result = buildEventExport(event("radar"), SITES, P, {
        ...OPTIONS,
        includeNewBusiness,
      });
      const card = computeHailEventImpact(
        CELLS,
        eventSiteScope(
          SITES.map((d) => ({
            id: d.id,
            lat: d.lat,
            lon: d.lon,
            exposureEur: d.risk?.exposureEur ?? 0,
            insured: d.insured,
          })),
          includeNewBusiness,
        ).counted,
        DAMAGE,
        1,
      );
      expect(result.totals.sites).toBe(card.hits.length);
      expect(result.totals.grossLossEur).toBe(card.totalLossEur);
      expect(result.totals.exposureEur).toBe(card.totalExposureEur);
      expect(result.newBusinessLeftOut).toBe(includeNewBusiness ? 0 : 1);
    }
  });

  it("ranks by loss and takes deductible and limit off per site", () => {
    const { rows, totals } = buildEventExport(
      event("radar"),
      SITES,
      P,
      OPTIONS,
    );
    expect(rows.map((r) => [r.rank, r.site.id])).toEqual([
      [1, "b"],
      [2, "a"],
    ]);
    const gross = Math.round(1_000_000 * DAMAGE.hail);
    expect(rows[1].grossLossEur).toBe(gross);
    expect(rows[1].netLossEur).toBe(
      Math.min(Math.max(gross - 10_000, 0), 100_000),
    );
    // A deductible stated as text is marked, not calculated.
    expect(rows[0].netLossEur).toBe(rows[0].grossLossEur);
    expect(rows[0].remarks).toContain("deductibleText");
    expect(totals.netLossEur).toBe(rows[0].netLossEur! + rows[1].netLossEur!);
  });

  it("leaves the figures of an unanalysed site empty", () => {
    const { rows } = buildEventExport(
      event("radar"),
      [site("a", 51.0, 13.7, { risk: undefined })],
      P,
      OPTIONS,
    );
    expect(rows[0]).toMatchObject({
      exposureEur: null,
      grossLossEur: null,
      netLossEur: null,
      remarks: ["notAnalyzed"],
    });
  });
});

describe("event file", () => {
  it("writes contract data, local time and the net view per row", () => {
    const { document } = eventDocument(
      event("radar"),
      session,
      OPTIONS,
      "de",
      CONTEXT,
    );
    const text = documentCsv(document, "de");
    expect(text.startsWith("\uFEFFArt des Ereignisses;")).toBe(true);
    expect(text).toContain("2025-07-13 00:30 – 2025-07-13 00:35");
    expect(rowOf(text, "Autohaus a")).toMatchObject({
      Rang: "2",
      "Art des Ereignisses": "Real (Radar)",
      "PLZ (Deutschland)": "01219",
      Geschäft: "Bestand",
      Hagelklasse: "Hagel",
      "Abstand zur Zelle (km)": "0",
      "Erreicht um (Ortszeit)": "2025-07-13 00:30",
      Bilddatum: "2025-05-04",
      "Fahrzeuge gemeldet": "55",
    });
    expect(text).toContain("V-001");
    expect(text).toContain("Makler Nord");
    expect(text).toContain("kein PML");
    expect(text).toContain("nicht vom Tag des Ereignisses");
    expect(text).toContain("10 % des Schadens");
    expect(text).toContain("Bei 1 Zeile(n) nennt die Datei");
    expect(text).not.toContain("Autohaus new");
    expect(text).toContain("Erreichtes Neugeschäft, nicht gezählt;1");
  });

  it("marks new business per row when it is counted", () => {
    const { document } = eventDocument(
      event("radar"),
      session,
      { ...OPTIONS, includeNewBusiness: true },
      "de",
      CONTEXT,
    );
    expect(rowOf(documentCsv(document, "de"), "Autohaus new")["Geschäft"]).toBe(
      "Neugeschäft",
    );
  });

  it.each([
    ["simulation", NO_SHIFT, "SIMULATION"],
    ["drawn", NO_SHIFT, "SIMULATION"],
    ["radar", { eastKm: 0, northKm: -0.4 }, "HYPOTHE"],
    ["radklim", { eastKm: 0.4, northKm: 0 }, "HYPOTHE"],
    ["import", { eastKm: 0.4, northKm: 0 }, "HYPOTHE"],
  ] as const)(
    "never lets a %s storm pass as real (shift %o)",
    async (source, shift, mark) => {
      for (const locale of ["de", "en", "fr"] as const) {
        // Even a name that claims otherwise does not change the mark.
        const { document } = eventDocument(
          event(source, "Echtes Unwetter"),
          session,
          { ...OPTIONS, shift },
          locale,
          CONTEXT,
        );
        const plain = (v: unknown): string =>
          String(v).normalize("NFD").replace(/\p{M}/gu, "");
        expect(document.status.warn).toBe(true);
        expect(plain(document.status.value)).toContain(mark);
        expect(document.table.rows.length).toBeGreaterThan(0);
        for (const row of [...document.table.rows, document.table.totals!])
          expect(plain(row[1])).toContain(mark);
        const ws = documentWorkbook(document).worksheets[0];
        expect(plain(ws.getRow(1).getCell(3).value)).toContain(mark);
      }
    },
  );

  it("calls an import unchecked and invents no time for it", () => {
    const { document } = eventDocument(
      event("import", "Fußabdruck", false),
      session,
      OPTIONS,
      "de",
      CONTEXT,
    );
    const text = documentCsv(document, "de");
    expect(text).toContain("nicht von der App geprüft");
    expect(text).toContain("ohne Zeitangabe");
    expect(text).not.toContain("2025-07-13");
    expect(rowOf(text, "Autohaus a")["Erreicht um (Ortszeit)"]).toBe("");
  });

  it("guards the CSV against formulas in portfolio data", () => {
    const { document } = eventDocument(
      event("simulation", "=1+1"),
      {
        ...session,
        name: "@SUM(A1)",
        dealerships: [
          site("a", 51.0, 13.7, {
            name: "=HYPERLINK(1)",
            contractId: "+49",
            deductibleText: "-5 %",
          }),
        ],
      },
      OPTIONS,
      "en",
      CONTEXT,
    );
    const text = documentCsv(document, "en");
    for (const value of ["=1+1", "@SUM(A1)", "=HYPERLINK(1)", "+49", "-5 %"])
      expect(text).toContain(`,'${value}`);
    expect(text).not.toMatch(/(^|,|")[=+@-]/m);
  });
});

describe("saving", () => {
  const storm: GeneratedStorm = {
    source: "simulation",
    name: "Unwetter #1",
    cells: CELLS,
  };

  it("writes Excel and CSV readable by this account only", async () => {
    for (const format of ["excel", "csv"] as const) {
      mocks.next = join(dir, `hits.${format}`);
      // An existing, world-readable file is tightened too.
      writeFileSync(mocks.next, "old", { mode: 0o644 });
      expect(await exportHailEvent(session, storm, OPTIONS, format, "de")).toBe(
        mocks.next,
      );
      if (process.platform !== "win32")
        expect(statSync(mocks.next).mode & 0o777).toBe(0o600);
      expect(mocks.proposed).toMatch(/^SIMULATION Unwetter #1/);
    }
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      readFileSync(join(dir, "hits.excel")) as unknown as ArrayBuffer,
    );
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      "Hagelereignis",
      "Einordnung und Grenzen",
    ]);
    expect(readFileSync(join(dir, "hits.csv"), "utf-8")).toContain(
      "Autohaus a",
    );
  });

  it("reads a stored event by id and stops when it is gone", async () => {
    mocks.detail.mockReturnValueOnce(event("radar")).mockReturnValue(null);
    expect(
      await exportHailEvent(session, { id: "radar-1" }, OPTIONS, "csv", "de"),
    ).toBeNull();
    expect(mocks.detail).toHaveBeenCalledWith("radar-1");
    await expect(
      exportHailEvent(session, { id: "radar-1" }, OPTIONS, "csv", "de"),
    ).rejects.toThrow(HAIL_EVENT_GONE);
  });

  it("accepts no real source for cells from the window", () => {
    const request = {
      sessionId: "s1",
      format: "csv",
      event: storm,
      ...OPTIONS,
    };
    const schema = ipcRequest["report:hailEvent"];
    expect(schema.safeParse(request).success).toBe(true);
    expect(
      schema.safeParse({ ...request, event: { ...storm, source: "radar" } })
        .success,
    ).toBe(false);
    expect(
      schema.safeParse({ ...request, event: { ...storm, id: "radar-1" } })
        .success,
    ).toBe(false);
    expect(
      schema.safeParse({ ...request, event: { id: "../etc" } }).success,
    ).toBe(false);
    expect(schema.safeParse({ ...request, radiusKm: 500 }).success).toBe(false);
  });
});

describe("as-if history file", () => {
  const { days, years, totals } = aggregateAsIf(
    [
      {
        id: "radklim-20130728",
        source: "radklim",
        day: "2013-07-28",
        hits: [{ id: "a", hailClass: "large", exposureEur: 1_000_000 }],
      },
      { id: "radar-1", source: "radar", day: "2026-06-01", hits: [] },
    ],
    DAMAGE,
  );
  const history: AsIfHistory = {
    days,
    years,
    totals: { ...totals, sites: 4, exposureEur: 4_000_000 },
    radiusKm: 1,
    evidence: event("radklim").evidence,
  };

  it("lists the days of the tile with the qualification", () => {
    const text = documentCsv(
      asIfDocument(history, session, "de", CONTEXT),
      "de",
    );
    const loss = Math.round(1_000_000 * DAMAGE.large);
    expect(text).toContain("nur geladene Tage, keine Wiederkehrperiode");
    expect(text).toMatch(
      new RegExp(
        `2013-07-28;.*RADKLIM.*;Großhagel;1;1000000;${loss};Autohaus a`,
      ),
    );
    // A checked day without a hit stays in the list.
    expect(text).toMatch(/2026-06-01;.*;;0;0;0;/);
    expect(
      documentWorkbook(
        asIfDocument(history, session, "en", CONTEXT),
      ).worksheets.map((ws) => ws.name),
    ).toEqual(["As-if history", "Years", "Qualification and limitations"]);
  });

  it("computes from the stored portfolio for the selected sites", async () => {
    mocks.asIf.mockResolvedValue(history);
    mocks.next = join(dir, "asif.csv");
    await exportAsIfHistory(session, 2, ["a", "unknown"], "csv", "fr");
    expect(mocks.asIf).toHaveBeenCalledWith({
      sites: [{ id: "a", lat: 51, lon: 13.7, exposureEur: 1_000_000 }],
      damage: DAMAGE,
      radiusKm: 2,
    });
    expect(readFileSync(mocks.next, "utf-8")).toContain("période de retour");
  });
});
