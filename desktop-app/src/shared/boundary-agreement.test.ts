import { describe, expect, it } from "vitest";
import { boundaryAgreement } from "./boundary-agreement";
import type { SiteAnswer } from "./site-questions";
import type { AnalyzedDealership } from "./types";

const said = (value: "yes" | "no", at: string): SiteAnswer => ({
  question: "boundaryFits",
  value,
  source: "model",
  at,
  model: "m",
});
const decided = (
  kind: "boundaryConfirmed" | "boundaryChanged",
  at = "2026-12-05T00:00:00Z",
): AnalyzedDealership["history"] => [{ at, kind }];

describe("boundaryAgreement", () => {
  it("compares the AI's answer with the decision that followed it", () => {
    const at = "2026-12-01T00:00:00Z";
    expect(
      boundaryAgreement([
        {
          siteAnswers: [said("yes", at)],
          history: decided("boundaryConfirmed"),
        },
        { siteAnswers: [said("no", at)], history: decided("boundaryChanged") },
        { siteAnswers: [said("yes", at)], history: decided("boundaryChanged") },
        {
          siteAnswers: [said("no", at)],
          history: decided("boundaryConfirmed"),
        },
        // Decided before it answered, or not at all: no comparison.
        {
          siteAnswers: [said("no", at)],
          history: decided("boundaryChanged", "2026-11-01T00:00:00Z"),
        },
        { siteAnswers: [said("no", at)] },
        { history: decided("boundaryConfirmed") },
      ]),
    ).toEqual({ compared: 4, agreed: 2, missed: 1, falseAlarm: 1 });
  });

  it("counts what it said first, not a second try", () => {
    const again: SiteAnswer = {
      ...said("yes", "2026-12-03T00:00:00Z"),
      earlier: { value: "no", at: "2026-12-01T00:00:00Z" },
    };
    expect(
      boundaryAgreement([
        { siteAnswers: [again], history: decided("boundaryConfirmed") },
      ]),
    ).toMatchObject({ falseAlarm: 1 });
  });
});
