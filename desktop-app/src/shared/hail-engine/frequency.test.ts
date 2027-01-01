import { describe, expect, it } from "vitest";
import { loadFixture } from "./__fixtures__/load-fixture";
import { severityForLot } from "./frequency";
import { HailModelManifestSchema } from "./model";
import { eventLossEur } from "./loss";
import { prepareSite } from "./sites";

const { model } = loadFixture();
const base = model.manifest.severity_eur_per_car_and_event;
const lot = model.manifest.severity_lot_size!;

describe("loss per vehicle by lot size", () => {
  it("is the manifest's value at the reference size and for an unknown count", () => {
    const at = severityForLot(model.manifest, lot.reference_vehicles);
    expect(at.L).toBeCloseTo(base.L, 9);
    expect(severityForLot(model.manifest, null)).toEqual(base);
  });

  it("follows the power law and stays constant outside the limits", () => {
    const factor = (n: number): number =>
      severityForLot(model.manifest, n).M / base.M;
    expect(factor(160)).toBeCloseTo(2 ** lot.exponent, 12);
    expect(factor(1)).toBe(factor(lot.min_vehicles));
    expect(factor(5_000)).toBe(factor(lot.max_vehicles));
  });

  it("enters the loss of an event with the vehicles of the site", () => {
    const site = prepareSite(
      model,
      {
        id: "a",
        lat: 48.4,
        lon: 9.6,
        outdoorVehicles: 160,
        deductibleEur: 1_000,
        maxPayoutEur: 1e9,
      },
      "book",
    );
    expect(eventLossEur(model, site, 3)).toBeCloseTo(
      160 * base.L * 2 ** lot.exponent - 1_000,
      6,
    );
  });

  it("is the same for every lot in a model without the setting", () => {
    const {
      severity_lot_size: _lot,
      loss_scatter: _scatter,
      outside_storms: _outside,
      ...rest
    } = model.manifest;
    const old = HailModelManifestSchema.parse({ ...rest, formatVersion: 1 });
    expect(severityForLot(old, 3)).toEqual(base);
    expect(severityForLot(old, 3_000)).toEqual(base);
  });

  it("refuses a model of an unknown format version", () => {
    expect(
      HailModelManifestSchema.safeParse({
        ...model.manifest,
        formatVersion: 4,
      }).success,
    ).toBe(false);
  });
});
