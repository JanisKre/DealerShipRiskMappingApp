import { describe, expect, it } from "vitest";
import type { Session } from "@shared/types";
import {
  EVENT_GAP_MS,
  type HailEventCell,
  type HailEventDetail,
  type HailEventSummary,
} from "@shared/hail-events";
import type { GatewayData } from "./gateway-data";
import {
  HAIL_REACHED_EVENT,
  pollEvents,
  type EventsPollResult,
} from "./mcp-events";
import { answerMcpRequest } from "./mcp-server";

const HOUR = 3_600_000;
const T0 = Date.parse("2026-07-10T12:00:00Z");

const site = (id: string, lat: number): object => ({
  id,
  name: `SECRET ${id}`,
  lat,
  lon: 11,
});
const session = {
  id: "p1",
  name: "Bayern",
  dealerships: [site("a", 48), site("b", 50)],
} as unknown as Session;

/** A radar event with one square cell around `lat`. */
function hail(
  id: string,
  end: number,
  lat: number,
  source: HailEventSummary["source"] = "radar",
): HailEventDetail {
  const d = 0.02;
  return {
    summary: {
      id,
      source,
      name: null,
      start: end - HOUR,
      end,
      timed: true,
      maxClass: "large",
      maxDbz: 60,
      tracks: 1,
      cells: 1,
      bbox: [11 - d, lat - d, 11 + d, lat + d],
    },
    cells: [
      {
        t: end,
        c: "large",
        d: 60,
        lat,
        lon: 11,
        track: 0,
        b: [11 - d, lat - d, 11 + d, lat + d],
        r: [
          [
            ...[11 - d, lat - d, 11 + d, lat - d],
            ...[11 + d, lat + d, 11 - d, lat + d],
            ...[11 - d, lat - d],
          ],
        ],
      } as unknown as HailEventCell,
    ],
    evidence: {
      source: "DWD",
      retrievedAt: "2026-07-10",
      method: "radar",
      confidence: 0.4,
      fallbackUsed: false,
      limitations: [],
    },
  };
}

function world(
  events: HailEventDetail[],
  to: number | null,
  syncing = false,
): GatewayData {
  return {
    listPortfolios: () => [{ id: "p1", name: "Bayern", updatedAt: "x" }],
    loadPortfolio: (id) => (id === "p1" ? session : null),
    hailEvents: () => events.map((e) => e.summary),
    hailEvent: (id) => events.find((e) => e.summary.id === id) ?? null,
    radarArchive: () => ({ to, syncing }),
  };
}

function poll(
  data: GatewayData,
  params: object = {},
  now = T0 + 48 * HOUR,
): ReturnType<typeof pollEvents> {
  return pollEvents({ name: HAIL_REACHED_EVENT, ...params }, data, now);
}
function good(outcome: ReturnType<typeof pollEvents>): EventsPollResult {
  if ("error" in outcome) throw new Error(outcome.error.message);
  return outcome.result;
}

