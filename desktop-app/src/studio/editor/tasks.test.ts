import { describe, expect, it } from "vitest";
import type { CheckOverview, CheckSite, PassSummary } from "@studio/api";
import {
  currentTask,
  followingSite,
  isDone,
  minutes,
  openSite,
  SECONDS,
  taskList,
} from "./tasks";

const pass = (
  done: boolean,
  of: number,
  sections = done ? of : 0,
): PassSummary => ({
  done,
  of,
  sections,
  points: 0,
});
const site = (
  name: string,
  blind: boolean,
  search: boolean,
  needs: CheckSite["needs"] = ["blind", "search"],
): CheckSite => ({
  site: name,
  needs,
  blind: pass(blind, needs.includes("search") ? 1 : 9),
  search: pass(search, 6),
  questions: null,
  applied: false,
});
const overview = (
  sites: CheckSite[],
  more: { open?: number; train?: number; sets?: CheckOverview["sets"] } = {},
): CheckOverview => ({
  ready: true,
  rulesApproved: true,
  control: { state: "open" },
  sites,
  questions: { total: 9, open: more.open ?? 0 },
  train: { open: more.train ?? 0, answered: 0 },
  sets: more.sets ?? [],
});
const now = (o: CheckOverview): string | undefined =>
  currentTask(taskList(o))?.key;

describe("the task list", () => {
  it("leads through control, search and questions", () => {
    expect(now(overview([site("a", false, false)]))).toBe("val:blind");
    expect(now(overview([site("a", true, false)]))).toBe("val:search");
    expect(now(overview([site("a", true, true)], { open: 2 }))).toBe(
      "val:questions",
    );
    expect(now(overview([site("a", true, true)]))).toBeUndefined();
  });

  it("keeps the search closed until the control is done everywhere", () => {
    const [, search] = taskList(
      overview([site("a", true, false), site("b", false, false)]),
    );
    expect([search.key, search.waits]).toEqual(["val:search", true]);
  });

  it("goes back to the control when every site is clicked blind", () => {
    const o = overview(
      [site("a", false, true, ["blind"]), site("b", false, true, ["blind"])],
      { open: 3 },
    );
    expect(now(o)).toBe("val:blind");
    const [blind, search, questions] = taskList(o);
    expect([blind.total, blind.open]).toEqual([18, 18]);
    // The search stays closed, because it shows where labels are, and counts as done.
    expect([search.waits, isDone(search)]).toEqual([true, true]);
    expect(isDone(questions)).toBe(false);
  });

  it("counts the sections left of a site begun as a whole", () => {
    const begun = {
      ...site("a", false, true, ["blind"]),
      blind: pass(false, 9, 2),
    };
    const o = overview([begun, site("b", false, true, ["blind"])]);
    const [blind] = taskList(o);
    expect([blind.open, openSite(blind)]).toEqual([16, "a"]);
    expect(blind.seconds).toBe(16 * SECONDS.blind);
    const all = overview([site("a", true, true, ["blind"])], { open: 3 });
    expect(now(all)).toBe("val:questions");
  });

  it("goes on with train questions, then the new test sites and their second look", () => {
    const sets = (first: boolean): CheckOverview["sets"] => [
      {
        name: "new",
        title: "New",
        closed: false,
        blind: [{ site: "T1", ...pass(first, 3) }],
        repeat: [{ site: "T1", ...pass(false, 1) }],
        review: { open: 0, total: 0 },
        minSites: 1,
        enough: first,
        blindClosed: false,
      },
    ];
    const done = [site("a", true, true)];
    expect(now(overview(done, { train: 5, sets: sets(false) }))).toBe("train");
    expect(now(overview(done, { sets: sets(false) }))).toBe("new:blind");
    expect(now(overview(done, { sets: sets(true) }))).toBe("new:repeat");
  });

  it("asks about disputed places once a set was scored, without wanting more clicks", () => {
    const scored = (open: number): CheckOverview =>
      overview([site("a", true, true)], {
        sets: [
          {
            name: "new",
            title: "New",
            closed: true,
            blind: [{ site: "T1", ...pass(false, 3) }],
            repeat: [{ site: "T1", ...pass(false, 1) }],
            review: { open, total: 4 },
            minSites: 1,
            enough: false,
            blindClosed: true,
          },
        ],
      });
    expect(now(scored(3))).toBe("new:review");
    expect(minutes(taskList(scored(3)))).toBe(1);
    expect(now(scored(0))).toBeUndefined();
  });

  it("lets you stop at the smallest number of sites, and closes the rest with the second look", () => {
    const at = (enough: boolean, blindClosed: boolean): CheckOverview =>
      overview([site("a", true, true)], {
        sets: [
          {
            name: "new",
            title: "New",
            closed: false,
            minSites: 1,
            enough,
            blindClosed,
            blind: [
              { site: "T1", ...pass(enough, 2) },
              { site: "T2", ...pass(false, 2) },
            ],
            repeat: [{ site: "T1", ...pass(false, 1) }],
            review: { open: 0, total: 0 },
          },
        ],
      });
    const repeat = (o: CheckOverview): boolean | undefined =>
      taskList(o).find((t) => t.key === "new:repeat")?.waits;
    expect(repeat(at(false, false))).toBe(true);
    // More sites are still offered first; the second look is open to choose.
    expect([now(at(true, false)), repeat(at(true, false))]).toEqual([
      "new:blind",
      false,
    ]);
    expect(taskList(at(true, false))[3].least).toBe(1);
    expect(now(at(true, true))).toBe("new:repeat");
  });

  it("names a faulty set without offering it", () => {
    const o = overview([site("a", true, true)], {
      sets: [{ name: "x", title: "x", error: "tiles missing" }],
    });
    expect(taskList(o).at(-1)).toMatchObject({
      error: "tiles missing",
      open: 0,
    });
    expect(now(o)).toBeUndefined();
  });

  it("works before the validation check is drawn", () => {
    const o: CheckOverview = {
      ready: false,
      sites: 3,
      train: { open: 1, answered: 0 },
      sets: [],
    };
    expect(taskList(o).map((t) => t.key)).toEqual(["train"]);
  });
});

describe("a task", () => {
  it("counts what is left and stays open until the pass is confirmed", () => {
    const half = { ...site("a", true, false), search: pass(false, 6, 4) };
    const seen = { ...site("b", true, false), search: pass(false, 6, 6) };
    const [, search] = taskList(overview([half, seen, site("c", true, false)]));
    expect([search.open, search.total]).toEqual([2 + 1 + 6, 18]);
    expect(minutes([search])).toBe(Math.ceil((9 * SECONDS.search) / 60));
    expect(openSite(search)).toBe("a");
    expect(followingSite(search, "b")).toBe("c");
    expect(followingSite(search, "c")).toBeNull();
  });
});
