import type { TFunction } from "i18next";
import {
  hasHailDefaults,
  zoneRanges,
  type HailCalibration,
} from "@shared/risk-math";

/**
 * Sentence naming the hail EAL parameters that still are shipped defaults
 * although the set is marked as own or calibrated; "" when there are none.
 */
export function hailDefaultsNote(
  t: TFunction,
  { defaults }: HailCalibration,
): string {
  if (!hasHailDefaults(defaults)) return "";
  const parts = [
    defaults.zones.length > 0
      ? t("parameters.hailEal.calibration.partFrequency", {
          zones: zoneRanges(defaults.zones),
        })
      : "",
    defaults.shares ? t("parameters.hailEal.calibration.partShares") : "",
    defaults.severities
      ? t("parameters.hailEal.calibration.partSeverities")
      : "",
  ].filter(Boolean);
  return t("parameters.hailEal.calibration.defaultsInUse", {
    parts: parts.join(", "),
  });
}
