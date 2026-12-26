import type { BoundaryCandidate, BoundaryResult } from "@shared/types";

/**
 * The vehicle outline is only a fallback for sites without a usable cadastre.
 * Next to parcels that already hold most of the vehicles (full stage-1
 * confidence) it is always the worse choice — it follows parked cars into the
 * street — so it is not offered there.
 */
function weakerVehicleOutline(
  candidate: BoundaryCandidate,
  current: BoundaryResult,
): boolean {
  return (
    candidate.provider === "vehicle-hull" &&
    current.provider === "alkis-vehicle-parcels" &&
    current.confidence >= 0.75
  );
}

function sameGeometry(a: BoundaryCandidate, b: BoundaryResult): boolean {
  return (
    a.provider === b.provider &&
    Math.abs(a.areaSqm - b.areaSqm) < 1 &&
    a.source === b.source
  );
}

/** The other outlines the analysis computed, worth comparing. */
export function boundaryAlternatives(
  boundary: BoundaryResult,
): BoundaryCandidate[] {
  return (boundary.candidates ?? []).filter(
    (candidate) =>
      !sameGeometry(candidate, boundary) &&
      !weakerVehicleOutline(candidate, boundary),
  );
}

/**
 * The boundary after a reviewer chose a computed candidate: a decision by a
 * person, so it counts as confirmed. The vehicles are recounted inside it.
 */
export function adoptedBoundary(
  current: BoundaryResult,
  candidate: BoundaryCandidate,
): BoundaryResult {
  return {
    ...current,
    source: candidate.source,
    role: candidate.role,
    provider: candidate.provider,
    polygon: candidate.polygon,
    areaSqm: candidate.areaSqm,
    confidence: candidate.confidence,
    label: candidate.label,
    evidence: candidate.evidence ?? current.evidence,
    quality: {
      ...(candidate.quality ?? current.quality ?? { reasons: [] }),
      reasons: [
        `chosen manually from the boundary suggestions (${candidate.provider ?? candidate.source})`,
      ],
    } as BoundaryResult["quality"],
    reviewRequired: false,
    confirmedAt: new Date().toISOString(),
  };
}
