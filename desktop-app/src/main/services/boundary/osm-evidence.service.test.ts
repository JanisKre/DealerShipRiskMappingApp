/**
 * Regression cover for cache poisoning.
 *
 * The shared `cached()` helper stores whatever its fetcher returns. Routing a
 * "could not reach the service" result through it persists that as "this site
 * has no OSM features" for the full week-long TTL — so one rate-limited moment
 * blinds the boundary engine to a site long after the service recovers.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  fetchOverpass: vi.fn(),
}));

vi.mock("../core/cache.service", () => ({
  cacheGet: mocks.cacheGet,
  cacheSet: mocks.cacheSet,
  cached: vi.fn(),
  TTL: { osmVector: 7 * 24 * 60 * 60 * 1000 },
}));
vi.mock("./overpass-client", () => ({ fetchOverpass: mocks.fetchOverpass }));

import {
  fetchOsmEvidence,
  OSM_EVIDENCE_BUDGET_MS,
  osmEvidenceBy,
} from "./osm-evidence.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.cacheGet.mockReturnValue(null);
});

describe("fetchOsmEvidence", () => {
  it("caches a real answer", async () => {
    mocks.fetchOverpass.mockResolvedValue({
      elements: [
        {
          type: "way",
          id: 1,
          tags: { shop: "car" },
          geometry: [
            { lat: 0, lon: 0 },
            { lat: 0, lon: 1 },
            { lat: 1, lon: 1 },
            { lat: 0, lon: 0 },
          ],
        },
      ],
    });
    const evidence = await fetchOsmEvidence(52.5, 13.4);
    expect(evidence?.areas).toHaveLength(1);
    expect(mocks.cacheSet).toHaveBeenCalledTimes(1);
  });

  it("caches an empty answer — 'nothing mapped here' is a real result", async () => {
    mocks.fetchOverpass.mockResolvedValue({ elements: [] });
    const evidence = await fetchOsmEvidence(52.5, 13.4);
    expect(evidence).not.toBeNull();
    expect(evidence!.areas).toHaveLength(0);
    expect(mocks.cacheSet).toHaveBeenCalledTimes(1);
  });

  it("does NOT cache an unreachable service", async () => {
    mocks.fetchOverpass.mockResolvedValue(null);
    expect(await fetchOsmEvidence(52.5, 13.4)).toBeNull();
    expect(mocks.cacheSet).not.toHaveBeenCalled();
  });

  it("retries after an outage instead of serving a cached blank for a week", async () => {
    mocks.fetchOverpass.mockResolvedValueOnce(null);
    expect(await fetchOsmEvidence(52.5, 13.4)).toBeNull();

    mocks.fetchOverpass.mockResolvedValueOnce({
      elements: [
        {
          type: "way",
          id: 2,
          tags: { amenity: "parking" },
          geometry: [
            { lat: 0, lon: 0 },
            { lat: 0, lon: 1 },
            { lat: 1, lon: 1 },
            { lat: 0, lon: 0 },
          ],
        },
      ],
    });
    const second = await fetchOsmEvidence(52.5, 13.4);
    expect(second?.areas).toHaveLength(1);
    expect(mocks.fetchOverpass).toHaveBeenCalledTimes(2);
  });

  it("serves a cache hit without querying", async () => {
    mocks.cacheGet.mockReturnValue({ areas: [], lines: [], addressNodes: [] });
    await fetchOsmEvidence(52.5, 13.4);
    expect(mocks.fetchOverpass).not.toHaveBeenCalled();
  });

  it("shares one Overpass request between concurrent callers for the same point", async () => {
    // `fromOsm` and `fromOsmBuildings` both call this for the same point and
    // run concurrently — without de-duplication, both see the same cache
    // miss and each fires its own Overpass query.
    let resolveFetch!: (value: unknown) => void;
    mocks.fetchOverpass.mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }),
    );

    const first = fetchOsmEvidence(52.5, 13.4);
    const second = fetchOsmEvidence(52.5, 13.4);
    resolveFetch({ elements: [] });

    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(mocks.fetchOverpass).toHaveBeenCalledTimes(1);
    expect(firstResult).toEqual(secondResult);
  });

  it("allows a fresh request once the in-flight one has settled", async () => {
    mocks.fetchOverpass.mockResolvedValueOnce({ elements: [] });
    await fetchOsmEvidence(52.5, 13.4);

    mocks.cacheGet.mockReturnValueOnce(null); // simulate a fresh cache miss
    mocks.fetchOverpass.mockResolvedValueOnce({ elements: [] });
    await fetchOsmEvidence(52.5, 13.4);

    expect(mocks.fetchOverpass).toHaveBeenCalledTimes(2);
  });

  it("keys the cache by rounded coordinates and radius", async () => {
    mocks.fetchOverpass.mockResolvedValue({ elements: [] });
    await fetchOsmEvidence(52.5, 13.4, 300);
    expect(mocks.cacheSet.mock.calls[0][0]).toBe(
      "osm-evidence:v2:300:52.50000,13.40000",
    );
  });
});

describe("osmEvidenceBy", () => {
  it("bounds the background request by the evidence budget", async () => {
    mocks.fetchOverpass.mockResolvedValue({ elements: [] });
    await fetchOsmEvidence(52.5, 13.4);
    expect(mocks.fetchOverpass).toHaveBeenCalledWith(expect.any(String), {
      budgetMs: OSM_EVIDENCE_BUDGET_MS,
    });
  });

  it("stops waiting at the deadline and lets the request finish later", async () => {
    vi.useFakeTimers();
    try {
      let answer!: (value: { elements: [] }) => void;
      mocks.fetchOverpass.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      const lookup = osmEvidenceBy(52.5, 13.4, Date.now() + 6_000);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(await lookup).toEqual({ evidence: null, status: "pending" });

      // A second consumer joins the same request instead of starting one.
      const later = osmEvidenceBy(52.5, 13.4);
      answer({ elements: [] });
      expect((await later).status).toBe("answered");
      expect(mocks.fetchOverpass).toHaveBeenCalledTimes(1);
      expect(mocks.cacheSet).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("serves a cached answer even after the deadline", async () => {
    mocks.cacheGet.mockReturnValue({ areas: [], lines: [], addressNodes: [] });
    const lookup = await osmEvidenceBy(52.5, 13.4, Date.now() - 1_000);
    expect(lookup.status).toBe("answered");
    expect(mocks.fetchOverpass).not.toHaveBeenCalled();
  });

  it("reports an unreachable Overpass rather than a pending one", async () => {
    mocks.fetchOverpass.mockResolvedValue(null);
    expect(await osmEvidenceBy(52.5, 13.4, Date.now() + 6_000)).toEqual({
      evidence: null,
      status: "unreachable",
    });
  });
});
