import { describe, expect, it } from "vitest";
import type { AnalyzedDealership, Session } from "@shared/types";
import type {
  HailEventCell,
  HailEventDetail,
  HailEventSummary,
} from "@shared/hail-events";
import type { RadarHailResult } from "@shared/radar-hail";
import type { GatewayData } from "./gateway-data";
import { answerMcpRequest, callMcpTool } from "./mcp-server";
import { A2aAgent } from "./a2a";
import { openReviewPoints } from "./portfolio-tools";
import { callerOf, summarizeToolArgs, type GatewayToolCall } from "./tool-log";

function site(
  id: string,
  name: string,
  vehicles: number,
  eal: number,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return {
    id,
    name,
    address: "Hauptstraße 1, 80331 München",
    notes: "SECRET underwriting note",
    lat: 48.1,
    lon: 11.5,
    detection: { vehicleCount: vehicles, confidence: 0.9, model: "yolo" },
    risk: {
      overallScore: 50,
      perils: [],
      eal,
      exposureEur: 1_000_000,
      evidence: [],
      limitations: [],
      computedAt: "2026-06-01T00:00:00Z",
    },
    ...extra,
  };
}

const current: Session = {
  id: "p1",
  name: "Bayern",
  createdAt: "2026-01-01",
  updatedAt: "2026-11-01",
  dealerships: [
    site("a", "Autohaus Alpha", 120, 6000, {
      boundary: {
        reviewRequired: true,
      } as unknown as AnalyzedDealership["boundary"],
    }),
    site("b", "Autohaus Beta", 100, 9000, { lat: 52.5, lon: 13.4 }),
    // Its own address: the comparison pairs a site at the same address.
    site("n", "Autohaus Neu", 50, 2000, {
      lat: 50.1,
      lon: 8.7,
      address: "Hauptstraße 9, 60311 Frankfurt",
    }),
  ],
};

const snapshot: Session = {
  id: "snap",
  name: "Stand Oktober",
  createdAt: "2026-10-01",
  updatedAt: "2026-10-01",
  dealerships: [
    site("a", "Autohaus Alpha", 100, 4000),
    site("b", "Autohaus Beta", 100, 9000, { lat: 52.5, lon: 13.4 }),
    site("x", "Autohaus Weg", 80, 3000),
  ],
};

/** A square cell outline of about 1 km around the point. */
function cellAt(lat: number, lon: number, t: number): HailEventCell {
  const d = 0.005;
  return {
    t,
    track: 0,
    c: "large",
    d: 60,
    p: [lon, lat],
    b: [lon - d, lat - d, lon + d, lat + d],
    r: [
      [
        lon - d,
        lat - d,
        lon + d,
        lat - d,
        lon + d,
        lat + d,
        lon - d,
        lat + d,
        lon - d,
        lat - d,
      ],
    ],
  };
}

const EVENT_START = Date.UTC(2026, 6, 12, 15);

function summary(
  id: string,
  source: HailEventSummary["source"],
  start: number,
): HailEventSummary {
  return {
    id,
    source,
    name: id,
    start,
    end: start + 3_600_000,
    timed: true,
    maxClass: "large",
    maxDbz: 60,
    tracks: 1,
    cells: 1,
    bbox: [11.4, 48.0, 11.6, 48.2],
  };
}

const events: HailEventSummary[] = [
  summary("radar-1", "radar", EVENT_START),
  summary("import-old", "import", EVENT_START - 86_400_000 * 30),
  // A drawn storm is a scenario, never an event.
  summary("saved-drawn", "drawn", EVENT_START + 86_400_000),
];

function detail(id: string): HailEventDetail | null {
  const s = events.find((e) => e.id === id);
  if (!s) return null;
  return {
    summary: s,
    cells: [cellAt(48.1, 11.5, s.start)],
    evidence: {
      source: "DWD KONRAD3D",
      retrievedAt: "2026-07-13",
      method: "radar",
      confidence: 0.6,
      fallbackUsed: false,
      limitations: ["radar cells, not damage"],
    },
  };
}

function radar(lat: number): RadarHailResult {
  return {
    days:
      lat === 48.1
        ? [
            {
              date: "2026-07-12",
              hailClass: "large",
              firstAt: "2026-07-12T15:00:00Z",
              lastAt: "2026-07-12T15:10:00Z",
              distanceKm: 0,
              maxDbz: 60,
              steps: 3,
            },
            {
              // Before the last analysis: not a change.
              date: "2026-05-01",
              hailClass: "hail",
              firstAt: "2026-05-01T15:00:00Z",
              lastAt: "2026-05-01T15:00:00Z",
              distanceKm: 0.5,
              maxDbz: 50,
              steps: 1,
            },
          ]
        : [],
    archiveFrom: "2026-04-01T00:00:00Z",
    archiveTo: "2026-11-01T00:00:00Z",
    steps: 1000,
    radiusKm: 1,
    synced: false,
    syncing: false,
    evidence: {
      source: "DWD",
      retrievedAt: "2026-11-01",
      method: "radar",
      confidence: 0.6,
      fallbackUsed: false,
      limitations: [],
    },
  };
}

