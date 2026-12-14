import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { ParameterChange, ParameterLogEntry } from "@shared/types";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Badge } from "@renderer/components/ui/badge";
import { formatDateTime, uiLocale } from "@renderer/lib/format";
import { useAppStore } from "@renderer/store/appStore";

/** A recorded value as text: numbers in the UI notation, status by name. */
function valueText(value: ParameterChange["before"], t: TFunction): string {
  if (value === undefined) return "–";
  if (typeof value === "number")
    return new Intl.NumberFormat(uiLocale(), {
      maximumFractionDigits: 6,
    }).format(value);
  if (typeof value === "boolean") return value ? "✓" : "–";
  return ["placeholder", "own", "calibrated"].includes(value)
    ? t(`parameters.hailEal.calibration.${value}`)
    : value || "–";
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
    <Disclosure
      title={t("parameters.log.title")}
      summary={t("parameters.log.summary", { count: log.length })}
    >
      <p className="mb-3 text-xs text-muted-foreground">
        {t("parameters.log.hint")}
      </p>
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
                    {t(`parameters.parameterFields.${change.key}.label`, {
                      defaultValue: change.key,
                    })}
                    :
                  </span>{" "}
                  {valueText(change.before, t)} → {valueText(change.after, t)}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </Disclosure>
  );
}
