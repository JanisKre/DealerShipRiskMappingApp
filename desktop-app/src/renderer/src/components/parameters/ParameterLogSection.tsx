import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { ParameterChange, ParameterLogEntry } from "@shared/types";
import { FoldableCard } from "@renderer/components/common/FoldableCard";
import { Badge } from "@renderer/components/ui/badge";
import { formatDateTime, isoDate, uiLocale } from "@renderer/lib/format";
import { useAppStore } from "@renderer/store/appStore";

/** Logged keys that are not risk-parameter fields: the hail calibration. */
const CALIBRATION_KEYS = [
  "hailCalibrationStatus",
  "hailCalibrationSource",
  "hailCalibrationDate",
] as const;
const CALIBRATION_STATUSES = ["placeholder", "own", "calibrated"];

function isCalibrationKey(
  key: string,
): key is (typeof CALIBRATION_KEYS)[number] {
  return (CALIBRATION_KEYS as readonly string[]).includes(key);
}

/** The parameter's name in the UI language, never the internal key. */
export function parameterChangeLabel(key: string, t: TFunction): string {
  if (isCalibrationKey(key)) return t(`parameters.log.fields.${key}`);
  return t(`parameters.parameterFields.${key}.label`, { defaultValue: key });
}

/** A recorded value as text: numbers in the UI notation, status by name. */
export function parameterChangeValue(
  key: string,
  value: ParameterChange["before"],
  t: TFunction,
): string {
  if (value === undefined || value === "") return "–";
  if (typeof value === "number")
    return new Intl.NumberFormat(uiLocale(), {
      maximumFractionDigits: 6,
    }).format(value);
  if (typeof value === "boolean") return value ? "✓" : "–";
  if (key === "hailCalibrationStatus" && CALIBRATION_STATUSES.includes(value))
    return t(`parameters.hailEal.calibration.${value}`);
  if (key === "hailCalibrationDate") return isoDate(value);
  return value;
}

/**
 * The portfolio's change log of the risk parameters, newest first: who,
 * when, which parameter went from which value to which, and the hail
 * calibration status valid afterwards. Kept with the portfolio and part of
 * the exports with the notes and history option.
 */
export function ParameterLogSection(): React.JSX.Element | null {
  const { t } = useTranslation();
  const log = useAppStore((s) => s.parameterLog);
  if (log.length === 0) return null;
  const entries: ParameterLogEntry[] = [...log].reverse();
  return (
    <FoldableCard
      title={t("parameters.log.title")}
      summary={t("parameters.log.summary", { count: log.length })}
      description={t("parameters.log.hint")}
    >
      <ol className="space-y-3">
        {entries.map((entry, i) => (
          <li key={`${entry.at}-${i}`} className="space-y-1 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{formatDateTime(entry.at)}</span>
              <span className="text-xs text-muted-foreground">
                {entry.editor ?? t("parameters.log.noEditor")}
              </span>
              <Badge variant="outline" className="font-normal">
                {t(`parameters.hailEal.calibration.${entry.calibrationStatus}`)}
              </Badge>
            </div>
            <ul className="space-y-0.5 text-xs">
              {entry.changes.map((change) => (
                <li key={change.key} className="break-words">
                  <span className="text-muted-foreground">
                    {parameterChangeLabel(change.key, t)}:
                  </span>{" "}
                  {parameterChangeValue(change.key, change.before, t)} →{" "}
                  {parameterChangeValue(change.key, change.after, t)}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </FoldableCard>
  );
}
