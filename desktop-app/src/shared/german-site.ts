import { lookupHailDamageFrequency } from "./hail-loss-table";
import type { HailZone } from "./types";

/**
 * Whether a site is known to lie in Germany: it has a hail zone, or its
 * postcode is in the loss table. The two tables do not hold the same
 * postcodes, so either one is enough. The postcode comes from the address
 * or, for a site with coordinates only, from the cached postcode outlines
 * (analyze.service.ts). The installed hail model is used for these sites
 * only: its grid is a rectangle that also covers neighbouring countries.
 */
export function knownInGermany(site: {
  hailZone?: HailZone | null;
  hailPostalCode?: string | null;
}): boolean {
  return (
    site.hailZone != null ||
    (site.hailPostalCode != null &&
      lookupHailDamageFrequency(site.hailPostalCode) != null)
  );
}