const data: GatewayData = {
  listPortfolios: () => [
    { id: "p1", name: "Bayern", updatedAt: "2026-11-01" },
    { id: "snap", name: "Stand", updatedAt: "2026-10-01", snapshotOf: "p1" },
  ],
  loadPortfolio: (id) =>
    id === "p1" ? current : id === "snap" ? snapshot : null,
  radarHail: (lat) => radar(lat),
  hailEvents: () => events,
  hailEvent: detail,
};

const empty: GatewayData = {
  listPortfolios: () => [],
  loadPortfolio: () => null,
};

function passesNoPrivateData(value: unknown): void {
  const text = JSON.stringify(value);
  expect(text).not.toContain("SECRET");
  expect(text).not.toContain("Hauptstraße");
  expect(text).not.toContain("48.1");
  expect(text).not.toContain("11.5,");
}

describe("compare_portfolios", () => {
  it("compares with the newest saved state by default", async () => {
    const result = await callMcpTool("compare_portfolios", {}, data);
    expect(result.isError).toBeUndefined();
    const body = result.structuredContent as {
      baselineId: string;
      totals: Record<string, number>;
      changes: Array<{ id: string; status: string }>;
      limitations: string[];
    };
    expect(body.baselineId).toBe("snap");
    expect(body.totals).toMatchObject({
      added: 1,
      removed: 1,
      changed: 1,
      unchanged: 1,
      vehicleDelta: 20 + 50 - 80,
      hailEalDeltaEur: 2000 + 2000 - 3000,
    });
    // Largest EAL change first; unchanged locations are not listed.
    expect(body.changes.map((c) => c.id)).toEqual(["x", "a", "n"]);
    expect(body.limitations.join(" ")).toContain("screening");
    passesNoPrivateData(result);
  });

  it("caps the list and takes an explicit baseline", async () => {
    const result = await callMcpTool(
      "compare_portfolios",
      { portfolioId: "p1", baselineId: "snap", limit: 1 },
      data,
    );
    expect(result.structuredContent).toMatchObject({
      notListed: 2,
      changes: [{ id: "x", status: "removed" }],
    });
  });

  it("refuses bad arguments, a missing baseline and no portfolio", async () => {
    expect(
      (await callMcpTool("compare_portfolios", { limit: 0 }, data)).isError,
    ).toBe(true);
    expect(
      (await callMcpTool("compare_portfolios", { other: 1 }, data)).isError,
    ).toBe(true);
    expect(
      (await callMcpTool("compare_portfolios", { baselineId: "zzz" }, data))
        .isError,
    ).toBe(true);
    expect(
      (await callMcpTool("compare_portfolios", { baselineId: "p1" }, data))
        .isError,
    ).toBe(true);
    expect((await callMcpTool("compare_portfolios", {}, empty)).isError).toBe(
      true,
    );
  });
});

describe("change_report", () => {
  it("reports radar hail after the analysis and open review points", async () => {
    const result = await callMcpTool("change_report", {}, data);
    expect(result.isError).toBeUndefined();
    const body = result.structuredContent as {
      checked: number;
      counts: Record<string, number>;
      rows: Array<{
        id: string;
        kinds: string[];
        hailDays: Array<{ date: string }>;
        newerImagery: unknown;
      }>;
      limitations: string[];
    };
    expect(body.checked).toBe(3);
    expect(body.counts).toMatchObject({
      locations: 1,
      radarHail: 1,
      openReview: 1,
      newerImagery: 0,
    });
    expect(body.rows[0]).toMatchObject({
      id: "a",
      kinds: ["radarHail", "openReview"],
      hailDays: [{ date: "2026-07-12" }],
      newerImagery: null,
    });
    expect(body.limitations.join(" ")).toContain("imagery");
    passesNoPrivateData(result);
  });

  it("works without a radar archive and refuses bad arguments", async () => {
    const noRadar: GatewayData = { ...data, radarHail: undefined };
    const result = await callMcpTool("change_report", {}, noRadar);
    expect(result.structuredContent).toMatchObject({
      counts: { radarHail: 0, openReview: 1 },
      radarArchive: null,
    });
    expect(
      (await callMcpTool("change_report", { limit: 1000 }, data)).isError,
    ).toBe(true);
    expect((await callMcpTool("change_report", {}, empty)).isError).toBe(true);
  });

  it("counts an outdated image and forgets points marked as reviewed", () => {
    const old = site("o", "Alt", 10, 100, {
      detection: {
        vehicleCount: 10,
        confidence: 0.9,
        model: "yolo",
        imagery: { chosen: { capturedAt: "2020-05-01" } },
      } as unknown as AnalyzedDealership["detection"],
    });
    expect(openReviewPoints(old, new Date("2026-11-01"))).toBe(1);
    const reviewed = {
      ...old,
      history: [{ kind: "reviewed", at: "2026-10-01T00:00:00Z" }],
    } as unknown as AnalyzedDealership;
    expect(openReviewPoints(reviewed, new Date("2026-11-01"))).toBe(0);
  });
});

