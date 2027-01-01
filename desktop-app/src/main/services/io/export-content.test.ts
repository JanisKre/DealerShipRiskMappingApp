import { describe, expect, it } from "vitest";
import type { AnalyzedDealership, Session } from "@shared/types";
import {
  DEFAULT_RISK_PARAMETERS,
  RETIRED_HAIL_DEFAULTS,
} from "@shared/parameters";
import {
  calibrationText,
  exportLabels,
  methodFacts,
  siteCalibrationText,
  siteNetCells,
  siteProvenance,
  sourceName,
} from "./export-content";
import {
  HAIL_EAL_CALIBRATED_PREFIX,
  HAIL_EAL_OWN_VALUES,
  HAIL_EAL_PLACEHOLDERS,
  HAIL_FREQUENCY_IS_DEFAULT,
  HAIL_SHARES_ARE_DEFAULTS,
  HAIL_SEVERITIES_ARE_DEFAULTS,
} from "../analysis/risk/evidence";

/** 100 counted vehicles, λ = 0.1, default p and S: gross EAL 20,800 €. */
function site(over: Partial<AnalyzedDealership> = {}): AnalyzedDealership {
  return {
    id: "s1",
    name: "Autohaus",
    lat: 48.1,
    lon: 11.5,
    detection: {
      vehicleCount: 100,
      confidence: 0.8,
      model: "dealer_vehicles",
      boxes: [],
    } as unknown as AnalyzedDealership["detection"],
    risk: {
      overallScore: 80,
      perils: [],
      eal: 20_800,
      exposureEur: 2_500_000,
      computedAt: "2026-12-01T00:00:00Z",
      ealBreakdown: {
        hail: 20_800,
        total: 20_800,
        hailDetail: {
          vehicles: 100,
          exposedVehicles: 100,
          vehicleSource: "detected",
          zone: 5,
          zoneSource: "postcode",
          frequency: 0.1,
          meanSeverityEur: 2_080,
        },
      },
    },
    ...over,
  };
}

describe("export labels for sum insured, maximum indemnity and deductible", () => {
  it("keeps the three apart in every language", () => {
    expect(exportLabels("de").headings).toMatchObject({
      assetValue: "Versicherungssumme (EUR)",
      productLimit: "Höchstentschädigung (EUR)",
      deductible: "Selbstbehalt (EUR)",
    });
    expect(exportLabels("en").headings).toMatchObject({
      assetValue: "Sum insured (EUR)",
      productLimit: "Maximum indemnity (EUR)",
      deductible: "Deductible (EUR)",
    });
    expect(exportLabels("fr").headings).toMatchObject({
      assetValue: "Somme assurée (EUR)",
      productLimit: "Indemnité maximale (EUR)",
      deductible: "Franchise (EUR)",
    });
    // The English CSV keeps its machine keys.
    expect(exportLabels("en").columns.productLimit).toBe("productLimitEur");
  });
});

describe("siteNetCells", () => {
  it("gives the net EAL and the scenario gross and net", () => {
    expect(
      siteNetCells(site({ deductibleEur: 50_000, productLimitEur: 500_000 }), {
        ...DEFAULT_RISK_PARAMETERS,
        ...RETIRED_HAIL_DEFAULTS,
      }),
    ).toEqual({ ealNet: 14_300, scenarioGross: 375_000, scenarioNet: 325_000 });
  });

  it("leaves the net EAL empty without a vehicle count", () => {
    const d = site();
    d.risk!.ealBreakdown!.hailDetail!.vehicleSource = "none";
    expect(siteNetCells(d, DEFAULT_RISK_PARAMETERS).ealNet).toBeNull();
  });
});

