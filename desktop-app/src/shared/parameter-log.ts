import { PARAMETER_LOG_MAX } from "./constants";
import { hailCalibration } from "./risk-math";
import type {
  ParameterChange,
  ParameterLogEntry,
  RiskParameters,
} from "./types";

/**
 * Portfolio-level change log of the risk parameters: which parameter went
 * from which value to which, who changed it, when, and the hail
 * calibration status that applied afterwards. Pure, so the store, the
 * parameters page and the exports read the same entries.
 */

type Value = number | string | boolean;

function isValue(v: unknown): v is Value {
  return (
    typeof v === "number" || typeof v === "string" || typeof v === "boolean"
  );
}

/** Every parameter whose value differs (numbers, texts and flags). */
export function diffParameters(
  before: RiskParameters,
  after: RiskParameters,
): ParameterChange[] {
  const changes: ParameterChange[] = [];
  const a = before as unknown as Record<string, unknown>;
  const b = after as unknown as Record<string, unknown>;
  for (const key of Object.keys(b).sort()) {
    if (a[key] === b[key]) continue;
    const prev = isValue(a[key]) ? a[key] : undefined;
    const next = isValue(b[key]) ? b[key] : undefined;
    if (prev === undefined && next === undefined) continue;
    changes.push({
      key,
      ...(prev !== undefined
        ? { before: typeof prev === "string" ? prev.slice(0, 500) : prev }
        : {}),
      ...(next !== undefined
        ? { after: typeof next === "string" ? next.slice(0, 500) : next }
        : {}),
    });
  }
  return changes;
}

/** The log entry of a parameter change; null when nothing changed. */
export function parameterLogEntry(
  before: RiskParameters,
  after: RiskParameters,
  editor: string | undefined,
  at: string = new Date().toISOString(),
): ParameterLogEntry | null {
  const changes = diffParameters(before, after);
  if (changes.length === 0) return null;
  return {
    at,
    ...(editor ? { editor } : {}),
    changes,
    // The status in effect: edited values count as "own" even while the
    // stored status still says "placeholder".
    calibrationStatus: hailCalibration(after).status,
    ...(after.hailCalibrationSource
      ? { calibrationSource: after.hailCalibrationSource.slice(0, 500) }
      : {}),
    ...(after.hailCalibrationDate
      ? { calibrationDate: after.hailCalibrationDate }
      : {}),
  };
}

/** Appends an entry and keeps the newest `PARAMETER_LOG_MAX`. */
export function appendParameterLog(
  log: readonly ParameterLogEntry[] | undefined,
  entry: ParameterLogEntry,
): ParameterLogEntry[] {
  return [...(log ?? []), entry].slice(-PARAMETER_LOG_MAX);
}