describe("event_exposure", () => {
  it("lists the locations the newest real event reached, without amounts", async () => {
    const result = await callMcpTool("event_exposure", {}, data);
    expect(result.isError).toBeUndefined();
    const body = result.structuredContent as {
      event: { id: string };
      reached: number;
      checked: number;
      sites: Array<Record<string, unknown>>;
      otherEvents: Array<{ id: string }>;
    };
    expect(body.event.id).toBe("radar-1");
    expect(body.checked).toBe(3);
    expect(body.reached).toBe(1);
    expect(body.sites[0]).toMatchObject({
      id: "a",
      name: "Autohaus Alpha",
      date: "2026-07-12",
      hailClass: "large",
      distanceKm: 0,
    });
    expect(Object.keys(body.sites[0])).not.toContain("lossEur");
    expect(body.otherEvents.map((e) => e.id)).toEqual(["import-old"]);
    passesNoPrivateData(result);
  });

  it("takes an event id and radius, refuses scenarios and bad input", async () => {
    const named = await callMcpTool(
      "event_exposure",
      { eventId: "import-old", radiusKm: 2 },
      data,
    );
    expect(named.structuredContent).toMatchObject({
      event: { id: "import-old" },
      radiusKm: 2,
    });
    for (const args of [
      { eventId: "saved-drawn" },
      { eventId: "nope" },
      { radiusKm: 0 },
      { radiusKm: 50 },
    ]) {
      expect((await callMcpTool("event_exposure", args, data)).isError).toBe(
        true,
      );
    }
    expect((await callMcpTool("event_exposure", {}, empty)).isError).toBe(true);
    const noEvents: GatewayData = { ...data, hailEvents: () => [] };
    expect((await callMcpTool("event_exposure", {}, noEvents)).isError).toBe(
      true,
    );
  });
});

describe("tool call record", () => {
  async function callLogged(
    name: string,
    args: unknown,
    meta: Record<string, unknown> = {},
    userAgent?: string,
  ): Promise<GatewayToolCall[]> {
    const calls: GatewayToolCall[] = [];
    await answerMcpRequest(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args, _meta: meta },
      },
      data,
      "0.7.0",
      { onToolCall: (c) => calls.push(c), headers: { userAgent } },
    );
    return calls;
  }

  it("files tool, arguments, caller, result size and duration", async () => {
    const calls = await callLogged(
      "get_location",
      { portfolioId: "p1", locationId: "a" },
      {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": {
          name: "claude-code",
          version: "2.1.0",
        },
      },
      "node",
    );
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call).toMatchObject({
      route: "gateway:mcp",
      tool: "get_location",
      argsSummary: '{portfolioId="p1", locationId="a"}',
      caller: "claude-code 2.1.0",
    });
    expect(call.resultChars).toBeGreaterThan(100);
    expect(call.startedAt).toBeLessThanOrEqual(Date.now());
    expect(call.error).toBeUndefined();
  });

  it("files unknown tools and invalid arguments as errors", async () => {
    const unknown = await callLogged("drop_tables", {}, {}, "curl/8.0");
    expect(unknown[0]).toMatchObject({
      tool: "drop_tables",
      caller: "curl/8.0",
      error: "Unknown tool: drop_tables",
    });
    const invalid = await callLogged("list_locations", { minHailZone: 9 });
    expect(invalid[0].error).toMatch(/^Invalid arguments/);
    expect(invalid[0].caller).toBeUndefined();
  });

  it("never stores free text of the arguments", () => {
    expect(
      summarizeToolArgs({
        locationId: "Autohaus mit Leerzeichen",
        ids: ["a", "b", "c", "d", "e", "f"],
        nested: { secret: "x" },
        limit: 5,
        reviewOnly: true,
      }),
    ).toBe(
      '{locationId=<text, 24 chars>, ids=["a", "b", "c", "d", "e", … 6 items], nested={…}, limit=5, reviewOnly=true}',
    );
    expect(summarizeToolArgs(undefined)).toBe("{}");
    expect(summarizeToolArgs({ q: "x".repeat(1000) }).length).toBeLessThan(300);
    expect(callerOf(undefined, "a\u0000b")).toBe("a b");
    expect(callerOf({ name: "" }, undefined)).toBeUndefined();
  });

  it("files A2A skills", () => {
    const calls: GatewayToolCall[] = [];
    const agent = new A2aAgent(data, (c) => calls.push(c));
    agent.handle(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "SendMessage",
        params: {
          message: {
            messageId: "m1",
            role: "ROLE_USER",
            parts: [{ data: { skill: "top-locations", limit: 5 } }],
          },
        },
      },
      "1.0",
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      route: "gateway:a2a",
      tool: "top-locations",
      argsSummary: "{limit=5}",
    });
    expect(calls[0].resultChars).toBeGreaterThan(0);
  });
});
