import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { haversineM } from "./geo";
import {
  analysisInputOf,
  reanalysisKeepOf,
  type ReanalysisRequest,
} from "./reanalysis";
import type { SiteAnswer } from "./site-questions";
import type { AnalyzedDealership, DealershipChange } from "./types";

/**
 * Correcting the address or the position of a stored site
 * (docs/location-search.md). The site is analysed again at the corrected
 * place, and what happens to the work on it depends on where that is:
 *
 * - the corrected point lies inside the stored boundary (or did not move):
 *   the same lot, so it is a re-analysis like any other and keeps a
 *   confirmed boundary, the manual count and the image series;
 * - anywhere else the stored boundary, counts and images show another
 *   place. They are dropped, never carried over.
 *
 * Contract data, notes, the review decision and the history belong to the
 * business and always stay.
 */

export interface SitePlace {
  address?: string;
  lat: number;
  lon: number;
}

/** Whether the corrected point is still on the lot the site has. */
export function staysOnLot(
  site: Pick<AnalyzedDealership, "lat" | "lon" | "boundary">,
  place: Pick<SitePlace, "lat" | "lon">,
): boolean {
  if (site.lat === place.lat && site.lon === place.lon) return true;
  return (
    site.boundary != null &&
    booleanPointInPolygon([place.lon, place.lat], site.boundary.polygon)
  );
}

/** Whether the correction changes anything. */
export function changesPlace(site: SitePlace, place: SitePlace): boolean {
  return (
    site.lat !== place.lat ||
    site.lon !== place.lon ||
    (site.address ?? "") !== (place.address ?? "")
  );
}

/**
 * Answers that still hold at another place: what people said about the
 * business. An image model's answers, and whether the outline fits, are
 * about the image of the old place.
 */
function answersElsewhere(
  answers: readonly SiteAnswer[] | undefined,
): SiteAnswer[] | undefined {
  const kept = answers?.filter(
    (a) => a.source !== "model" && a.question !== "boundaryFits",
  );
  return kept?.length ? kept : undefined;
}

/** The site without everything that describes the place it was at. */
export function withoutPlaceData(site: AnalyzedDealership): AnalyzedDealership {
  const {
    boundary: _boundary,
    boundaryBeforeManualEdit: _before,
    boundaryPeriods: _periods,
    detection: _detection,
    risk: _risk,
    hailZone: _zone,
    hailPostalCode: _postcode,
    hailRiskTier: _tier,
    natCat: _natCat,
    aiCommentary: _commentary,
    handCounts: _handCounts,
    siteAddresses: _addresses,
    siteAnswers,
    ...rest
  } = site;
  // A link found on the map belongs to what stands at the old place.
  if (rest.websiteSource === "osm") {
    delete rest.website;
    delete rest.websiteSource;
  }
  const answers = answersElsewhere(siteAnswers);
  return { ...rest, ...(answers ? { siteAnswers: answers } : {}) };
}

/** The site put at the corrected place, before its new analysis. */
export function siteAtPlace(
  site: AnalyzedDealership,
  place: SitePlace,
): AnalyzedDealership {
  const base = staysOnLot(site, place) ? site : withoutPlaceData(site);
  // The user placed it: it is no longer a guess near the address.
  const { address: _old, positionImprecise: _guess, ...rest } = base;
  return {
    ...rest,
    ...(place.address ? { address: place.address } : {}),
    lat: place.lat,
    lon: place.lon,
  };
}

/** The analysis at the corrected place, with what it keeps. */
export function relocationRequestOf(
  site: AnalyzedDealership,
  place: SitePlace,
): ReanalysisRequest {
  const next = siteAtPlace(site, place);
  return { input: analysisInputOf(next), keep: reanalysisKeepOf(next) };
}

const HISTORY_TEXT_MAX = 200;

function pointText(p: Pick<SitePlace, "lat" | "lon">): string {
  return `${p.lat.toFixed(5)} / ${p.lon.toFixed(5)}`;
}

/**
 * The history entry: the addresses, or the coordinates when the address
 * stayed (or one side has none), and how far the point moved in metres.
 */
export function placeChange(
  from: SitePlace,
  to: SitePlace,
): Omit<DealershipChange, "at"> {
  const byAddress =
    from.address != null && to.address != null && from.address !== to.address;
  const text = (p: SitePlace): string =>
    (byAddress ? p.address! : pointText(p)).slice(0, HISTORY_TEXT_MAX);
  return {
    kind: "locationChanged",
    before: text(from),
    after: text(to),
    movedM: Math.round(haversineM(from.lat, from.lon, to.lat, to.lon)),
  };
}

/** The history entry of an imported row that got its place by hand. */
export function inputPlaceChange(
  row: { address?: string },
  to: SitePlace,
): Omit<DealershipChange, "at"> {
  return {
    kind: "locationChanged",
    ...(row.address ? { before: row.address.slice(0, HISTORY_TEXT_MAX) } : {}),
    after: (to.address && to.address !== row.address
      ? to.address
      : pointText(to)
    ).slice(0, HISTORY_TEXT_MAX),
  };
}
