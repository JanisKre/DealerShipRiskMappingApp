import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  cache: new Map<string, unknown>(),
}));
vi.mock("../core/http.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/http.service")>()),
  fetchWithResilience: mocks.fetch,
}));
vi.mock("../core/cache.service", () => ({
  cacheGet: (key: string) => mocks.cache.get(key) ?? null,
  cacheSet: (key: string, value: unknown) => {
    mocks.cache.set(key, value);
  },
  TTL: { cadastre: 1 },
}));

import {
  fetchParcelsNear,
  resetAlkisCircuits,
  statesForPoint,
} from "./alkis.service";

/**
 * Petershagen lies in NRW, inside the rough box of Niedersachsen too: both
 * cadastre services are candidates, Niedersachsen first.
 */
const POINT = { lat: 52.3782, lon: 9.0026 };

const ok = (body: string): Response => new Response(body);

/** A square parcel of about 2a × 2a degrees around a centre. */
function parcel(lat: number, lon: number, half = 0.0003): string {
  const ring = [
    [lat - half, lon - half],
    [lat - half, lon + half],
    [lat + half, lon + half],
    [lat + half, lon - half],
    [lat - half, lon - half],
  ]
    .map((pair) => pair.join(" "))
    .join(" ");
  return `<wfs:member><Flurstueck><geometrie><gml:Polygon><gml:exterior><gml:LinearRing><gml:posList>${ring}</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></geometrie></Flurstueck></wfs:member>`;
}

function collection(...members: string[]): string {
  return `<wfs:FeatureCollection numberMatched="${members.length}" numberReturned="${members.length}">${members.join("")}</wfs:FeatureCollection>`;
}

const isNiedersachsen = (url: string): boolean =>
  url.includes("niedersachsen.de");
const isSections = (url: string): boolean => url.includes("NutzungFlurstueck");

/** Answers per state; the land-use sections layer is empty everywhere. */
function serve(answers: {
  niedersachsen: () => Promise<Response>;
  nrw: () => Promise<Response>;
}): void {
  mocks.fetch.mockImplementation((url: string) => {
    if (isSections(url) && !isNiedersachsen(url)) {
      return Promise.resolve(ok(collection()));
    }
    return isNiedersachsen(url) ? answers.niedersachsen() : answers.nrw();
  });
}

