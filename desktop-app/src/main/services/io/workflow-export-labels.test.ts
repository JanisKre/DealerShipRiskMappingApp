import { describe, expect, it } from "vitest";
import type { DealershipChange, ParameterLogEntry } from "@shared/types";
import { historyCells, parameterLogRows } from "./workflow-export-labels";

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

describe("historyCells", () => {
  it("names the value per vehicle and shows it in EUR (UW-3)", () => {
    const change: DealershipChange = {
      at: "2026-12-21T10:00:00.000Z",
      kind: "contractChanged",
      field: "vehicleValueEur",
      before: 25_000,
      after: 45_000,
      editor: "UW",
    };
    const de = historyCells("de", change);
    expect(de[2]).toBe("Wert je Fahrzeug");
    expect(de[3]).toMatch(/^25\.000\s€$/);
    expect(de[4]).toMatch(/^45\.000\s€$/);
    expect(historyCells("en", change)[2]).toBe("Value per vehicle");
    expect(historyCells("fr", change)[2]).toBe("Valeur par véhicule");
  });

  it("names a recount on another image with the image date (UW-5)", () => {
    const change: DealershipChange = {
      at: "2026-11-24T18:06:00.000Z",
      kind: "vehicleCountChanged",
      value: "imagery",
      from: 101,
      to: 0,
      imageDate: "2022-04-10",
    };
    expect(historyCells("de", change).slice(1, 5)).toEqual([
      "Fahrzeugzahl geändert (Neuzählung auf Bild vom 2022-04-10)",
      "",
      "101",
      "0",
    ]);
    expect(historyCells("en", change)[1]).toBe(
      "vehicle count changed (recounted on image of 2022-04-10)",
    );
    expect(historyCells("fr", { ...change, imageDate: undefined })[1]).toBe(
      "nombre de véhicules modifié (recompté sur une image non datée)",
    );
    // A manual count keeps the plain label.
    expect(
      historyCells("de", {
        ...change,
        value: undefined,
        imageDate: undefined,
      })[1],
    ).toBe("Fahrzeugzahl geändert");
  });
});
