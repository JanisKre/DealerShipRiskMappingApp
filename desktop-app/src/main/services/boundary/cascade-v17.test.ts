import { describe, expect, it } from "vitest";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { ringAreaSqm, unprojectPoint, type LonLat } from "./boundary-geometry";
import type { ParcelFeature } from "../geodata/alkis.service";
import {
  ADDRESS_SITE_LIMITS,
  ARCHIVE_LIMITS,
  geometryContains,
  runCascade,
  type CascadeInput,
} from "./cascade";

/**
 * Cascade v17 (docs/boundary-model.md, "Cascade v17"): the second start at
 * the dealership's address, and parcels of further addresses a user added
 * in the editor. Modelled on a directory site in Rheinland-Pfalz, where the
 * point lies on the plot opposite the dealer's: another house number, a
 * few cars at its kerb, the dealer's yard across the road.
 */

const ANCHOR: LonLat = [7.3, 49.7];

function at(east: number, north: number): LonLat {
  return unprojectPoint([east, north], ANCHOR);
}

function rect(
  west: number,
  south: number,
  east: number,
  north: number,
): LonLat[] {
  const points = [
    at(west, south),
    at(east, south),
    at(east, north),
    at(west, north),
  ];
  points.push(points[0]);
  return points;
}

function cars(
  west: number,
  south: number,
  east: number,
  north: number,
  step = 5,
): LonLat[] {
  const points: LonLat[] = [];
  for (let x = west + step / 2; x < east; x += step) {
    for (let y = south + step / 2; y < north; y += step) points.push(at(x, y));
  }
  return points;
}

function parcel(
  points: LonLat[],
  extra: Partial<ParcelFeature> = {},
): ParcelFeature {
  return {
    ring: points,
    areaSqm: ringAreaSqm(points),
    state: "Rheinland-Pfalz",
    landUse: { commercial: 1 },
    ...extra,
  };
}

/** The plot the point lies on: another house number, a row of cars. */
const opposite = parcel(rect(-30, -40, 30, 10), {
  address: "Zur Rothheck 12",
});
/** The road between the two plots, 12 m wide. */
const road = parcel(rect(-200, 10, 200, 22), { landUse: { traffic: 1 } });
/** The dealer's plot across the road, with the dealership's address. */
const dealer = parcel(rect(-50, 22, 50, 102), { address: "Zur Rothheck 3" });

const ADDRESS = "Autohaus Beispiel, Zur Rothheck 3, 55743 Idar-Oberstein";

function input(
  vehicles: LonLat[],
  extra: Partial<CascadeInput> = {},
): CascadeInput {
  return {
    anchor: ANCHOR,
    address: ADDRESS,
    vehicles,
    osm: null,
    parcels: [opposite, road, dealer],
    buildings: [],
    parameters: DEFAULT_RISK_PARAMETERS,
    ...extra,
  };
}

describe("cascade v17: the dealership's address across the road", () => {
  const kerb = cars(-28, -6, 28, 6);
  const yard = cars(-48, 30, 48, 100);

  it("starts at the address when its lot is clearly the larger", () => {
    expect(yard.length).toBeGreaterThan(
      ADDRESS_SITE_LIMITS.lotRatio * kerb.length,
    );
    const outcome = runCascade(input([...kerb, ...yard]));
    expect(outcome.stage).toBe(1);
    expect(outcome.result).not.toBeNull();
    expect(geometryContains(outcome.result!.polygon, at(0, 60))).toBe(true);
    expect(geometryContains(outcome.result!.polygon, ANCHOR)).toBe(false);
    // The point's own site stays one click away, and a reviewer decides.
    expect(outcome.alternatives.map((a) => a.label)).toContain(
      "Parcels at the point",
    );
    expect(outcome.flags).toContain("anchorOffLot");
    expect(outcome.trace.join(" ")).toContain("another house number");
    expect(outcome.anchor).toBeDefined();
  });

  it("keeps the point's site when the address lot is not clearly larger", () => {
    const few = cars(-20, 40, 20, 50);
    expect(few.length).toBeLessThan(ADDRESS_SITE_LIMITS.lotRatio * kerb.length);
    const outcome = runCascade(input([...kerb, ...few]));
    expect(outcome.result).not.toBeNull();
    expect(geometryContains(outcome.result!.polygon, ANCHOR)).toBe(true);
    expect(outcome.trace.join(" ")).not.toContain("another house number");
  });

  it("keeps the point's site when the address is beyond the reach", () => {
    const far = parcel(
      rect(-50, 22 + ADDRESS_SITE_LIMITS.reachM + 20, 50, 160),
      {
        address: "Zur Rothheck 3",
      },
    );
    const farYard = cars(-48, 22 + ADDRESS_SITE_LIMITS.reachM + 25, 48, 158);
    const outcome = runCascade({
      ...input([...kerb, ...farYard]),
      parcels: [opposite, road, far],
    });
    expect(outcome.result).not.toBeNull();
    expect(geometryContains(outcome.result!.polygon, ANCHOR)).toBe(true);
  });

  it("does nothing when the point's parcel carries the address", () => {
    const outcome = runCascade(
      input([...kerb, ...yard], {
        address: "Autohaus Beispiel, Zur Rothheck 12, 55743 Idar-Oberstein",
      }),
    );
    expect(outcome.result).not.toBeNull();
    expect(geometryContains(outcome.result!.polygon, ANCHOR)).toBe(true);
    expect(outcome.trace.join(" ")).not.toContain("another house number");
  });
});

