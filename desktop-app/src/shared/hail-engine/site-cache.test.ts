import { describe, expect, it } from "vitest";
import { loadFixture } from "./__fixtures__/load-fixture";
import {
  buildPortfolio,
  clusterTable,
  portfolioFromSimulations,
  returnLevels,
} from "./portfolio";
import {
  decodeSiteSimulation,
  encodeSiteSimulation,
  siteSimulationKey,
} from "./site-cache";
import { prepareSite } from "./sites";

const { model, book } = loadFixture();

describe("site simulation cache format", () => {
  const pf = buildPortfolio(model, book);

  it("round-trips every site exactly", () => {
    for (const r of pf.perSite) {
      const back = decodeSiteSimulation(encodeSiteSimulation(r));
      expect(back).toEqual(r);
    }
  });

  it("gives the same portfolio from decoded results", () => {
    const decoded = pf.perSite.map((r) =>
      decodeSiteSimulation(encodeSiteSimulation(r))!,
    );
    const again = portfolioFromSimulations(model, pf.sites, decoded);
    expect(returnLevels(again)).toEqual(returnLevels(pf));
    expect(clusterTable(again)).toEqual(clusterTable(pf));
  });

  it("rejects truncated or foreign bytes", () => {
    const bytes = encodeSiteSimulation(pf.perSite[0]);
    expect(decodeSiteSimulation(bytes.slice(0, bytes.length - 1))).toBeNull();
    expect(decodeSiteSimulation(new Uint8Array(64))).toBeNull();
    expect(decodeSiteSimulation(new Uint8Array(3))).toBeNull();
  });

  it("keys a site by id, position and lot-size category only", () => {
    const a = prepareSite(
      model,
      { ...book[0], outdoorVehicles: 120, deductibleEur: 500 },
      "book",
    );
    const b = prepareSite(
      model,
      { ...book[0], outdoorVehicles: 300, deductibleEur: 5000 },
      "book",
    );
    const c = prepareSite(model, { ...book[0], outdoorVehicles: 30 }, "book");
    expect(siteSimulationKey(a)).toBe(siteSimulationKey(b));
    expect(siteSimulationKey(a)).not.toBe(siteSimulationKey(c));
    expect(siteSimulationKey(a)).not.toBe(
      siteSimulationKey({ ...a, uid: a.uid + 1 }),
    );
  });
});
