import { useMemo } from "react";
import {
  bboxCenterLat,
  classDamageFromParameters,
  computeHailEventImpact,
  eventSiteScope,
  shiftCells,
  type HailEventCell,
  type HailEventImpact,
} from "@shared/hail-events";
import { groundKm } from "@shared/hail-sim";
import { summedExposureEur } from "@shared/risk-math";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";

/** The loaded event's cells, moved by the current shift. */
export function useShiftedEventCells(): HailEventCell[] {
  const detail = useHailReplayStore((s) => s.detail);
  const shift = useHailReplayStore((s) => s.shift);
  return useMemo(
    () =>
      detail
        ? shiftCells(detail.cells, shift, bboxCenterLat(detail.summary.bbox))
        : [],
    [detail, shift],
  );
}

/** A located site of the portfolio, as the impact needs it. */
export interface EventSite {
  id: string;
  name: string;
  lat: number;
  lon: number;
  exposureEur: number;
  /** Existing business (`insured === true`). */
  insured: boolean;
}

/**
 * Locations of the portfolio with coordinates, new business included: the
 * simulations aim at and search over all of them (a stress test is about
 * geography). What an event counts is `useEventSites`.
 */
export function usePortfolioSites(): EventSite[] {
  const dealerships = useAppStore((s) => s.dealerships);
  return useMemo(
    () =>
      dealerships
        .filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lon))
        .map((d) => ({
          id: d.id,
          name: d.name,
          lat: d.lat,
          lon: d.lon,
          exposureEur: summedExposureEur(d),
          insured: d.insured === true,
        })),
    [dealerships],
  );
}

/**
 * The sites an event counts (existing business, or all with "include new
 * business") and those it leaves out (shared/hail-events `eventSiteScope`).
 */
export function useEventSites(): { counted: EventSite[]; left: EventSite[] } {
  const sites = usePortfolioSites();
  const include = useHailReplayStore((s) => s.includeNewBusiness);
  return useMemo(() => eventSiteScope(sites, include), [sites, include]);
}

/**
 * Locations of the portfolio the loaded (and shifted) event reaches within
 * the chosen radius, with the stress-test loss per hail class from the
 * scenario parameters.
 */
export function useHailEventImpact(): HailEventImpact | null {
  const detail = useHailReplayStore((s) => s.detail);
  const radiusKm = useHailReplayStore((s) => s.radiusKm);
  const cells = useShiftedEventCells();
  const sites = useEventSites().counted;
  const parameters = useAppStore((s) => s.parameters);
  return useMemo(() => {
    if (!detail) return null;
    return computeHailEventImpact(
      cells,
      sites,
      classDamageFromParameters(parameters),
      radiusKm,
    );
  }, [detail, cells, sites, parameters, radiusKm]);
}

/**
 * How many of the sites the event leaves out (new business, while it is
 * not included) it reaches: the card says so instead of hiding them.
 */
export function useLeftOutHits(): number {
  const detail = useHailReplayStore((s) => s.detail);
  const radiusKm = useHailReplayStore((s) => s.radiusKm);
  const cells = useShiftedEventCells();
  const { left } = useEventSites();
  const parameters = useAppStore((s) => s.parameters);
  return useMemo(() => {
    if (!detail || left.length === 0) return 0;
    return computeHailEventImpact(
      cells,
      left,
      classDamageFromParameters(parameters),
      radiusKm,
    ).hits.length;
  }, [detail, cells, left, parameters, radiusKm]);
}

/**
 * The location closest to the event's cell centres when it reaches none:
 * tells the user how far the storm missed the portfolio.
 */
export function useNearestMiss(): { name: string; km: number } | null {
  const impact = useHailEventImpact();
  const cells = useShiftedEventCells();
  const sites = useEventSites().counted;
  return useMemo(() => {
    if (!impact || impact.hits.length > 0 || cells.length === 0) return null;
    let best: { name: string; km: number } | null = null;
    // Every 4th cell is plenty for a distance in whole kilometres.
    for (let i = 0; i < cells.length; i += 4) {
      const c = cells[i];
      for (const s of sites) {
        const km = groundKm(c.p, [s.lon, s.lat]);
        if (!best || km < best.km) best = { name: s.name, km };
      }
    }
    return best ? { name: best.name, km: Math.round(best.km) } : null;
  }, [impact, cells, sites]);
}

/** Coordinates of the portfolio's locations, for storms aimed at it. */
export function usePortfolioTargets(): Array<[number, number]> {
  const sites = usePortfolioSites();
  return useMemo(
    () =>
      [...sites]
        .sort((a, b) => b.exposureEur - a.exposureEur)
        .map((s) => [s.lon, s.lat] as [number, number]),
    [sites],
  );
}
