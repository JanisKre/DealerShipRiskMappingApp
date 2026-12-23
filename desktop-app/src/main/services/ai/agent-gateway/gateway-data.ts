import type { Session } from "@shared/types";
import type { HailEventDetail, HailEventSummary } from "@shared/hail-events";
import type { RadarHailResult } from "@shared/radar-hail";

/** What the gateway routes read; injected so the routes are tested without a database. */
export interface GatewayData {
  listPortfolios(): Array<{
    id: string;
    name: string;
    updatedAt: string;
    snapshotOf?: string;
  }>;
  loadPortfolio(id: string): Session | null;
  /**
   * Radar hail days at a point from the local archive, without a download.
   * Absent: the change report has no radar part.
   */
  radarHail?(lat: number, lon: number): RadarHailResult | null;
  /** Stored hail events and those of the local radar archive, no download. */
  hailEvents?(): HailEventSummary[];
  /** One event with its cells; null when it is gone. */
  hailEvent?(id: string): HailEventDetail | null;
  /**
   * How far the local radar archive reaches (Unix ms; null: empty) and
   * whether it is being updated. Absent: no hail events over MCP.
   */
  radarArchive?(): { to: number | null; syncing: boolean };
}

/**
 * The portfolio a request means: the given id, else the most recently
 * changed portfolio that is not a saved comparison state.
 */
export function resolvePortfolio(
  data: GatewayData,
  portfolioId: string | undefined,
): Session | null {
  if (portfolioId) return data.loadPortfolio(portfolioId);
  const latest = data.listPortfolios().find((p) => !p.snapshotOf);
  return latest ? data.loadPortfolio(latest.id) : null;
}