describe("calibration status in exports", () => {
  it("prints the status of the parameter set", () => {
    expect(calibrationText(DEFAULT_RISK_PARAMETERS, "de")).toContain(
      "PLZ-Schadentabelle",
    );
    expect(
      calibrationText(
        { ...DEFAULT_RISK_PARAMETERS, hailFrequencyZone2: 0.03 },
        "en",
      ),
    ).toContain("own values, not calibrated");
    expect(
      calibrationText(
        {
          ...DEFAULT_RISK_PARAMETERS,
          hailCalibrationStatus: "calibrated",
          hailCalibrationSource: "Loss data",
          hailCalibrationDate: "2026-12-01",
        },
        "de",
      ),
    ).toBe(
      "λ, p und S sind als kalibriert markiert (Loss data, 01.12.2026). Darunter unveränderte Standardwerte aus der PLZ-Schadentabelle ohne dokumentierte Datenquelle: Häufigkeit Zone 1–6, Anteile, Schadenhöhen.",
    );
  });

  // One changed zone must not vouch for the postcode values of the others.
  it("names what still is a default beside own values (UW-2)", () => {
    const own = calibrationText(
      { ...DEFAULT_RISK_PARAMETERS, hailFrequencyZone2: 0.03 },
      "de",
    );
    expect(own).toContain("Häufigkeit Zone 1, 3–6, Anteile, Schadenhöhen.");
    expect(calibrationText(DEFAULT_RISK_PARAMETERS, "de")).not.toContain(
      "Darunter",
    );
  });

  it("says in words which λ the zone values are", () => {
    const session = {
      id: "p",
      name: "P",
      createdAt: "",
      updatedAt: "",
      dealerships: [site()],
    } as Session;
    for (const locale of ["de", "en", "fr"] as const) {
      const text = exportLabels(locale)
        .method(methodFacts(session, DEFAULT_RISK_PARAMETERS, locale))
        .join("\n");
      expect(text).not.toMatch(/(Verwendet|Used|Utilisé) ?: λ/);
      expect(text).toMatch(/(Zonenwerte|Zone values|Valeurs de zone) ?: λ/);
    }
  });

  it("puts status, net formula and zone model into the method lines", () => {
    const session = {
      id: "p",
      name: "P",
      createdAt: "",
      updatedAt: "",
      dealerships: [site()],
    } as Session;
    const lines = exportLabels("de").method(
      methodFacts(session, DEFAULT_RISK_PARAMETERS, "de"),
    );
    const text = lines.join("\n");
    expect(text).toContain("PLZ-Schadentabelle");
    expect(text).toContain("Netto-Sicht");
    expect(text).toContain("Näherung");
    expect(text).toMatch(/Exposure × 15\s?%/);
    expect(text).toContain("keine GDV- oder Tarifzone");
    // The shares with every digit: 0.4 and 0.1 would not add up to the EAL.
    expect(text).toContain("0,5 / 0,39975 / 0,10025");
  });

  it.each([
    ["de", "aus dem installierten Hagelmodell (model-x)"],
    ["en", "from the installed hail model (model-x)"],
    ["fr", "du modèle grêle installé (model-x)"],
  ] as const)(
    "says in %s where the hail model gave λ, p and S",
    (locale, text) => {
      const scored = site();
      const plain = structuredClone(scored);
      const detail = scored.risk!.ealBreakdown!.hailDetail!;
      detail.frequencySource = "hailModel";
      detail.hailModelVersion = "model-x";
      expect(siteCalibrationText(scored, locale)).toContain(text);
      const session = (dealerships: AnalyzedDealership[]): Session =>
        ({ id: "p", name: "P", dealerships }) as unknown as Session;
      const facts = (sites: AnalyzedDealership[]): string =>
        methodFacts(session(sites), DEFAULT_RISK_PARAMETERS, locale)
          .calibration;
      expect(facts([scored, plain])).toContain(text);
      // The status of the parameters still follows, for the other sites.
      expect(facts([scored, plain])).toContain(facts([plain]));
      expect(facts([plain])).not.toContain("model-x");
      // A model with loss scatter: how gross and net were limited.
      const before = siteCalibrationText(scored, locale)!;
      detail.hailModel = {
        ...{ lambdaS: 0.05, lambdaM: 0.03, lambdaL: 0.02 },
        ...{ pS: 0.5, pM: 0.3, pL: 0.2 },
        severityEur: { S: 1, M: 2, L: 3 },
        severityNetEur: { S: 1, M: 2, L: 3 },
        terms: { deductibleEur: 0, limitEur: 250_000, ownLimit: false },
      };
      const after = siteCalibrationText(scored, locale)!;
      expect(after.startsWith(`${before} `)).toBe(true);
      expect(facts([scored, plain])).toContain(after.slice(before.length + 1));
    },
  );

  it("reads a site's status back from its stored limitations", () => {
    const withLine = (line: string): AnalyzedDealership =>
      site({ risk: { ...site().risk!, limitations: [line] } });
    expect(
      siteCalibrationText(withLine(HAIL_EAL_PLACEHOLDERS), "de"),
    ).toContain("PLZ-Schadentabelle");
    expect(
      siteCalibrationText(withLine(`${HAIL_EAL_OWN_VALUES} (UW, 2026)`), "en"),
    ).toBe(
      "λ, p and S are own values, not calibrated against loss data (UW, 2026).",
    );
    expect(
      siteCalibrationText(
        withLine(`${HAIL_EAL_CALIBRATED_PREFIX}Loss data`),
        "fr",
      ),
    ).toBe("λ, p et S sont marqués comme calibrés (Loss data).");
    expect(
      siteCalibrationText(
        site({
          risk: {
            ...site().risk!,
            limitations: [
              `${HAIL_EAL_CALIBRATED_PREFIX}Loss data`,
              HAIL_FREQUENCY_IS_DEFAULT,
              HAIL_SHARES_ARE_DEFAULTS,
              HAIL_SEVERITIES_ARE_DEFAULTS,
            ],
          },
        }),
        "en",
      ),
    ).toMatch(/data source: frequency, shares, loss amounts\.$/);
    // A result scored before screening-0.6.0 is not passed off as current.
    expect(
      siteCalibrationText(
        withLine(
          "Hail EAL frequency and severity parameters are uncalibrated placeholders",
        ),
        "de",
      ),
    ).toContain("Platzhalterwerte eines älteren Modellstands");
    expect(siteCalibrationText(site(), "de")).toBeNull();
  });
});

