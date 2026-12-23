import { describe, expect, it } from "vitest";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { ringAreaSqm, unprojectPoint, type LonLat } from "./boundary-geometry";
import type { ParcelFeature } from "../geodata/alkis.service";
import { geometryContains, runCascade, type CascadeInput } from "./cascade";

/**
 * Cascade v19 (docs/boundary-model.md, "Cascade v19"): plots cut out of a
 * larger parcel, neighbours enclosed by the lot, kerbside cars, and a larger
 * lot at the dealership's own house number.
 */

const ANCHOR: LonLat = [8.3, 50.1];
const at = (east: number, north: number): LonLat =>
  unprojectPoint([east, north], ANCHOR);

function rect(w: number, s: number, e: number, n: number): LonLat[] {
  return [at(w, s), at(e, s), at(e, n), at(w, n), at(w, s)];
}

function cars(w: number, s: number, e: number, n: number): LonLat[] {
  const points: LonLat[] = [];
  for (let x = w + 2.5; x < e; x += 5)
    for (let y = s + 2.5; y < n; y += 5) points.push(at(x, y));
  return points;
}

function parcel(
  ring: LonLat[],
  extra: Partial<ParcelFeature> = {},
): ParcelFeature {
  const holes = extra.holes ?? [];
  return {
    ring,
    areaSqm:
      ringAreaSqm(ring) - holes.reduce((sum, h) => sum + ringAreaSqm(h), 0),
    state: "Hessen",
    landUse: { commercial: 1 },
    ...extra,
  };
}

function run(
  parcels: ParcelFeature[],
  vehicles: LonLat[],
  extra: Partial<CascadeInput> = {},
): ReturnType<typeof runCascade> {
  return runCascade({
    anchor: ANCHOR,
    vehicles,
    osm: null,
    parcels,
    buildings: [],
    parameters: DEFAULT_RISK_PARAMETERS,
    ...extra,
  });
}

describe("cascade v19: a plot cut out of a larger parcel", () => {
  const lot = rect(-40, -40, 40, 40);
  // The parcel around it comes first in the answer, as in Wiesbaden.
  const around = parcel(rect(-150, -150, 150, 150), {
    holes: [lot],
    landUse: { open: 1 },
  });
  const outcome = run([around, parcel(lot)], cars(-38, -38, 38, 38));

  it("starts on the plot, not on the parcel around it", () => {
    expect(outcome.stage).toBe(1);
    expect(outcome.result!.areaSqm).toBeCloseTo(6_400, -2);
    expect(geometryContains(outcome.result!.polygon, at(0, 100))).toBe(false);
  });
});

describe("cascade v19: a neighbour enclosed by the lot", () => {
  // The dealer's plot runs around the neighbour on three sides and a half.
  const u: LonLat[] = [
    at(-60, -50),
    at(60, -50),
    at(60, 50),
    at(24, 50),
    at(24, -10),
    at(-24, -10),
    at(-24, 50),
    at(-60, 50),
    at(-60, -50),
  ];
  const own = parcel(u, { address: "Musterweg 22" });
  const vehicles = [
    ...cars(-58, -48, 58, -14),
    ...cars(-58, -10, -28, 48),
    ...cars(28, -10, 58, 48),
  ];
  const anchor = at(0, -30);
  const enclosed = (address?: string): ParcelFeature =>
    parcel(rect(-24, -10, 24, 50), address ? { address } : {});

  const joined = (neighbour: ParcelFeature): boolean =>
    geometryContains(
      run([own, neighbour], vehicles, {
        anchor,
        address: "Musterweg 22, 56410 Musterstadt",
      }).result!.polygon,
      at(0, 20),
    );

  it("joins without a house number, not with another one", () => {
    expect(joined(enclosed())).toBe(true);
    expect(joined(enclosed("Musterweg 24"))).toBe(false);
  });
});

describe("cascade v19: kerbside cars are no lot", () => {
  it("declines an outline that loses most of its cars with the street", () => {
    const street = parcel(rect(-200, 5, 200, 20), { landUse: { traffic: 1 } });
    const outcome = run(
      [street],
      [...cars(-60, 6, 60, 19), ...cars(-10, -2, 10, 4)],
    );
    expect(outcome.result?.provider).not.toBe("vehicle-hull");
    expect(outcome.trace.join(" ")).toContain("stand off the street");
  });
});

describe("cascade v19: a larger lot at the dealership's own number", () => {
  const point = parcel(rect(-20, -20, 20, 20), { address: "Musterweg 4" });
  const between = parcel(rect(20, -60, 90, 60), {
    address: "Musterweg 6",
    landUse: { residential: 1 },
  });
  const address = "Musterweg 8-10, 25813 Musterstadt";
  const dealer = parcel(rect(90, -40, 170, 40), {
    address: "Musterweg 8, 10",
  });
  const few = cars(-18, -18, 0, 0);
  const many = cars(92, -38, 168, 38);

  it("is offered first and sends the outline to review", () => {
    const outcome = run([point, between, dealer], [...few, ...many], {
      address,
    });
    expect(geometryContains(outcome.result!.polygon, ANCHOR)).toBe(true);
    expect(outcome.flags).toContain("addressElsewhere");
    expect(outcome.alternatives[0].provider).toBe("alkis-site-address");
    expect(geometryContains(outcome.alternatives[0].polygon, at(130, 0))).toBe(
      true,
    );
  });

  it("is not mentioned when it holds no more than the point's lot", () => {
    const outcome = run(
      [point, between, dealer],
      [...few, ...cars(92, -38, 110, -20)],
      { address },
    );
    expect(outcome.flags).not.toContain("addressElsewhere");
  });
});
