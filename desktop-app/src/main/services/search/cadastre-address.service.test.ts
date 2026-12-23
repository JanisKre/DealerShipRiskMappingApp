import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetchParcelsNear: vi.fn() }));
vi.mock("../geodata/alkis.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../geodata/alkis.service")>()),
  fetchParcelsNear: mocks.fetchParcelsNear,
}));

import { unprojectPoint, type LonLat } from "../boundary/boundary-geometry";
import { cadastreAddressPoint } from "./cadastre-address.service";

const ORIGIN: LonLat = [8.67, 50.11];
const NEAR = { lat: ORIGIN[1], lon: ORIGIN[0] };
const plot = (east: number, address: string, size = 40): object => {
  const at = (e: number, n: number): LonLat => unprojectPoint([e, n], ORIGIN);
  return {
    ring: [
      at(east, 0),
      at(east + size, 0),
      at(east + size, size),
      at(east, size),
      at(east, 0),
    ],
    areaSqm: size * size,
    state: "Hessen",
    address,
    landUse: { commercial: 1 },
  };
};
const answer = (...parcels: object[]): void => {
  mocks.fetchParcelsNear.mockResolvedValue({ parcels });
};

beforeEach(() => {
  mocks.fetchParcelsNear.mockReset();
});

describe("cadastreAddressPoint", () => {
  it("finds the parcel with the house number down the street", async () => {
    answer(plot(0, "Musterstraße 1"), plot(250, "Musterstraße 41"));
    const place = await cadastreAddressPoint(
      "Musterstr. 41, 60311 Musterstadt",
      NEAR,
    );
    expect(place?.state).toBe("Hessen");
    expect(place!.lon).toBeGreaterThan(unprojectPoint([250, 0], ORIGIN)[0]);
    expect(place!.lon).toBeLessThan(unprojectPoint([290, 0], ORIGIN)[0]);
  });

  it("answers nothing for an unknown number or one in two places", async () => {
    answer(plot(0, "Musterstraße 1"));
    expect(await cadastreAddressPoint("Musterstr. 9", NEAR)).toBeNull();
    answer(plot(-300, "Musterstraße 9"), plot(300, "Musterstraße 9"));
    expect(await cadastreAddressPoint("Musterstr. 9", NEAR)).toBeNull();
  });

  it("asks nothing without a house number and survives a failure", async () => {
    expect(await cadastreAddressPoint("Musterstadt", NEAR)).toBeNull();
    expect(mocks.fetchParcelsNear).not.toHaveBeenCalled();
    mocks.fetchParcelsNear.mockImplementation(() =>
      Promise.reject(new Error("down")),
    );
    expect(await cadastreAddressPoint("Musterstr. 9", NEAR)).toBeNull();
  });
});
