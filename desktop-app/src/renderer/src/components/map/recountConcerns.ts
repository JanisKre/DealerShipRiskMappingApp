import {
  DETECTION_MAX_RESOLUTION_M,
  type ImageryCandidate,
} from "@shared/imagery-sources";

/** Something about an image that can make a new count worse than the stored one. */
export type RecountConcern = "older" | "coarse" | "undated";

/** Years from one capture date to another (negative: older). */
function yearsBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / (365.25 * 24 * 3600 * 1000);
}

/**
 * Why a count on `target` may be worse than the stored one, made on
 * `counted`: a capture more than half a year older, an image coarser than
 * the detector reads well, or no capture date at all. Empty when the new
 * image is at least as good; the user is asked first otherwise.
 */
export function recountConcerns(
  target: ImageryCandidate,
  counted: ImageryCandidate | null,
): RecountConcern[] {
  const concerns: RecountConcern[] = [];
  if (!target.capturedAt) concerns.push("undated");
  else if (
    counted?.capturedAt &&
    yearsBetween(counted.capturedAt, target.capturedAt) < -0.5
  )
    concerns.push("older");
  if (
    target.resolutionM != null &&
    target.resolutionM > DETECTION_MAX_RESOLUTION_M
  )
    concerns.push("coarse");
  return concerns;
}
