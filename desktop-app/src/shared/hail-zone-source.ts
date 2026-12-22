import type { HailEalDetail } from "./types";

/**
 * Where the hail zone of a result comes from, as the UI names it. The stored
 * `zoneSource` "estimated" covers two cases: a zone estimated from the
 * weather-based hail score, and — with the weather service switched off or
 * unreachable — a zone read from a neutral placeholder score. The second is
 * no estimate (AK-14); the stored limitation tells the two apart.
 */
export type HailZoneSourceKey = HailEalDetail["zoneSource"] | "placeholder";

/**
 * Start of the stored limitation when no weather data stands behind an
 * estimated zone (`HAIL_ZONE_NO_SERVICE` / `HAIL_ZONE_UNREACHABLE` in
 * main/services/analysis/risk/evidence.ts are built from it).
 */
export const HAIL_ZONE_PLACEHOLDER_PREFIX =
  "Hail zone is a neutral placeholder, not an estimate";

export function hailZoneSourceKey(
  zoneSource: HailEalDetail["zoneSource"],
  limitations: readonly string[] | undefined,
): HailZoneSourceKey {
  if (
    zoneSource === "estimated" &&
    (limitations ?? []).some((l) => l.startsWith(HAIL_ZONE_PLACEHOLDER_PREFIX))
  )
    return "placeholder";
  return zoneSource;
}
