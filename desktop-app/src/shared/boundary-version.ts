/**
 * Version of the boundary engine (the source cascade) whose results the app
 * produces now. A stored result carries the version that made it
 * (`quality.resultVersion`); the detail view offers to recompute results of
 * an older version. The history of versions is in
 * `main/services/boundary/cascade-config.ts`.
 */
export const CASCADE_VERSION = 17;

/**
 * True for an automatic boundary from an older version of the cascade. A
 * boundary a user drew or confirmed is never outdated: a new analysis keeps
 * it anyway.
 */
export function boundaryOutdated(
  boundary:
    | {
        source: string;
        confirmedAt?: string | null;
        quality?: { usedEngine?: string; resultVersion?: number } | null;
      }
    | null
    | undefined,
): boolean {
  if (!boundary || boundary.source === "manual" || boundary.confirmedAt) {
    return false;
  }
  const quality = boundary.quality;
  return (
    quality?.usedEngine === "cascade" &&
    quality.resultVersion != null &&
    quality.resultVersion < CASCADE_VERSION
  );
}