describe("hail zone source", () => {
  it("names the own zoning model, not a 'postcode table'", () => {
    expect(sourceName("de", "postcode")).toBe(
      "eigenes PLZ-Zonierungsmodell (Stand 2024)",
    );
    expect(sourceName("en", "postcode")).toContain("own postcode zoning model");
  });

  it("names the cluster scenario after its damage fraction", () => {
    expect(exportLabels("de").clusterScenario("15 %")).toBe(
      "Schadenszenario 15 %",
    );
  });
});

describe("analysis date (UW-6)", () => {
  it("stays on the analysis when only contract data changed", () => {
    // Rescored today after a new sum insured: computedAt moves, the
    // analysis (lot and count) is from November.
    const d = site({
      history: [
        { at: "2026-11-24T17:34:00.000Z", kind: "analyzed", to: 100 },
        {
          at: "2026-12-21T09:00:00.000Z",
          kind: "contractChanged",
          field: "assetValue",
          after: 2_000_000,
        },
      ],
      risk: { ...site().risk!, computedAt: "2026-12-21T09:00:01.000Z" },
    });
    expect(siteProvenance(d).analysedAt).toBe("2026-11-24");
  });

  it("follows a later count, and falls back to the risk timestamp", () => {
    const counted = site({
      history: [{ at: "2026-11-24T17:34:00.000Z", kind: "analyzed" }],
      detection: {
        ...site().detection!,
        evidence: {
          source: "dealer_vehicles",
          retrievedAt: "2026-11-25T08:00:00.000Z",
          method: "detector",
          confidence: 0.8,
          fallbackUsed: false,
          limitations: [],
        },
      },
    });
    expect(siteProvenance(counted).analysedAt).toBe("2026-11-25");
    // Old portfolios without a dated analysis keep the risk's date.
    expect(siteProvenance(site()).analysedAt).toBe("2026-12-01");
  });
});
