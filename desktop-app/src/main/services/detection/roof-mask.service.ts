import type { DetectionResult } from "@shared/types";
import {
  fetchOfficialBuildings,
  type OfficialBuildingLookup,
} from "../alkis-buildings.service";
import { osmEvidenceBy } from "../boundary/osm-evidence.service";
import type { OsmEvidence } from "../boundary/osm-overpass";
import {
  excludeRoofDetections,
  officialRoofRings,
  roofRings,
  ROOF_INSET_M,
} from "./roof-mask";

const NO_BUILDINGS: OfficialBuildingLookup = {
  buildings: [],
  state: null,
  truncated: false,
};

/**
 * How long the analysis waits for official footprints once detection is done.
 * The request starts with the analysis, so it is usually in; a fixed past
 * deadline used to drop it whenever the state service was a little slower
 * than imagery and detection, and the result then depended on timing.
 */
export const OFFICIAL_BUILDINGS_WAIT_MS = 5_000;

/** The official footprints, or none if they have not arrived by `deadline`. */
export async function officialBuildingsBy(
  lat: number,
  lon: number,
  deadline: number,
): Promise<OfficialBuildingLookup> {
  const request = fetchOfficialBuildings(lat, lon).catch(() => NO_BUILDINGS);
  if (!Number.isFinite(deadline)) return request;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<OfficialBuildingLookup>((resolve) => {
    timer = setTimeout(
      () => resolve(NO_BUILDINGS),
      Math.max(0, deadline - Date.now()),
    );
  });
  try {
    // A cached answer settles in a microtask and wins even a past deadline.
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The building footprints a roof mask uses at one site. */
export interface RoofFootprintSources {
  evidence: OsmEvidence | null;
  official: OfficialBuildingLookup;
}

/**
 * The site's OSM buildings and, where the state publishes them, the official
 * ALKIS footprints, each skipped if it has not answered by its deadline
 * (epoch ms). Fetched once, they mask several images alike.
 */
export async function roofFootprintsAt(
  lat: number,
  lon: number,
  osmDeadline: number = Infinity,
  buildingsDeadline: number = osmDeadline,
): Promise<RoofFootprintSources> {
  const [{ evidence }, official] = await Promise.all([
    osmEvidenceBy(lat, lon, osmDeadline),
    officialBuildingsBy(lat, lon, buildingsDeadline),
  ]);
  return { evidence, official };
}

/**
 * Applies the roof mask with the site's OSM buildings and, where the state
 * publishes them, the official ALKIS footprints. OSM joins the one evidence
 * request the boundary step also uses; both sources are asked in parallel
 * and each is skipped if it has not answered by its deadline (epoch ms):
 * `osmDeadline` for OSM, `buildingsDeadline` for the official footprints.
 * Without any footprints the detection passes through unchanged.
 */
export async function maskRoofDetections(
  detection: DetectionResult,
  lat: number,
  lon: number,
  osmDeadline: number = Infinity,
  buildingsDeadline: number = osmDeadline,
): Promise<DetectionResult> {
  return applyRoofMask(
    detection,
    await roofFootprintsAt(lat, lon, osmDeadline, buildingsDeadline),
  );
}

/**
 * The roof mask with footprints already at hand. A detection carries
 * `roofMask` whenever there were footprints, so a count without a mask
 * (footprint services down) can be told from one where nothing was removed.
 */
export function applyRoofMask(
  detection: DetectionResult,
  { evidence, official }: RoofFootprintSources,
): DetectionResult {
  const osm = roofRings(evidence);
  const cadastre = officialRoofRings(official.buildings, evidence);
  const sources = [
    ...(osm.length > 0 ? ["OSM buildings"] : []),
    ...(cadastre.length > 0 ? [`ALKIS buildings ${official.state}`] : []),
  ];
  const sourceLabel = sources.join(" + ") || "OSM buildings";
  const excluded = excludeRoofDetections(
    detection,
    [...osm, ...cadastre],
    ROOF_INSET_M,
    sourceLabel,
  );
  const masked: DetectionResult =
    sources.length > 0
      ? {
          ...excluded,
          roofMask: {
            sources: sourceLabel,
            removed: Math.max(
              0,
              (detection.boxes?.length ?? 0) - (excluded.boxes?.length ?? 0),
            ),
          },
        }
      : excluded;
  // A capped footprint answer leaves roofs unmasked at the edge of the lot.
  if (official.truncated && masked.evidence) {
    return {
      ...masked,
      evidence: {
        ...masked.evidence,
        limitations: [
          ...masked.evidence.limitations,
          "Official building footprints incomplete (service capped the answer); some roofs may be unmasked",
        ],
      },
    };
  }
  return masked;
}
