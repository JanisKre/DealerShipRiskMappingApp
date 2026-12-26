import { useEffect } from "react";
import { localDay } from "@shared/event-notice";
import type { DealerCase } from "@shared/dealer-case";
import {
  computeHailEventImpact,
  finishedRadarEvents,
} from "@shared/hail-events";
import { RADAR_HAIL_RADIUS_KM } from "@shared/radar-hail";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";

/**
 * Hail watch (docs/agentic-workflows.md): after a hail event of the local
 * radar archive, a draft letter for each insured location it reached. Fixed
 * rules, no AI; nothing is sent, the user decides about every draft.
 *
 * Only existing business (`insured` is true) and only cells of the classes
 * hail and large hail: the rain-hail mixture of the cold season is mostly
 * graupel and no reason to write to a dealership. Radar shows where hail was
 * likely, not damage.
 */

/** Events that ended longer ago get no draft any more. */
export const HAIL_WATCH_DAYS = 14;
/** The archive is read in the background every 30 minutes. */
const WATCH_INTERVAL_MS = 30 * 60 * 1000;
/** After opening a portfolio, once the first radar sync has started. */
const WATCH_FIRST_DELAY_MS = 60_000;

const NO_DAMAGE = { large: 0, hail: 0, mixed: 0 };

function watched(d: AnalyzedDealership): boolean {
  return d.insured === true && Number.isFinite(d.lat) && Number.isFinite(d.lon);
}

/** Looks once; the number of new drafts. */
export async function runHailWatch(now: number = Date.now()): Promise<number> {
  const { sessionId, sessionSnapshotOf, analyzing } = useAppStore.getState();
  // A saved state is a comparison point: nothing is worked on there.
  if (!sessionId || sessionSnapshotOf || analyzing) return 0;
  if (!useAppStore.getState().dealerships.some(watched)) return 0;
  const list = await window.api.hailEventsList();
  if (list.archiveTo == null || list.syncing) return 0;
  const events = finishedRadarEvents(
    list.events,
    Date.parse(list.archiveTo),
    now - HAIL_WATCH_DAYS * 86_400_000,
  ).filter((e) => e.maxClass !== "mixed");
  let drafted = 0;
  for (const event of events) {
    const detail = await window.api.hailEventsGet(event.id);
    // Read again: the portfolio may have changed while the event loaded.
    const state = useAppStore.getState();
    if (state.sessionId !== sessionId || state.analyzing) return drafted;
    if (!detail) continue;
    const open = state.dealerships.filter(
      (d) =>
        watched(d) && !d.dealerCases?.some((c) => c.event?.id === event.id),
    );
    const { hits } = computeHailEventImpact(
      detail.cells.filter((c) => c.c !== "mixed"),
      open.map((d) => ({ id: d.id, lat: d.lat, lon: d.lon, exposureEur: 0 })),
      NO_DAMAGE,
      RADAR_HAIL_RADIUS_KM,
    );
    const createdAt = new Date(now).toISOString();
    await state.saveDealerCases(
      hits.map((hit) => ({
        siteId: hit.id,
        dealerCase: {
          id: crypto.randomUUID(),
          topic: "hail",
          status: "draft",
          createdAt,
          createdBy: "rule",
          event: {
            id: event.id,
            date: localDay(hit.firstAt),
            hailClass: hit.hailClass,
            distanceKm: hit.distanceKm,
          },
        } satisfies DealerCase,
      })),
    );
    drafted += hits.length;
  }
  return drafted;
}

/** Keeps looking while a portfolio is open. */
export function useHailWatch(): void {
  const sessionId = useAppStore((s) => s.sessionId);
  useEffect(() => {
    if (!sessionId) return;
    const look = (): void =>
      void runHailWatch().catch((error: unknown) => {
        console.warn("The hail watch failed:", error);
      });
    const first = setTimeout(look, WATCH_FIRST_DELAY_MS);
    const timer = setInterval(look, WATCH_INTERVAL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [sessionId]);
}