describe("cascade v17: further addresses confirmed in the editor", () => {
  /** The dealer's yard at the point, with the address. */
  const own = parcel(rect(-40, -40, 40, 40), { address: "Hauptstraße 5" });
  /**
   * A plot behind it under another number, empty on the image: the model
   * leaves it out, a user added its address to the site.
   */
  const behind = parcel(rect(40, -40, 100, 40), { address: "Nebenweg 2" });
  const site = (extra: Partial<CascadeInput> = {}): CascadeInput => ({
    anchor: ANCHOR,
    address: "Autohaus Beispiel, Hauptstraße 5, 55743 Idar-Oberstein",
    vehicles: cars(-38, -38, 38, 38),
    osm: null,
    parcels: [own, behind],
    buildings: [],
    parameters: DEFAULT_RISK_PARAMETERS,
    ...extra,
  });

  it("leaves the plot out without the confirmed address", () => {
    const outcome = runCascade(site());
    expect(outcome.result).not.toBeNull();
    expect(geometryContains(outcome.result!.polygon, at(70, 0))).toBe(false);
  });

  it("joins the plot with the confirmed address", () => {
    const outcome = runCascade(
      site({ siteAddresses: ["Nebenweg 2, 55743 Idar-Oberstein"] }),
    );
    expect(outcome.result).not.toBeNull();
    expect(geometryContains(outcome.result!.polygon, at(70, 0))).toBe(true);
    expect(outcome.trace.join(" ")).toContain(
      "further address confirmed in the editor",
    );
  });

  it("joins no plot of an address that is not adjacent", () => {
    const apart = parcel(rect(200, -40, 260, 40), { address: "Nebenweg 2" });
    const outcome = runCascade(
      site({
        parcels: [own, apart],
        siteAddresses: ["Nebenweg 2, 55743 Idar-Oberstein"],
      }),
    );
    expect(outcome.result).not.toBeNull();
    expect(geometryContains(outcome.result!.polygon, at(230, 0))).toBe(false);
  });
});

describe("cascade v17: archived images of the site", () => {
  /** The dealer's yard at the point. */
  const yard = parcel(rect(-40, -40, 40, 40), { address: "Hauptstraße 5" });
  /** East: full of cars today, never in use on the archived images. */
  const east = parcel(rect(40, -40, 100, 40), { address: "Hauptstraße 5" });
  /** West: empty today, in use with the yard on every archived image. */
  const west = parcel(rect(-100, -40, -40, 40), { address: "Hauptstraße 5" });
  const today = [...cars(-38, -38, 38, 38), ...cars(42, -38, 98, 38)];
  const archived = [...cars(-38, -38, 38, 38), ...cars(-98, -38, -42, 38)];
  const site = (archiveScenes?: LonLat[][]): CascadeInput => ({
    anchor: ANCHOR,
    address: "Autohaus Beispiel, Hauptstraße 5, 55743 Idar-Oberstein",
    vehicles: today,
    osm: null,
    parcels: [yard, east, west],
    buildings: [],
    parameters: DEFAULT_RISK_PARAMETERS,
    ...(archiveScenes ? { archiveScenes } : {}),
  });

  it("follows today's image without archived images", () => {
    const outcome = runCascade(site());
    expect(geometryContains(outcome.result!.polygon, at(70, 0))).toBe(true);
    expect(geometryContains(outcome.result!.polygon, at(-70, 0))).toBe(false);
  });

  it("drops the parcel no archived image shows in use and joins the one in use", () => {
    const outcome = runCascade(site([archived, archived, archived]));
    expect(geometryContains(outcome.result!.polygon, at(0, 0))).toBe(true);
    expect(geometryContains(outcome.result!.polygon, at(70, 0))).toBe(false);
    expect(geometryContains(outcome.result!.polygon, at(-70, 0))).toBe(true);
    expect(outcome.trace.join(" ")).toContain("3 archived images");
  });

  it("needs at least two archived images", () => {
    expect(ARCHIVE_LIMITS.minScenes).toBe(2);
    const outcome = runCascade(site([archived]));
    expect(geometryContains(outcome.result!.polygon, at(70, 0))).toBe(true);
    expect(outcome.trace.join(" ")).not.toContain("archived images");
  });
});
