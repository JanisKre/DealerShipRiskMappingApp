import { describe, expect, it } from "vitest";
import { PARAMETER_LOG_MAX } from "./constants";
import { DEFAULT_RISK_PARAMETERS } from "./parameters";
import {
  appendParameterLog,
  diffParameters,
  parameterLogEntry,
} from "./parameter-log";

describe("parameter change log", () => {
  const before = DEFAULT_RISK_PARAMETERS;

  it("lists only the parameters that changed, old → new", () => {
    const after = {
      ...before,
      hailFrequencyZone3: before.hailFrequencyZone3 + 0.1,
      hailCalibrationStatus: "own" as const,
    };
    expect(diffParameters(before, after)).toEqual([
      {
        key: "hailCalibrationStatus",
        before: before.hailCalibrationStatus,
        after: "own",
      },
      {
        key: "hailFrequencyZone3",
        before: before.hailFrequencyZone3,
        after: before.hailFrequencyZone3 + 0.1,
      },
    ]);
  });

  it("makes no entry without a change", () => {
    expect(parameterLogEntry(before, { ...before }, "JK")).toBeNull();
  });

  it("records editor, time and the calibration status afterwards", () => {
    const after = {
      ...before,
      hailCalibrationStatus: "calibrated" as const,
      hailCalibrationSource: "Schadenstatistik 2019-2025",
      hailCalibrationDate: "2026-11-01",
    };
    const entry = parameterLogEntry(
      before,
      after,
      "JK",
      "2026-12-01T10:00:00.000Z",
    );
    expect(entry).toMatchObject({
      at: "2026-12-01T10:00:00.000Z",
      editor: "JK",
      calibrationStatus: "calibrated",
      calibrationSource: "Schadenstatistik 2019-2025",
      calibrationDate: "2026-11-01",
    });
    expect(entry?.changes.map((c) => c.key)).toContain("hailCalibrationSource");
  });

  it("records the status in effect: edited values are own values", () => {
    const entry = parameterLogEntry(
      before,
      { ...before, hailSeveritySmallEur: before.hailSeveritySmallEur + 1 },
      undefined,
    );
    // The stored status still says "placeholder".
    expect(entry?.calibrationStatus).toBe("own");
  });

  it("keeps the newest entries only", () => {
    const entry = parameterLogEntry(
      before,
      { ...before, alertHailZone: 4 },
      undefined,
    );
    if (!entry) throw new Error("expected an entry");
    let log = appendParameterLog(undefined, entry);
    for (let i = 0; i < PARAMETER_LOG_MAX + 5; i++)
      log = appendParameterLog(log, { ...entry, at: `t${i}` });
    expect(log).toHaveLength(PARAMETER_LOG_MAX);
    expect(log.at(-1)?.at).toBe(`t${PARAMETER_LOG_MAX + 4}`);
  });
});
