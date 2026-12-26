import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DealershipInput } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import {
  findPlace,
  isNamedHit,
  startLocateRun,
  stopLocateRun,
  useLocateRunStore,
  type PlaceHit,
} from "./locateRun";

const row = (extra: Partial<DealershipInput> = {}): DealershipInput => ({
  id: "r1",
  name: "Autohaus Musterfink GmbH",
  address: "Hauptstr. 5, 70173 Stuttgart",
  ...extra,
});
const NOT_FOUND =
  'GEOCODE_NOT_FOUND {"address":"x"}: Address could not be resolved: x';

function finder(
  known: Record<string, string>,
): (query: string) => Promise<PlaceHit[]> {
  return async (query) =>
    known[query] ? [{ label: known[query], lat: 48.7, lon: 9.1 }] : [];
}

describe("findPlace", () => {
  it("repairs the spelling first and marks a certain hit as exact", async () => {
    const found = await findPlace(
      row(),
      finder({
        "Hauptstraße 5, 70173 Stuttgart":
          "5, Hauptstraße, 70173 Stuttgart, Deutschland",
      }),
    );
    expect(found).toEqual({
      how: "rules",
      change: {
        kind: "address",
        address: "Hauptstraße 5, 70173 Stuttgart",
        lat: 48.7,
        lon: 9.1,
        exact: true,
      },
    });
  });

  it("then looks for the business by name in its town, never as certain", async () => {
    const found = await findPlace(
      row(),
      finder({
        "Autohaus Musterfink GmbH, 70173 Stuttgart":
          "Autohaus Musterfink, 9, Neue Straße, 70173 Stuttgart, Deutschland",
      }),
    );
    expect(found).toMatchObject({ how: "name", change: { exact: false } });
  });

  it("does not take another business or another town", () => {
    expect(isNamedHit(row(), "Autohaus Anders, 70173 Stuttgart")).toBe(false);
    expect(isNamedHit(row(), "Autohaus Musterfink, 80331 München")).toBe(false);
    // A name that says nothing identifies nobody.
    expect(
      isNamedHit(row({ name: "Autohaus GmbH" }), "Autohaus, 70173 Stuttgart"),
    ).toBe(false);
  });
});

describe("startLocateRun", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {
      api: {
        saveSession: vi.fn(),
        saveSessionChanges: vi.fn(async () => ({ ok: false })),
      },
    });
    useAppStore.setState({
      dealerships: [],
      runs: [],
      proposals: [],
      pendingAnalysis: [row(), row({ id: "r2", address: "Nirgendweg 1, Ort" })],
      analysisErrors: { r1: NOT_FOUND, r2: NOT_FOUND },
    });
  });

  it("makes proposals, changes no row and keeps the run", async () => {
    const found = await startLocateRun(
      undefined,
      finder({
        "Hauptstraße 5, 70173 Stuttgart":
          "5, Hauptstraße, 70173 Stuttgart, Deutschland",
      }),
    );
    expect(found).toBe(1);
    const s = useAppStore.getState();
    expect(s.pendingAnalysis[0].lat).toBeUndefined();
    expect(s.proposals).toMatchObject([
      { siteId: "r1", source: "rule", status: "open", runId: s.runs[0].id },
    ]);
    expect(s.runs[0]).toMatchObject({
      kind: "locate",
      status: "finished",
      done: 2,
      total: 2,
      usage: { requests: 0 },
    });
    // A second search leaves the row with a proposal alone.
    const asked: string[] = [];
    await startLocateRun(undefined, async (query) => {
      asked.push(query);
      return [];
    });
    expect(asked.some((q) => q.includes("Hauptstraße 5"))).toBe(false);
  });

  it("searches only the rows of a goal", async () => {
    const names: string[] = [];
    await startLocateRun(
      undefined,
      async (query) => {
        names.push(query);
        return [];
      },
      ["r2"],
    );
    expect(names.some((q) => q.includes("Hauptstr"))).toBe(false);
    expect(useAppStore.getState().runs[0]).toMatchObject({ total: 1 });
  });

  it("pauses when stopped, and one failed search does not end the others", async () => {
    let calls = 0;
    await startLocateRun(undefined, async () => {
      calls++;
      if (calls === 1) throw new Error("offline");
      return [];
    });
    expect(useAppStore.getState().runs[0]).toMatchObject({
      status: "finished",
      result: { failed: 1 },
    });

    const run = startLocateRun(undefined, async () => {
      stopLocateRun();
      return [];
    });
    await run;
    const paused = useAppStore.getState().runs[1];
    expect(paused).toMatchObject({ status: "paused", done: 1 });
    expect(useLocateRunStore.getState().running).toBe(false);
  });
});
