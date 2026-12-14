import { describe, expect, it } from "vitest";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type { RiskAssessment } from "@shared/types";
import { scoreSites } from "./recompute.service";

describe("batched rescore", () => {
  it("answers every site in order, with its own error where one fails", async () => {
    let inFlight = 0;
    let peak = 0;
    const sites = Array.from({ length: 20 }, (_, i) => ({
      id: `s${i}`,
      lat: 51,
      lon: 7,
      assetValue: i,
    }));
    const results = await scoreSites(
      sites,
      DEFAULT_RISK_PARAMETERS,
      {
        score: async (inputs) => {
          inFlight++;
          peak = Math.max(peak, inFlight);
          await new Promise((r) =>
            setTimeout(r, Number(inputs.id.slice(1)) % 3),
          );
          inFlight--;
          if (inputs.id === "s7") throw new Error("weather service down");
          return { overallScore: inputs.assetValue } as RiskAssessment;
        },
      },
      4,
    );
    expect(results.map((r) => r.id)).toEqual(sites.map((s) => s.id));
    expect(results[7]).toEqual({ id: "s7", error: "weather service down" });
    expect(results[8]).toEqual({ id: "s8", risk: { overallScore: 8 } });
    expect(peak).toBe(4);
  });
});
