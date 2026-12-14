import { describe, expect, it } from "vitest";
import type { ParameterLogEntry } from "@shared/types";
import { parameterLogRows } from "./workflow-export-labels";

const LOG: ParameterLogEntry[] = [
  {
    at: "2026-12-14T12:37:00.000Z",
    editor: "UC",
    calibrationStatus: "own",
    calibrationSource: "Testquelle",
    changes: [
      { key: "hailFrequencyZone2", before: 0.02, after: 0.03 },
      {
        key: "hailCalibrationStatus",
        before: "placeholder",
        after: "own",
      },
      { key: "hailCalibrationSource", before: "", after: "own" },
    ],
  },
];

describe("parameterLogRows", () => {
  it("names the calibration fields and translates only the status values", () => {
    const rows = parameterLogRows("de", LOG);
    // Risk parameters keep their technical key (methodology sheet, docs).
    expect(rows[0]?.slice(2, 5)).toEqual([
      "hailFrequencyZone2",
      "0,02",
      "0,03",
    ]);
    expect(rows[1]?.slice(2, 5)).toEqual([
      "Kalibrierungsstatus",
      "Platzhalter",
      "Eigene Werte",
    ]);
    // A free-text source that happens to read "own" stays as typed.
    expect(rows[2]?.slice(2, 5)).toEqual([
      "Quelle der Kalibrierung",
      "",
      "own",
    ]);
    expect(rows[0]?.[5]).toBe("Eigene Werte");
  });

  it("uses the export language", () => {
    const rows = parameterLogRows("en", LOG);
    expect(rows[1]?.slice(2, 5)).toEqual([
      "Calibration status",
      "Placeholder",
      "Own values",
    ]);
    expect(parameterLogRows("fr", LOG)[2]?.[2]).toBe("Source du calibrage");
  });
});
