import { METRES_PER_DEGREE } from "@shared/geo";
import { useEffect, useState } from "react";
import L from "leaflet";
import { EVIDENCE_MIN_IMAGES, type UsedArea } from "@shared/stock-series";
import type { AnalyzedDealership } from "@shared/types";
import { outlinesOf, useStockScanStore } from "@renderer/lib/useStockSeries";
import { useAppStore } from "@renderer/store/appStore";
import { useMap } from "./leaflet-react";

const PANE = "used-area-pane";
/** With the roof footprints (380): below boundaries and vehicles (400). */
const PANE_Z_INDEX = "370";

/** Colour of the used-area cells (also named in the legend hint). */
export const USED_AREA_COLOR = "#0d9488";

/** Metres per degree of latitude (and of longitude at the equator). */
const M_PER_DEG = METRES_PER_DEGREE;

/** What the layer can show for the selected site. */
export type UsedAreaStatus =
  | { kind: "loading" }
  | { kind: "shown"; images: number }
  | { kind: "few"; images: number }
  | { kind: "failed" };

/**
 * The used-area grid of the selected site (`stockSeries:usedArea`), read
 * again when its series changes. Null while off or without a site.
 */
export function useUsedArea(
  site: AnalyzedDealership | null,
  enabled: boolean,
  threshold: number | null,
): { area: UsedArea | null; status: UsedAreaStatus | null } {
  const sessionId = useAppStore((s) => s.sessionId);
  const id = site?.id ?? null;
  const revision = useStockScanStore((s) => (id ? (s.revision[id] ?? 0) : 0));
  const [area, setArea] = useState<UsedArea | null>(null);
  const [status, setStatus] = useState<UsedAreaStatus | null>(null);
  const lat = site?.lat;
  const lon = site?.lon;
  const polygon = site?.boundary?.polygon;
  const periods = site?.boundaryPeriods;
  useEffect(() => {
    if (!enabled || !site || !sessionId || lat == null || lon == null) {
      setArea(null);
      setStatus(null);
      return;
    }
    let cancelled = false;
    setStatus({ kind: "loading" });
    window.api
      .stockUsedArea({
        sessionId,
        siteId: site.id,
        lat,
        lon,
        outlines: outlinesOf(site),
        threshold,
      })
      .then((next) => {
        if (cancelled) return;
        const enough = next.images >= EVIDENCE_MIN_IMAGES;
        setArea(enough ? next : null);
        setStatus(
          enough
            ? { kind: "shown", images: next.images }
            : { kind: "few", images: next.images },
        );
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error("Reading the used area failed:", error);
        setArea(null);
        setStatus({ kind: "failed" });
      });
    return () => {
      cancelled = true;
    };
    // The site object changes on every edit; these are what the grid reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, id, sessionId, lat, lon, polygon, periods, threshold, revision]);
  return { area, status };
}

/**
 * Draws the used-area grid: each 5 m cell that held a vehicle on at least
 * one of the series' comparable orthophotos, the more often the stronger.
 * A plausibility check of where vehicles stand on the days an image
 * exists, never a capacity. The cells lie inside the lot outline, which
 * sits above them and keeps its clicks, so they carry no tooltip; the
 * layer panel explains the shading.
 */
export function UsedAreaLayer({
  area,
}: Readonly<{ area: UsedArea | null }>): null {
  const map = useMap();
  useEffect(() => {
    if (!area || area.images === 0) return;
    const pane = map.getPane(PANE) ?? map.createPane(PANE);
    pane.style.zIndex = PANE_Z_INDEX;
    const dLat = area.cellM / M_PER_DEG;
    const dLon =
      area.cellM / (M_PER_DEG * Math.cos((area.originLat * Math.PI) / 180));
    const group = L.layerGroup(
      area.cells.map((cell) => {
        const south = area.originLat + cell.j * dLat;
        const west = area.originLon + cell.i * dLon;
        const share = cell.hits / area.images;
        return L.rectangle(
          [
            [south, west],
            [south + dLat, west + dLon],
          ],
          {
            pane: PANE,
            interactive: false,
            stroke: false,
            fillColor: USED_AREA_COLOR,
            fillOpacity: 0.12 + 0.6 * share,
          },
        );
      }),
    ).addTo(map);
    return () => {
      group.remove();
    };
  }, [map, area]);
  return null;
}
