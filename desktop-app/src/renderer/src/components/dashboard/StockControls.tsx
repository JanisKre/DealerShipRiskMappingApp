import { useId } from "react";
import { useTranslation } from "react-i18next";
import { RotateCcw } from "lucide-react";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Button } from "@renderer/components/ui/button";
import { Label } from "@renderer/components/ui/label";
import { Slider } from "@renderer/components/ui/slider";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";

/**
 * A detection threshold as the slider shows it: two decimals, a third for
 * a standard that lies off the slider's grid.
 */
export function formatThreshold(
  value: number | null | undefined,
  language: string,
): string {
  return value == null
    ? "–"
    : new Intl.NumberFormat(language, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 3,
      }).format(value);
}

/** One of a few options, as a compact toggle group. */
export function Choice<T extends string>({
  value,
  options,
  label,
  ariaLabel,
  onChange,
}: Readonly<{
  value: T;
  options: readonly T[];
  label: (option: T) => string;
  ariaLabel: string;
  onChange: (option: T) => void;
}>): React.JSX.Element {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={value}
      aria-label={ariaLabel}
      // Radix sends "" when the active option is clicked again: keep it.
      onValueChange={(next) => next && onChange(next as T)}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option}
          value={option}
          className="flex-auto px-2 text-xs"
        >
          {label(option)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/**
 * The stock view threshold: a slider over the swept thresholds and, once
 * it is off the standard, a button back to it. `onChange(null)` returns to
 * the standard.
 */
export function ThresholdSlider({
  value,
  standard,
  min,
  max,
  onChange,
}: Readonly<{
  /** The threshold shown. */
  value: number;
  /** The analysis's own threshold; null where counts differ in it. */
  standard: number | null;
  min: number;
  max: number;
  onChange: (threshold: number | null) => void;
}>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const id = useId();
  const offStandard = standard != null && Math.abs(value - standard) > 0.0005;
  return (
    // Advanced: the threshold is a tuning knob of the detector, not a step
    // of the underwriter's work.
    <Disclosure
      title={t("dashboard.detailDialog.imageryHistory.trend.advanced")}
      summary={`${t("dashboard.detailDialog.imageryHistory.trend.threshold")} ${formatThreshold(value, i18n.language)}`}
      defaultOpen={offStandard}
    >
      <div className="space-y-1">
        <div className="flex min-h-7 items-center justify-between gap-2">
          <Label
            id={`${id}-label`}
            htmlFor={id}
            className="whitespace-nowrap text-xs"
          >
            {t("dashboard.detailDialog.imageryHistory.trend.threshold")}{" "}
            <span className="tabular-nums">
              {formatThreshold(value, i18n.language)}
            </span>
          </Label>
          {offStandard && (
            <Button variant="ghost" size="xs" onClick={() => onChange(null)}>
              <RotateCcw />
              {t("dashboard.detailDialog.imageryHistory.trend.reset", {
                value: formatThreshold(standard, i18n.language),
              })}
            </Button>
          )}
        </div>
        <Slider
          id={id}
          aria-labelledby={`${id}-label`}
          min={min}
          max={max}
          step={0.01}
          value={value}
          onValueChange={onChange}
        />
      </div>
    </Disclosure>
  );
}
