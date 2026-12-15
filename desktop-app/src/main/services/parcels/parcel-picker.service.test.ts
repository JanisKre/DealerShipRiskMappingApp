import { describe, expect, it, vi } from "vitest";
import type { ParcelFeature } from "../geodata/alkis-parse";
import type { ParcelLookup } from "../geodata/alkis.service";
import {
  completeAddress,
  labelHasNumber,
  parcelsAround,
  parcelsForAddress,
  type AddressDeps,
} from "./parcel-picker.service";

/** A square plot of about 35 × 55 m with its south-west corner at x/y. */
function plot(
  x: number,
  y: number,
  extra: Partial<ParcelFeature> = {},
): ParcelFeature {
  const s = 5e-4;
  const lon = 8 + x * s;
  const lat = 50 + y * s;
  return {
    ring: [
      [lon, lat],
      [lon + s, lat],
      [lon + s, lat + s],
      [lon, lat + s],
      [lon, lat],
    ],
    areaSqm: 1_950,
    state: "Nordrhein-Westfalen",
    ...extra,
  };
}

function lookup(
  parcels: ParcelFeature[],
  status: ParcelLookup["status"] = "success",
): ParcelLookup {
  return {
    parcels,
    state: parcels[0]?.state ?? null,
    truncated: status === "partial",
    reachable: true,
    containsAnchor: true,
    status,
  };
}

const site = {
  lat: 50.0002,
  lon: 8.0002,
  address: "Kirchstraße 3, 12345 Musterstadt",
};

function deps(over: Partial<AddressDeps> = {}): AddressDeps {
  return {
    fetchParcels: vi.fn(async () =>
      lookup([
        plot(0, 0, { address: "Kirchstraße 3" }),
        plot(1, 0, { address: "Kirchstraße 4" }),
        plot(1, 1, { address: "Kirchstraße 4" }),
        plot(2, 0, { address: "Kirchstraße 5" }),
      ]),
    ),
    fetchBavaria: vi.fn(async () => null),
    houseCoordinate: vi.fn(async () => ({
      lat: 50.0002,
      lon: 8.0007,
      state: "NRW",
    })),
    geocode: vi.fn(async () => []),
    ...over,
  };
}

describe("completeAddress", () => {
  it("adds the site's postcode and town to a bare street and number", () => {
    expect(completeAddress(" Kirchstraße  4 ", site.address)).toBe(
      "Kirchstraße 4, 12345 Musterstadt",
    );
  });

  it("keeps an address that has a postcode of its own", () => {
    expect(completeAddress("Hauptstraße 1, 54321 Anderswo", site.address)).toBe(
      "Hauptstraße 1, 54321 Anderswo",
    );
  });
});

describe("labelHasNumber", () => {
  it("finds the house number in either label order", () => {
    expect(labelHasNumber("102, Schwarzwaldstraße, Frankfurt", "102")).toBe(
      true,
    );
    expect(labelHasNumber("Schwarzwaldstraße 102a, Frankfurt", "102")).toBe(
      true,
    );
    expect(labelHasNumber("Zeithstraße, 53721 Siegburg", "537")).toBe(false);
    expect(labelHasNumber("Zeithstraße, Siegburg", "91")).toBe(false);
  });
});

