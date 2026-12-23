import { z } from "zod";
import { EVENT_GAP_MS } from "@shared/hail-events";
import { RADAR_HAIL_RADIUS_KM } from "@shared/radar-hail";
import type { Session } from "@shared/types";
import { resolvePortfolio, type GatewayData } from "./gateway-data";
import { RPC_INVALID_PARAMS } from "./json-rpc";
import { EVENT_RADIUS_MAX_KM, eventExposure } from "./portfolio-tools";

/**
 * MCP Events (extension `io.modelcontextprotocol/events`, SEP-3415, beta as
 * of December 2026), poll delivery only: the client asks, the server keeps
 * no subscription and downloads nothing. One event type: a hail event of
 * the local radar archive that reached a portfolio.
 *
 * A hail event is passed on once it is over, that is when the archive
 * reaches `EVENT_GAP_MS` past its last cell; until then it can still
 * grow. The cursor is therefore the point in time up to which every event
 * is final. While the archive is being updated nothing is passed on, so an
 * older radar file that arrives later is not skipped.
 */

export const MCP_EVENTS_EXTENSION_ID = "io.modelcontextprotocol/events";
export const HAIL_REACHED_EVENT = "hail.reached_portfolio";

const MCP_NOT_FOUND = -32023;
/** The app reads new radar files every few minutes at most. */
const NEXT_POLL_MS = 5 * 60 * 1000;
const DEFAULT_EVENTS = 20;
const MAX_EVENTS = 100;
const CURSOR = /^t(\d{1,15})$/;

export const MCP_EVENT_TYPES = [
  {
    name: HAIL_REACHED_EVENT,
    description:
      "A hail event in the DWD radar archive on this computer is over and a hail cell passed within the radius of at least one location of the portfolio. Radar shows where hail was likely, not damage. Covers only days on which the app ran. Call the tool event_exposure with hailEventId for the locations.",
    delivery: ["poll"],
    inputSchema: {
      type: "object",
      properties: {
        portfolioId: {
          type: "string",
          description:
            "Portfolio id from list_portfolios. Omit for the most recently changed portfolio at the time of each poll.",
        },
        radiusKm: {
          type: "number",
          exclusiveMinimum: 0,
          maximum: EVENT_RADIUS_MAX_KM,
          default: RADAR_HAIL_RADIUS_KM,
          description: "Distance from a cell outline that counts as reached.",
        },
      },
      additionalProperties: false,
    },
    payloadSchema: {
      type: "object",
      properties: {
        portfolioId: { type: "string" },
        hailEventId: { type: "string" },
        start: { type: "string", format: "date-time" },
        end: { type: "string", format: "date-time" },
        maxClass: { type: "string", enum: ["mixed", "hail", "large"] },
        radiusKm: { type: "number" },
        checkedLocations: { type: "integer" },
        reachedLocations: { type: "integer" },
      },
      required: [
        "portfolioId",
        "hailEventId",
        "start",
        "end",
        "maxClass",
        "radiusKm",
        "checkedLocations",
        "reachedLocations",
      ],
    },
  },
] as const;

const PollSchema = z.object({
  name: z.string(),
  arguments: z
    .object({
      portfolioId: z.string().min(1).max(200).optional(),
      radiusKm: z.number().positive().max(EVENT_RADIUS_MAX_KM).optional(),
    })
    .strict()
    .default({}),
  cursor: z.string().max(200).nullish(),
  maxAgeMs: z.number().int().nonnegative().optional(),
  maxEvents: z.number().int().positive().optional(),
});

export interface McpEventsError {
  code: number;
  message: string;
  data?: unknown;
}

interface Occurrence {
  eventId: string;
  name: string;
  timestamp: string;
  data: Record<string, unknown>;
}

export interface EventsPollResult {
  events: Occurrence[];
  cursor: string;
  truncated: boolean;
  hasMore: boolean;
  nextPollMs: number;
}

/** The hail event as a payload, or null when it reached no location. */
function occurrence(
  session: Session,
  data: GatewayData,
  id: string,
  radiusKm: number,
): Occurrence | null {
  const detail = data.hailEvent?.(id);
  if (!detail) return null;
  const exposure = eventExposure(session, detail, radiusKm);
  if (exposure.reached === 0) return null;
  const { start, end, maxClass } = exposure.event;
  return {
    eventId: id,
    name: HAIL_REACHED_EVENT,
    timestamp: end,
    // Enough to decide whether to look closer; the names come from the tool.
    data: {
      portfolioId: session.id,
      hailEventId: id,
      start,
      end,
      maxClass,
      radiusKm,
      checkedLocations: exposure.checked,
      reachedLocations: exposure.reached,
    },
  };
}

export function pollEvents(
  params: unknown,
  data: GatewayData,
  now: number = Date.now(),
): { result: EventsPollResult } | { error: McpEventsError } {
  const invalid = (message: string): { error: McpEventsError } => ({
    error: { code: RPC_INVALID_PARAMS, message },
  });
  const parsed = PollSchema.safeParse(params);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return invalid(
      `Invalid params: ${issue.path.join(".") || "params"} ${issue.message}`,
    );
  }
  const { name, arguments: args, cursor, maxAgeMs, maxEvents } = parsed.data;
  if (name !== HAIL_REACHED_EVENT) {
    return {
      error: {
        code: MCP_NOT_FOUND,
        message: `Unknown event: ${name.slice(0, 80)}`,
        data: { kind: "event" },
      },
    };
  }
  const session = resolvePortfolio(data, args.portfolioId);
  if (!session) return invalid("No such portfolio (see list_portfolios).");

  const answer = (
    position: number,
    rest: Partial<EventsPollResult> = {},
  ): { result: EventsPollResult } => ({
    result: {
      events: [],
      cursor: `t${position}`,
      truncated: false,
      hasMore: false,
      nextPollMs: NEXT_POLL_MS,
      ...rest,
    },
  });
  // "From now": hail that ended before is not reported, also when its radar
  // files are read later.
  if (cursor == null) return answer(now - EVENT_GAP_MS);
  const given = CURSOR.exec(cursor)?.[1];
  if (given === undefined) return invalid("Invalid cursor");

  const floor = maxAgeMs === undefined ? 0 : now - maxAgeMs;
  const truncated = floor > Number(given);
  const from = Math.max(Number(given), floor);
  const archive = data.radarArchive?.() ?? { to: null, syncing: false };
  if (archive.to == null || archive.syncing) return answer(from, { truncated });

  const settled = archive.to - EVENT_GAP_MS;
  const limit = Math.min(maxEvents ?? DEFAULT_EVENTS, MAX_EVENTS);
  const candidates = (data.hailEvents?.() ?? [])
    .filter((e) => e.source === "radar" && e.end > from && e.end <= settled)
    .sort((a, b) => a.end - b.end);
  const events: Occurrence[] = [];
  for (const [i, event] of candidates.entries()) {
    const found = occurrence(
      session,
      data,
      event.id,
      args.radiusKm ?? RADAR_HAIL_RADIUS_KM,
    );
    if (found) events.push(found);
    if (events.length === limit && i < candidates.length - 1)
      return answer(event.end, { events, truncated, hasMore: true });
  }
  return answer(Math.max(from, settled), { events, truncated });
}
