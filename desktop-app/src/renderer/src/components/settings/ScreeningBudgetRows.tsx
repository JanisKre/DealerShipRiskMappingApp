import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  SCREENING_BUDGET_KEYS,
  SCREENING_BUDGET_LIMITS,
  SCREENING_DEFAULT_BUDGET,
  effectiveScreeningBudget,
  type ScreeningBudgetKey,
  type ScreeningBudgetSettings,
} from "@shared/screening-budget";
import type { Settings } from "@shared/types";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Input } from "@renderer/components/ui/input";
import { num } from "@renderer/lib/format";
import { SettingRow } from "./SettingRow";
import { useManagedPolicy } from "./ManagedPolicy";

/**
 * The screening run's AI budget (shared/screening-budget.ts): requests,
 * aerial images and failures in a row before the AI step stops. Saved on
 * blur or Enter like every settings field; an empty field returns to the
 * default, and a value out of range is refused: the field shows the stored
 * value again with a message, as in the parameter editor. A cap from the machine-wide policy is named under the field:
 * the run uses the lower of both.
 */
export function ScreeningBudgetRows({
  settings,
  onUpdate,
}: Readonly<{
  settings: Pick<Settings, "screeningBudget">;
  onUpdate: (partial: Partial<Settings>) => Promise<void>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const cap = useManagedPolicy().screeningRun;
  const own = settings.screeningBudget ?? {};
  const { budget, capped } = effectiveScreeningBudget(own, cap);

  function save(key: ScreeningBudgetKey, value: number | null): void {
    const { [key]: _drop, ...rest } = own;
    const next: ScreeningBudgetSettings =
      value == null || value === SCREENING_DEFAULT_BUDGET[key]
        ? rest
        : { ...rest, [key]: value };
    void onUpdate({ screeningBudget: next });
  }

  return (
    <Disclosure
      title={t("screeningRun.settings.title")}
      summary={t("screeningRun.settings.summary", {
        calls: budget.maxAiCalls,
        images: budget.maxImages,
        failures: budget.maxConsecutiveFailures,
      })}
      contentClassName="divide-y"
    >
      {SCREENING_BUDGET_KEYS.map((key) => (
        <BudgetRow
          key={key}
          field={key}
          value={own[key] ?? SCREENING_DEFAULT_BUDGET[key]}
          cap={capped.includes(key) ? budget[key] : null}
          onSave={(value) => save(key, value)}
        />
      ))}
    </Disclosure>
  );
}

function BudgetRow({
  field,
  value,
  cap,
  onSave,
}: Readonly<{
  field: ScreeningBudgetKey;
  value: number;
  /** The policy's lower limit, when it lowers this value. */
  cap: number | null;
  onSave: (value: number | null) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(String(value));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(String(value)), [value]);
  const { min, max } = SCREENING_BUDGET_LIMITS[field];
  const id = `screening-budget-${field}`;
  const errorId = `${id}-error`;

  function commit(): void {
    const raw = draft.trim();
    if (raw === "") {
      setError(null);
      onSave(null);
      return;
    }
    const parsed = /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
      setError(
        t("screeningRun.settings.rangeReverted", {
          typed: raw,
          min,
          max,
          value: num(value),
        }),
      );
      setDraft(String(value));
      return;
    }
    setError(null);
    if (parsed !== value) onSave(parsed);
  }

  return (
    <SettingRow
      label={t(`screeningRun.settings.${field}`)}
      hint={
        cap != null
          ? t("screeningRun.settings.capped", { value: num(cap) })
          : t(`screeningRun.settings.${field}Hint`)
      }
      htmlFor={id}
    >
      <div className="space-y-0.5">
        <Input
          id={id}
          // Text, not type="number" (as in the parameter editor).
          type="text"
          inputMode="numeric"
          autoComplete="off"
          className="w-full text-right tabular-nums sm:w-28"
          value={draft}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              e.preventDefault();
              setDraft(String(value));
              setError(null);
            }
          }}
        />
        {error && (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </SettingRow>
  );
}
