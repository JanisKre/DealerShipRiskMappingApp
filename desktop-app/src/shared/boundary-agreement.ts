import { modelValue } from "./site-questions";
import type { AnalyzedDealership } from "./types";

/**
 * How often the AI's stored answer "does the boundary fit?" agreed with what
 * a person then decided, counted from decisions made anyway, without a
 * request. The reviewer has usually read the AI's objection before deciding,
 * so this shows an upper bound, not an accuracy. Until it is measured
 * independently, the AI may not sort or preselect outlines
 * (docs/agentic-workflows.md, "Measured before trusted").
 */
export interface BoundaryAgreement {
  /** Locations with a clear answer and a later decision. */
  compared: number;
  agreed: number;
  /** The AI said it fits, the person changed the outline. */
  missed: number;
  /** The AI said it does not fit, the person confirmed the outline. */
  falseAlarm: number;
}

export function boundaryAgreement(
  dealerships: readonly Pick<AnalyzedDealership, "siteAnswers" | "history">[],
): BoundaryAgreement {
  const out = { compared: 0, agreed: 0, missed: 0, falseAlarm: 0 };
  for (const d of dealerships) {
    const answer = (d.siteAnswers ?? [])
      .filter((a) => a.source === "model" && a.question === "boundaryFits")
      .sort((a, b) => b.at.localeCompare(a.at))[0];
    if (!answer) continue;
    // What it said first: an answer after the objection is a second try.
    const said = answer.earlier?.value ?? modelValue(answer, undefined);
    const at = answer.earlier?.at ?? answer.at;
    if (said !== "yes" && said !== "no") continue;
    const decision = (d.history ?? []).find(
      (h) =>
        h.at > at &&
        (h.kind === "boundaryConfirmed" || h.kind === "boundaryChanged"),
    );
    if (!decision) continue;
    const fits = decision.kind === "boundaryConfirmed";
    out.compared++;
    if (fits === (said === "yes")) out.agreed++;
    else if (fits) out.falseAlarm++;
    else out.missed++;
  }
  return out;
}