describe("parcelsForAddress", () => {
  it("takes every parcel that carries the address", async () => {
    const d = deps();
    const result = await parcelsForAddress("Kirchstraße 4", site, d);
    expect(result.status).toBe("found");
    expect(result.matchedBy).toBe("address");
    expect(result.locatedBy).toBe("houseCoordinate");
    expect(result.query).toBe("Kirchstraße 4, 12345 Musterstadt");
    expect(result.parcels.map((p) => p.address)).toEqual([
      "Kirchstraße 4",
      "Kirchstraße 4",
    ]);
    expect(d.geocode).not.toHaveBeenCalled();
  });

  it("falls back to the geocoder and ignores hits far from the site", async () => {
    const d = deps({
      houseCoordinate: vi.fn(async () => null),
      geocode: vi.fn(async () => [
        { label: "Kirchstraße 4, elsewhere", lat: 51, lon: 9 },
        { label: "Kirchstraße 4", lat: 50.0002, lon: 8.0007 },
      ]),
    });
    const result = await parcelsForAddress("Kirchstraße 4", site, d);
    expect(result.status).toBe("found");
    expect(result.locatedBy).toBe("geocoder");
    expect(result.point).toEqual({ lat: 50.0002, lon: 8.0007 });
  });

  it("treats a geocoder hit on the street alone as not found", async () => {
    const d = deps({
      houseCoordinate: vi.fn(async () => null),
      geocode: vi.fn(async () => [
        {
          label: "Kirchstraße, Musterstadt, 12345, Deutschland",
          lat: 50.0002,
          lon: 8.0007,
        },
      ]),
    });
    const result = await parcelsForAddress("Kirchstraße 4", site, d);
    expect(result.status).toBe("notFound");
    expect(d.fetchParcels).not.toHaveBeenCalled();
  });

  it("reports an address that cannot be located near the site", async () => {
    const d = deps({
      houseCoordinate: vi.fn(async () => null),
      geocode: vi.fn(async () => [{ label: "far", lat: 51, lon: 9 }]),
    });
    expect((await parcelsForAddress("Kirchstraße 4", site, d)).status).toBe(
      "notFound",
    );
  });

  it("rejects text without a house number", async () => {
    const d = deps();
    expect((await parcelsForAddress("Kirchstraße", site, d)).status).toBe(
      "invalid",
    );
    expect(d.houseCoordinate).not.toHaveBeenCalled();
  });

  it("takes the parcel at the point where the cadastre has no addresses", async () => {
    const d = deps({
      fetchParcels: vi.fn(async () => lookup([])),
      fetchBavaria: vi.fn(async () => [
        plot(0, 0, { state: "Bayern" }),
        plot(1, 0, { state: "Bayern" }),
      ]),
    });
    const result = await parcelsForAddress("Kirchstraße 4", site, d);
    expect(result.status).toBe("found");
    expect(result.matchedBy).toBe("point");
    expect(result.origin).toBe("parcelMap");
    expect(result.parcels).toHaveLength(1);
  });

  it("does not take a neighbour's parcel at the point", async () => {
    const d = deps({
      fetchParcels: vi.fn(async () =>
        lookup([plot(1, 0, { address: "Kirchstraße 6" })]),
      ),
    });
    expect((await parcelsForAddress("Kirchstraße 4", site, d)).status).toBe(
      "noParcels",
    );
  });

  it("never takes a road parcel", async () => {
    const road = plot(1, 0, {
      address: "Kirchstraße 4",
      landUse: { traffic: 1 },
    });
    road.address = undefined;
    const d = deps({ fetchParcels: vi.fn(async () => lookup([road])) });
    expect((await parcelsForAddress("Kirchstraße 4", site, d)).status).toBe(
      "noParcels",
    );
  });

  it("reads the parcels the editor loaded around the site", async () => {
    const d = deps();
    await parcelsForAddress("Kirchstraße 4", site, d);
    // Not a new box around the address point: that took a minute and more
    // where the state's service was slow.
    expect(d.fetchParcels).toHaveBeenCalledTimes(1);
    expect(d.fetchParcels).toHaveBeenCalledWith(site.lat, site.lon, 250);
  });

  it("looks around the address point when the site's parcels miss it", async () => {
    const fetchParcels = vi.fn(async (_lat: number, lon: number) =>
      lon === site.lon
        ? lookup([plot(0, 0, { address: "Kirchstraße 3" })])
        : lookup([plot(1, 0, { address: "Kirchstraße 4" })]),
    );
    const d = deps({ fetchParcels });
    const result = await parcelsForAddress("Kirchstraße 4", site, d);
    expect(result.status).toBe("found");
    expect(fetchParcels).toHaveBeenLastCalledWith(50.0002, 8.0007, 100);
  });

  it("looks around an address point farther from the site directly", async () => {
    // About 500 m east: beyond the site's parcels.
    const d = deps({
      houseCoordinate: vi.fn(async () => ({
        lat: 50.0002,
        lon: 8.0072,
        state: "NRW",
      })),
    });
    await parcelsForAddress("Kirchstraße 4", site, d);
    expect(d.fetchParcels).toHaveBeenCalledTimes(1);
    expect(d.fetchParcels).toHaveBeenCalledWith(50.0002, 8.0072, 100);
  });

  it("says when the cadastre is unreachable", async () => {
    const d = deps({
      fetchParcels: vi.fn(async () => lookup([], "transientFailure")),
    });
    expect((await parcelsForAddress("Kirchstraße 4", site, d)).status).toBe(
      "unavailable",
    );
  });
});

describe("parcelsAround", () => {
  it("returns the cadastre parcels with a road flag", async () => {
    const road = plot(0, 1, { landUse: { traffic: 1 } });
    const result = await parcelsAround(50, 8, {
      fetchParcels: vi.fn(async () => lookup([plot(0, 0), road], "partial")),
      fetchBavaria: vi.fn(async () => null),
    });
    expect(result.status).toBe("partial");
    expect(result.origin).toBe("cadastre");
    expect(result.parcels.map((p) => p.street)).toEqual([false, true]);
  });

  it("uses the parcel map in Bayern", async () => {
    const result = await parcelsAround(48.1, 11.5, {
      fetchParcels: vi.fn(async () => lookup([], "successEmpty")),
      fetchBavaria: vi.fn(async () => [plot(0, 0, { state: "Bayern" })]),
    });
    expect(result.origin).toBe("parcelMap");
    expect(result.parcels).toHaveLength(1);
  });

  it("prefers the parcel map's parcel at the point to a neighbour's parcels across the border", async () => {
    // A neighbouring state's service answers with its own parcels near the
    // Bavarian border; none of them holds the point.
    const neighbour = {
      ...lookup([plot(3, 3, { state: "Hessen" })]),
      containsAnchor: false,
    };
    const result = await parcelsAround(50.0002, 8.0002, {
      fetchParcels: vi.fn(async () => neighbour),
      fetchBavaria: vi.fn(async () => [plot(0, 0, { state: "Bayern" })]),
    });
    expect(result.origin).toBe("parcelMap");
    expect(result.parcels).toHaveLength(1);
  });

  it("keeps the cadastre parcels when the parcel map has none at the point", async () => {
    const neighbour = {
      ...lookup([plot(3, 3, { state: "Hessen" })]),
      containsAnchor: false,
    };
    const result = await parcelsAround(50.0002, 8.0002, {
      fetchParcels: vi.fn(async () => neighbour),
      fetchBavaria: vi.fn(async () => [plot(5, 5, { state: "Bayern" })]),
    });
    expect(result.origin).toBe("cadastre");
  });

  it("tells an empty answer from an unreachable service", async () => {
    const none = vi.fn(async () => null);
    expect(
      (
        await parcelsAround(50, 8, {
          fetchParcels: vi.fn(async () => lookup([], "successEmpty")),
          fetchBavaria: none,
        })
      ).status,
    ).toBe("empty");
    expect(
      (
        await parcelsAround(50, 8, {
          fetchParcels: vi.fn(async () => {
            throw new Error("offline");
          }),
          fetchBavaria: none,
        })
      ).status,
    ).toBe("unavailable");
  });
});
