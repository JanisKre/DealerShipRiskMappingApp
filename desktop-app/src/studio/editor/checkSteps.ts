import type { CheckOverview, CheckSite } from "@studio/api";
import type { PassName } from "./site";

export type CheckStep = PassName | "questions";
type Ready = Extract<CheckOverview, { ready: true }>;

/** The sites of a pass in the order to work through them. */
export function passSites(o: Ready, pass: PassName): CheckSite[] {
  if (pass === "search")
    return o.sites.filter((s) => s.needs.includes("search") || s.search.done);
  const rank = (s: CheckSite): number => {
    const i = o.controlOrder.indexOf(s.site);
    return i < 0 ? o.controlOrder.length : i;
  };
  return o.sites
    .filter((s) => s.needs.includes("blind") || s.blind.done)
    .sort((a, b) => rank(a) - rank(b)); // stable: the others keep their order
}

export const openSite = (o: Ready, pass: PassName): string | null =>
  passSites(o, pass).find((s) => s.needs.includes(pass) && !s[pass].done)
    ?.site ?? null;

/**
 * What to do now: the control, then the search, then the questions. When the
 * search looks too weak, the control's questions come first, because their
 * answers decide whether the search goes on at all.
 */
export function currentStep(o: Ready): CheckStep {
  if (openSite(o, "blind")) return "blind";
  if (o.control.state === "confirm") return "questions";
  return openSite(o, "search") ? "search" : "questions";
}

/**
 * Whether an answer ends the questions for now: a pass is due again, and either
 * the control has just been decided or no question is left.
 */
export function leavesQuestions(
  before: Ready["control"]["state"],
  o: Ready,
): boolean {
  if (currentStep(o) === "questions") return false;
  return o.control.state !== before || o.questions.open === 0;
}