describe("hail events over MCP", () => {
  const start = `t${T0 - HOUR}`;

  it("starts from now and replays nothing", () => {
    const data = world([hail("e1", T0, 48)], T0 + 24 * HOUR);
    const first = good(poll(data));
    expect(first.events).toEqual([]);
    expect(good(poll(data, { cursor: first.cursor })).events).toEqual([]);
  });

  it("passes a finished event on once, without names or places", () => {
    const data = world([hail("e1", T0, 48)], T0 + 24 * HOUR);
    const result = good(poll(data, { cursor: start }));
    expect(result.events).toEqual([
      {
        eventId: "e1",
        name: HAIL_REACHED_EVENT,
        timestamp: "2026-07-10T12:00:00.000Z",
        data: {
          portfolioId: "p1",
          hailEventId: "e1",
          start: "2026-07-10T11:00:00.000Z",
          end: "2026-07-10T12:00:00.000Z",
          maxClass: "large",
          radiusKm: 1,
          checkedLocations: 2,
          reachedLocations: 1,
        },
      },
    ]);
    expect(JSON.stringify(result)).not.toContain("SECRET");
    expect(good(poll(data, { cursor: result.cursor })).events).toEqual([]);
  });

  it("waits until the event is over and the archive is up to date", () => {
    const e1 = [hail("e1", T0, 48)];
    for (const data of [
      world(e1, T0 + EVENT_GAP_MS - 1),
      world(e1, T0 + 24 * HOUR, true),
      world(e1, null),
    ]) {
      const result = good(poll(data, { cursor: start }));
      expect(result.events).toEqual([]);
      // The position does not move past the event.
      const later = good(
        poll(world(e1, T0 + 24 * HOUR), { cursor: result.cursor }),
      );
      expect(later.events).toHaveLength(1);
    }
  });

  it("leaves out hail elsewhere, imports and scenarios", () => {
    const data = world(
      [
        hail("far", T0, 53),
        hail("import", T0 + HOUR, 48, "import"),
        hail("drawn", T0 + 2 * HOUR, 48, "drawn"),
      ],
      T0 + 24 * HOUR,
    );
    expect(good(poll(data, { cursor: start })).events).toEqual([]);
  });

  it("hands a backlog out in parts, oldest first", () => {
    const data = world(
      [hail("e2", T0 + 10 * HOUR, 50), hail("e1", T0, 48)],
      T0 + 24 * HOUR,
    );
    const first = good(poll(data, { cursor: start, maxEvents: 1 }));
    expect(first.events.map((e) => e.eventId)).toEqual(["e1"]);
    expect(first.hasMore).toBe(true);
    const second = good(poll(data, { cursor: first.cursor, maxEvents: 1 }));
    expect(second.events.map((e) => e.eventId)).toEqual(["e2"]);
    expect(second.hasMore).toBe(false);
  });

  it("says when maxAgeMs skipped events", () => {
    const data = world([hail("e1", T0, 48)], T0 + 24 * HOUR);
    const result = good(poll(data, { cursor: start, maxAgeMs: HOUR }));
    expect(result).toMatchObject({ events: [], truncated: true });
  });

  it("refuses what it does not know", () => {
    const data = world([], T0);
    expect(poll(data, { name: "other" })).toMatchObject({
      error: { code: -32023, data: { kind: "event" } },
    });
    for (const params of [
      { cursor: "x" },
      { arguments: { portfolioId: "nope" } },
      { arguments: { radiusKm: 500 } },
      { arguments: { other: 1 } },
    ])
      expect(poll(data, params)).toMatchObject({ error: { code: -32602 } });
  });
});

describe("the events extension on the MCP route", () => {
  const META = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {},
  };
  const data = world([hail("e1", T0, 48)], T0 + 24 * HOUR);
  const calls: string[] = [];
  const ask = async (
    method: string,
    params: object = {},
    source: GatewayData = data,
    modern = true,
  ): Promise<{
    result?: Record<string, unknown>;
    error?: { code: number };
  }> =>
    (
      await answerMcpRequest(
        {
          jsonrpc: "2.0",
          id: 1,
          method,
          params: { ...params, ...(modern ? { _meta: META } : {}) },
        },
        source,
        "0.8.0",
        { onToolCall: (call) => calls.push(call.tool) },
      )
    ).body as never;

  it("is advertised, listed and polled", async () => {
    const discovered = await ask("server/discover");
    expect(discovered.result?.capabilities).toMatchObject({
      extensions: { "io.modelcontextprotocol/events": {} },
    });
    expect((await ask("events/list")).result).toMatchObject({
      resultType: "complete",
      events: [{ name: HAIL_REACHED_EVENT, delivery: ["poll"] }],
    });
    calls.length = 0;
    const event = { name: HAIL_REACHED_EVENT };
    await ask("events/poll", event);
    // An empty poll is not worth a line in the record book.
    expect(calls).toEqual([]);
    const result = await ask("events/poll", { ...event, cursor: `t${T0 - 1}` });
    expect(result.result?.events).toHaveLength(1);
    expect(calls).toEqual(["events/poll"]);
  });

  it("does not exist for older hosts or without an archive", async () => {
    const { radarArchive: _, ...without } = data;
    for (const answer of [
      await ask("events/list", {}, data, false),
      await ask("events/poll", {}, without),
    ])
      expect(answer.error?.code).toBe(-32601);
    const discovered = await ask("server/discover", {}, without);
    expect(JSON.stringify(discovered)).not.toContain("protocol/events");
  });
});
