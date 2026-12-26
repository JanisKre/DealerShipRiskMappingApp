import type { AnalyzedDealership } from "@shared/types";
import { countedImageDate } from "@shared/risk-math";
import type { DecisionEngine } from "@shared/site-questions";

/** Locations one run started by hand looks at; more wait for the next. */
export const SITE_RUN_MAX = 200;

/**
 * Whether the engine has answered for the image in use. An analysis after
 * the answer that counts on a newer image makes it worth asking again.
 */
function answeredFor(d: AnalyzedDealership, engine: DecisionEngine): boolean {
  const answer = (d.siteAnswers ?? []).find(
    (a) => a.source === "model" && a.engine === engine,
  );
  if (!answer) return false;
  const counted = countedImageDate(d.detection)?.slice(0, 10);
  const looked = answer.imageCapturedAt?.slice(0, 10);
  const analysed = d.history?.findLast((h) => h.kind === "analyzed")?.at;
  return !(
    counted &&
    looked &&
    analysed &&
    counted > looked &&
    analysed > answer.at
  );
}

/**
 * Locations to ask the engine about: analysed ones (they have the image the
 * count was made on) that this engine has not answered yet, highest hail
 * EAL first, so a stopped run has covered the locations that matter most.
 * The whole list: the caller limits it and can say how many are left.
 */
export function siteRunCandidates(
  dealerships: readonly AnalyzedDealership[],
  engine: DecisionEngine,
  /** Locations with open review points: asked first. */
  first: ReadonlySet<string> = new Set(),
): string[] {
  return dealerships
    .filter((d) => d.risk != null && !answeredFor(d, engine))
    .sort(
      (a, b) =>
        Number(first.has(b.id)) - Number(first.has(a.id)) ||
        (b.risk?.eal ?? 0) - (a.risk?.eal ?? 0),
    )
    .map((d) => d.id);
}