describe("fetchParcelsNear with several candidate states", () => {
  beforeEach(() => {
    mocks.fetch.mockReset();
    mocks.cache.clear();
    resetAlkisCircuits();
  });

  it("has two candidate states at the test point, Niedersachsen first", () => {
    expect(statesForPoint(POINT.lat, POINT.lon)).toEqual([
      "Niedersachsen",
      "NRW",
    ]);
  });

  it("does not wait for a neighbouring state's service that hangs", async () => {
    serve({
      // Down: neither the service nor its fallback ever answers.
      niedersachsen: () => new Promise<Response>(() => {}),
      nrw: () => Promise.resolve(ok(collection(parcel(POINT.lat, POINT.lon)))),
    });
    const lookup = await fetchParcelsNear(POINT.lat, POINT.lon, 100);
    expect(lookup.state).toBe("NRW");
    expect(lookup.status).toBe("success");
    expect(lookup.containsAnchor).toBe(true);
    expect(lookup.parcels).toHaveLength(1);
  });

  it("takes the state that holds the point over an earlier one with parcels nearby", async () => {
    serve({
      niedersachsen: () =>
        Promise.resolve(ok(collection(parcel(POINT.lat + 0.001, POINT.lon)))),
      nrw: () => Promise.resolve(ok(collection(parcel(POINT.lat, POINT.lon)))),
    });
    const lookup = await fetchParcelsNear(POINT.lat, POINT.lon, 100);
    expect(lookup.state).toBe("NRW");
    expect(lookup.containsAnchor).toBe(true);
  });

  it("takes the first state with parcels when none holds the point, whichever answers first", async () => {
    serve({
      // The earlier state answers last.
      niedersachsen: () =>
        new Promise<Response>((resolve) =>
          setTimeout(
            resolve,
            10,
            ok(collection(parcel(POINT.lat + 0.001, POINT.lon))),
          ),
        ),
      nrw: () =>
        Promise.resolve(ok(collection(parcel(POINT.lat - 0.001, POINT.lon)))),
    });
    const lookup = await fetchParcelsNear(POINT.lat, POINT.lon, 100);
    expect(lookup.state).toBe("Niedersachsen");
    expect(lookup.containsAnchor).toBe(false);
  });

  it("answers from the cache without a request when it holds the point's parcel", async () => {
    serve({
      niedersachsen: () => Promise.resolve(ok(collection())),
      nrw: () => Promise.resolve(ok(collection(parcel(POINT.lat, POINT.lon)))),
    });
    await fetchParcelsNear(POINT.lat, POINT.lon, 100);
    mocks.fetch.mockClear();
    // Niedersachsen's empty answer is cached too; even without it the
    // cached NRW answer holds the point.
    mocks.cache.delete(
      [...mocks.cache.keys()].find((key) => key.includes("Niedersachsen"))!,
    );
    const lookup = await fetchParcelsNear(POINT.lat, POINT.lon, 100);
    expect(lookup.state).toBe("NRW");
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("answers from the cache while the state's circuit breaker is open", async () => {
    serve({
      niedersachsen: () => Promise.resolve(ok(collection())),
      nrw: () => Promise.resolve(ok(collection(parcel(POINT.lat, POINT.lon)))),
    });
    await fetchParcelsNear(POINT.lat, POINT.lon, 100);
    // Both services go down; three other sites trip their circuits.
    mocks.fetch.mockResolvedValue({
      ok: false,
      status: 503,
      text: () => Promise.resolve(""),
    } as Response);
    for (let i = 1; i <= 3; i += 1) {
      const failed = await fetchParcelsNear(
        POINT.lat + i * 0.01,
        POINT.lon,
        100,
      );
      expect(failed.status).toBe("transientFailure");
    }
    mocks.fetch.mockClear();
    const uncached = await fetchParcelsNear(POINT.lat + 0.05, POINT.lon, 100);
    expect(uncached.status).toBe("transientFailure");
    // The circuits are open: nobody is asked.
    expect(mocks.fetch).not.toHaveBeenCalled();
    // The point's parcels are still in the cache.
    const lookup = await fetchParcelsNear(POINT.lat, POINT.lon, 100);
    expect(lookup.state).toBe("NRW");
    expect(lookup.containsAnchor).toBe(true);
    expect(lookup.parcels).toHaveLength(1);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("reports an empty answer only when every candidate state says so", async () => {
    serve({
      niedersachsen: () => Promise.resolve(ok(collection())),
      nrw: () => Promise.resolve(ok(collection())),
    });
    const lookup = await fetchParcelsNear(POINT.lat, POINT.lon, 100);
    expect(lookup.status).toBe("successEmpty");
    expect(lookup.reachable).toBe(true);
  });

  it("reports a failure, not an empty answer, when one state fails and the other is empty", async () => {
    serve({
      niedersachsen: () => Promise.reject(new Error("timeout")),
      nrw: () => Promise.resolve(ok(collection())),
    });
    const lookup = await fetchParcelsNear(POINT.lat, POINT.lon, 100);
    expect(lookup.status).toBe("transientFailure");
    expect(lookup.reachable).toBe(true);
    // The failure is not remembered as "no parcels here".
    expect(
      [...mocks.cache.keys()].some((key) => key.includes("Niedersachsen")),
    ).toBe(false);
  });

  it("asks each cadastre service once: a timed-out request is not repeated", async () => {
    serve({
      niedersachsen: () => Promise.resolve(ok(collection())),
      nrw: () => Promise.resolve(ok(collection(parcel(POINT.lat, POINT.lon)))),
    });
    await fetchParcelsNear(POINT.lat, POINT.lon, 100);
    expect(mocks.fetch).toHaveBeenCalled();
    for (const call of mocks.fetch.mock.calls) {
      expect(call[2]).toEqual({ retryTimeouts: false });
    }
  });

  it("reports a transient failure when every state fails", async () => {
    mocks.fetch.mockRejectedValue(new Error("timeout"));
    const lookup = await fetchParcelsNear(POINT.lat, POINT.lon, 100);
    expect(lookup.status).toBe("transientFailure");
    expect(lookup.reachable).toBe(false);
    expect(mocks.cache.size).toBe(0);
  });
});
