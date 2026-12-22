import { readFileSync } from "fs";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { scoreSite, type RecomputeDeps } from "@shared/recompute-site";
import { createReplayApi } from "./replay";

/** The bridge, loosely typed: the tests call it with made-up recordings. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseApi = Record<string, (...args: any[]) => any>;
const replay = async (language: "en" | "de" | "fr"): Promise<LooseApi> =>
  (await createReplayApi({ language })) as unknown as LooseApi;

const site = (
  id: string,
  name: string,
  lat: number,
  lon: number,
): Record<string, unknown> => ({
  id,
  name,
  address: `${name} street 1`,
  lat,
  lon,
  insured: true,
});

const SESSION = {
  id: "s1",
  name: "sample",
  createdAt: "2026-12-14T00:00:00.000Z",
  updatedAt: "2026-12-14T00:00:00.000Z",
  dealerships: [site("a", "Alpha", 50.8, 7.2), site("b", "Beta", 52.5, 13.2)],
};

const RECORDING = [
  { m: "getSettings", a: [], r: { language: "de", boundaryEngine: "cascade" } },
  {
    m: "listSessions",
    a: [],
    r: [{ id: "s1", name: "sample", updatedAt: SESSION.updatedAt }],
  },
  { m: "loadSession", a: ["s1"], r: SESSION },
  { m: "selectImagery", a: [50.8, 7.2, 18], r: { chosen: "nrw" } },
  { m: "selectImagery", a: [52.5, 13.2, 18], r: { chosen: "berlin" } },
  { m: "selectImagery", a: [50.08, 8.65, 18], r: { chosen: "hessen" } },
  { m: "selectImagery", a: [50.8, 7.2, 15], r: { chosen: "nrw" } },
  { m: "hailHistory", a: [50.8, 7.2], e: "Service unavailable" },
  { m: "hailZoneOverlay", a: [], f: "big.json" },
];

function stubFetch(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      json: async () =>
        url.endsWith("recording.json")
          ? RECORDING
          : { areas: [{ postcode: "01067" }] },
    })),
  );
}

describe("createReplayApi", () => {
  beforeEach(() => {
    stubFetch();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("answers a recorded call, the closest call, and a recorded error", async () => {
    const api = await replay("en");
    expect(await api.selectImagery(50.8, 7.2, 18)).toEqual({ chosen: "nrw" });
    // A map view a little to the side of the Berlin one.
    expect(await api.selectImagery(52.51, 13.19, 17)).toEqual({
      chosen: "berlin",
    });
    // A site seen at another zoom than recorded keeps its own imagery,
    // although another site was recorded at that very zoom.
    expect(await api.selectImagery(50.08, 8.65, 15)).toEqual({
      chosen: "hessen",
    });
    await expect(api.hailHistory(50.8, 7.2)).rejects.toThrow(
      "Service unavailable",
    );
  });

  it("loads a large answer only when it is asked for", async () => {
    const api = await replay("en");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await api.hailZoneOverlay()).toEqual({
      areas: [{ postcode: "01067" }],
    });
    expect(fetch).toHaveBeenLastCalledWith("/answers/big.json");
  });

  it("starts in the visitor's language and keeps settings in memory", async () => {
    const api = await replay("fr");
    expect((await api.getSettings()).language).toBe("fr");
    await api.setSettings({ language: "de" });
    expect((await api.getSettings()).language).toBe("de");
  });

  it("saves portfolios in memory and refuses changes on a stale revision", async () => {
    const api = await replay("en");
    const loaded = (await api.loadSession("s1"))!;
    const saved = await api.saveSession({ ...loaded, name: "renamed" });
    expect(saved).toEqual({ ok: true, revision: 2 });
    const { dealerships: _sites, ...meta } = loaded;
    const stale = await api.saveSessionChanges({
      session: meta,
      baseRevision: 1,
      order: ["a"],
      upserts: [],
      removed: ["b"],
    });
    expect(stale).toEqual({ ok: false });
    const fresh = await api.saveSessionChanges({
      session: meta,
      baseRevision: 2,
      order: ["a"],
      upserts: [],
      removed: ["b"],
    });
    expect(fresh).toEqual({ ok: true, revision: 3 });
    expect(
      (await api.loadSession("s1"))!.dealerships.map(
        (d: { id: string }) => d.id,
      ),
    ).toEqual(["a"]);
  });

  it("replays an analysis with the recorded site and fails other addresses", async () => {
    const api = await replay("en");
    const events: unknown[] = [];
    api.onAnalysisJobEvent((event: unknown) => events.push(event));
    const job = await api.startAnalysisJob({
      sessionId: "s2",
      inputs: [
        {
          id: "n1",
          name: "Alpha GmbH",
          address: "x",
          lat: 50.8001,
          lon: 7.2001,
        },
        { id: "n2", name: "Elsewhere", address: "y", lat: 48.1, lon: 11.5 },
      ],
      parameters: {} as never,
    });
    expect(job.total).toBe(2);
    await vi.runAllTimersAsync();
    const outcomes = events.flatMap((e) => {
      const outcome = (
        e as {
          outcome?: { id: string; status: string; result?: { name: string } };
        }
      ).outcome;
      return outcome ? [outcome] : [];
    });
    expect(outcomes.map((o) => [o.id, o.status])).toEqual([
      ["n1", "done"],
      ["n2", "failed"],
    ]);
    expect(outcomes[0].result?.name).toBe("Alpha GmbH");
    expect((events.at(-1) as { job: { state: string } }).job.state).toBe(
      "done",
    );
    const attached = await api.attachAnalysisJob("s2");
    expect(attached.outcomes).toHaveLength(2);
    await api.acknowledgeAnalysisJob(job.jobId, ["n1", "n2"]);
    expect((await api.attachAnalysisJob("s2")).outcomes).toHaveLength(0);
  });

  it("refuses what needs the computer, and ends streams with an error", async () => {
    const api = await replay("de");
    await expect(api.exportReport({} as never)).rejects.toThrow("Web-Demo");
    const chunks: unknown[] = [];
    api.llmStream({} as never, (chunk: unknown) => chunks.push(chunk));
    await vi.runAllTimersAsync();
    expect(chunks).toEqual([
      { type: "error", message: expect.stringContaining("Web-Demo") },
    ]);
  });
});

/** As the window binds it (renderer/src/store/app/recompute.ts). */
const scoreWith =
  (api: Window["api"]): RecomputeDeps["score"] =>
  (inputs, parameters) =>
    api.scoreRisk(
      inputs.lat,
      inputs.lon,
      inputs.assetValue,
      inputs.detection,
      inputs.boundary,
      parameters,
      inputs.natCat,
      inputs.hailZone,
      inputs.hailPostalCode,
    );

describe("scoring in the shipped demo", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("scores each sample site as recorded, and follows a corrected count", async () => {
    const recording = JSON.parse(
      readFileSync(join(__dirname, "public/recording.json"), "utf8"),
    ) as Array<{ m: string; r?: unknown }>;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ json: async () => recording })),
    );
    const api = await createReplayApi({ language: "en" });
    const [{ id }] = await api.listSessions();
    const session = (await api.loadSession(id))!;
    expect(session.dealerships).toHaveLength(3);
    for (const site of session.dealerships) {
      const parameters = session.parameters ?? DEFAULT_RISK_PARAMETERS;
      const deps = { score: scoreWith(api) };
      const same = await scoreSite(site, parameters, deps);
      expect(same.eal).toBeCloseTo(site.risk!.eal, 0);
      const doubled = await scoreSite(site, parameters, deps, {
        detection: {
          ...site.detection!,
          manualVehicleCount: 2 * site.detection!.vehicleCount,
        },
      });
      expect(doubled.eal).toBeCloseTo(2 * same.eal, 0);
    }
  });
});
