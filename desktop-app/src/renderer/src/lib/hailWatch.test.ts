import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { runHailWatch } from "./hailWatch";

const NOW = Date.parse("2026-07-20T12:00:00Z");
const END = Date.parse("2026-07-19T16:00:00Z");
const ring = [11, 48, 11.02, 48, 11.02, 48.02, 11, 48.02, 11, 48];
const cell = (c: string): unknown => ({
  t: END,
  track: 0,
  c,
  d: 55,
  p: [11.01, 48.01],
  b: [11, 48, 11.02, 48.02],
  r: [ring],
});
const site = (id: string, extra: Partial<AnalyzedDealership>): unknown => ({
  id,
  name: id,
  lat: 48.01,
  lon: 11.01,
  insured: true,
  ...extra,
});

function archive(cells: unknown[], maxClass = "hail", syncing = false): void {
  vi.stubGlobal("window", {
    api: {
      hailEventsList: async () => ({
        archiveTo: new Date(NOW).toISOString(),
        syncing,
        events: [
          { id: "radar-1", source: "radar", start: END, end: END, maxClass },
        ],
      }),
      hailEventsGet: async () => ({ cells }),
    },
  });
}

describe("runHailWatch", () => {
  beforeEach(() => {
    useAppStore.setState({
      sessionId: "s",
      sessionSnapshotOf: null,
      analyzing: false,
      saveSession: async () => undefined,
      dealerships: [
        site("reached", {}),
        site("far", { lat: 52 }),
        site("prospect", { insured: false }),
        site("unknown", { insured: undefined }),
      ] as AnalyzedDealership[],
    });
  });
  const cases = (id: string): unknown =>
    useAppStore.getState().dealerships.find((d) => d.id === id)?.dealerCases;

  it("drafts one letter per insured location reached, once per event", async () => {
    archive([cell("hail")]);
    expect(await runHailWatch(NOW)).toBe(1);
    expect(cases("reached")).toMatchObject([
      {
        topic: "hail",
        status: "draft",
        createdBy: "rule",
        event: { id: "radar-1", date: "2026-07-19", hailClass: "hail" },
      },
    ]);
    for (const id of ["far", "prospect", "unknown"])
      expect(cases(id)).toBeUndefined();
    expect(await runHailWatch(NOW)).toBe(0);
  });

  it("does not write because of graupel, old hail or an unfinished sync", async () => {
    archive([cell("mixed")], "mixed");
    expect(await runHailWatch(NOW)).toBe(0);
    archive([cell("mixed")], "hail");
    expect(await runHailWatch(NOW)).toBe(0);
    archive([cell("hail")], "hail", true);
    expect(await runHailWatch(NOW)).toBe(0);
    archive([cell("hail")]);
    expect(await runHailWatch(NOW + 30 * 86_400_000)).toBe(0);
  });

  it("leaves a saved state alone", async () => {
    archive([cell("hail")]);
    useAppStore.setState({ sessionSnapshotOf: "live" });
    expect(await runHailWatch(NOW)).toBe(0);
  });
});
