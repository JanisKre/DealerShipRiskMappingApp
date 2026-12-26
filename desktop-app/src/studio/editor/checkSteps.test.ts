import { describe, expect, it } from "vitest";
import type { CheckOverview, CheckSite } from "@studio/api";
import {
  currentStep,
  leavesQuestions,
  openSite,
  passSites,
} from "./checkSteps";

type Ready = Extract<CheckOverview, { ready: true }>;

const pass = (done: boolean): CheckSite["blind"] => ({
  done,
  sections: done ? 9 : 0,
  points: 0,
});
const site = (
  name: string,
  needs: CheckSite["needs"],
  blind = false,
  search = false,
): CheckSite => ({
  site: name,
  control: needs.includes("blind"),
  needs,
  blind: pass(blind),
  search: pass(search),
  questions: null,
  applied: false,
});
const overview = (
  sites: CheckSite[],
  state: Ready["control"]["state"] = "open",
): Ready => ({
  ready: true,
  rulesApproved: true,
  control: { state },
  sites,
  controlOrder: ["c2", "c1"],
  questions: { total: 0, open: 0 },
});

describe("validation steps", () => {
  it("start with the control sites, in the drawn order", () => {
    const o = overview([
      site("a", ["search"]),
      site("c1", ["blind", "search"]),
      site("c2", ["blind", "search"]),
    ]);
    expect(currentStep(o)).toBe("blind");
    expect(passSites(o, "blind").map((s) => s.site)).toEqual(["c2", "c1"]);
    expect(openSite(o, "blind")).toBe("c2");
  });

  it("go on with the search and end with the questions", () => {
    const done = site("c1", ["blind", "search"], true, true);
    const o = overview([site("a", ["search"]), done], "enough");
    expect(currentStep(o)).toBe("search");
    expect(openSite(o, "search")).toBe("a");
    expect(currentStep(overview([done], "enough"))).toBe("questions");
  });

  it("put the control's questions first when the search looks too weak", () => {
    const o = overview(
      [site("c1", ["blind", "search"], true, true), site("a", ["search"])],
      "confirm",
    );
    expect(currentStep(o)).toBe("questions");
  });

  it("send every site to the control when the search failed", () => {
    const o = overview(
      [site("a", ["blind"]), site("c1", ["blind"], true, true)],
      "blindAll",
    );
    expect(currentStep(o)).toBe("blind");
    expect(passSites(o, "blind").map((s) => s.site)).toEqual(["c1", "a"]);
    expect(openSite(o, "blind")).toBe("a");
    expect(openSite(o, "search")).toBeNull();
  });

  it("leave the questions once the control is decided and a pass is due", () => {
    const control = site("c1", ["blind", "search"], true, true);
    const due = (state: Ready["control"]["state"], open: number): Ready => ({
      ...overview([control, site("a", ["search"])], state),
      questions: { total: 5, open },
    });
    expect(leavesQuestions("confirm", due("confirm", 3))).toBe(false);
    expect(leavesQuestions("confirm", due("enough", 3))).toBe(true);
    expect(leavesQuestions("enough", due("enough", 3))).toBe(false);
    expect(leavesQuestions("enough", due("enough", 0))).toBe(true);
    const finished = { ...due("enough", 0), sites: [control] };
    expect(leavesQuestions("enough", finished)).toBe(false);
  });
});
