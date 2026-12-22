import { pct } from "@renderer/lib/format";
import { DETECTION_CONFIDENCE } from "@shared/constants";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, RotateCcw } from "lucide-react";
import { errorReason, notify } from "@renderer/lib/notify";
import { notifyRescoreOutcome } from "@renderer/lib/parameterRescore";
import { StaleParametersBanner } from "@renderer/components/dashboard/ModelVersionBanner";
import type { RiskParameters } from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { useAppStore } from "@renderer/store/appStore";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { FoldableCard } from "@renderer/components/common/FoldableCard";
import { PageErrorBoundary } from "@renderer/components/common/PageErrorBoundary";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { TileInfo } from "@renderer/components/dashboard/TileInfo";
import {
  formatParameterValue,
  fromPercentDisplay,
  leavesNoHailShare,
  parameterInputError,
  parseLocaleNumber,
} from "./parameterInput";
import {
  GROUPS,
  type ParameterField,
  type ParameterKey,
  displayRule,
  displayValue,
  hiddenField,
  isPercent,
  unitKey,
} from "./parameterFields";
import {
  type EditorBindings,
  HailCalibrationEditor,
  HailEalNotice,
  HailEalTables,
  ParameterTable,
  ResetToDefault,
} from "./HailEalTables";
import { ParameterEditor, ResetDialog } from "./ParameterEditor";
import { ImpactBar } from "./ImpactBar";
import { ParameterLogSection } from "./ParameterLogSection";
import { TemplateControls } from "./TemplateControls";

/**
 * How long a "not taken, the previous value is back" message stays once the
 * field holds a valid value again (R-PAR-01). Typing in the field clears it
 * at once.
 */
const REVERTED_MESSAGE_MS = 8000;

/** Capacity per hail zone: one table like λ, not six identical rows. */
const CAPACITY_KEYS = [1, 2, 3, 4, 5, 6].map(
  (zone) => `capacityZone${zone}Eur` as ParameterKey,
);
/**
 * Used only by the optional AI chat; no view shows a PML value. Kept, but
 * under "Advanced" with one note in its intro instead of among the everyday
 * fields.
 */
const PML_ONLY_KEYS: ParameterKey[] = [
  "pmlDamageFraction10",
  "pmlDamageFraction50",
  "pmlDamageFraction100",
  "pmlClusterRadiusKm",
];

export function ParametersPage(): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <PageErrorBoundary
      area="Parameters page"
      title={t("parameters.loadErrorTitle")}
      description={t("parameters.loadErrorDescription")}
      retry={t("parameters.retry")}
    >
      <ParametersContent />
    </PageErrorBoundary>
  );
}

function ParametersContent(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const parameters = useAppStore((s) => s.parameters);
  const parametersUpdating = useAppStore((s) => s.parametersUpdating);
  const updateParameters = useAppStore((s) => s.updateParameters);
  const resetParameters = useAppStore((s) => s.resetParameters);
  const dealerships = useAppStore((s) => s.dealerships);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Partial<Record<ParameterKey, string>>>(
    {},
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const clearTimers = useRef(new Map<ParameterKey, number>());
  useEffect(() => {
    const timers = clearTimers.current;
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, []);
  useEffect(() => {
    setDraft(
      Object.fromEntries(
        // Numbers only: the calibration status has its own editor.
        Object.entries(parameters).flatMap(([key, value]) =>
          typeof value === "number"
            ? [[key, displayValue(key as ParameterKey, value, locale)]]
            : [],
        ),
      ),
    );
  }, [parameters, locale]);
  function setError(key: ParameterKey, message?: string): void {
    const timer = clearTimers.current.get(key);
    if (timer != null) {
      window.clearTimeout(timer);
      clearTimers.current.delete(key);
    }
    setErrors((current) => {
      const next = { ...current };
      if (message) next[key] = message;
      else delete next[key];
      return next;
    });
  }
  function revertDraft(field: ParameterField): void {
    setError(field.key);
    setDraft((current) => ({
      ...current,
      [field.key]: displayValue(field.key, parameters[field.key], locale),
    }));
  }
  function ruleText(shown: ParameterField): string {
    const field = displayRule(shown);
    const fmt = (n: number): string => formatParameterValue(n, locale);
    if (field.max == null)
      return t("parameters.validation.atLeast", { min: fmt(field.min) });
    return t(
      field.integer
        ? "parameters.validation.wholeBetween"
        : "parameters.validation.between",
      { min: fmt(field.min), max: fmt(field.max) },
    );
  }
  async function commitValue(
    field: ParameterField,
    raw: string,
    source: "blur" | "enter" = "enter",
  ): Promise<void> {
    const error = parameterInputError(raw, displayRule(field), locale);
    const parsed = error ? Number.NaN : parseLocaleNumber(raw, locale);
    const candidate = isPercent(field) ? fromPercentDisplay(parsed) : parsed;
    // All three hail class shares at 0 is no distribution: the EAL would
    // silently fall to 0 € (QA-3). Refused like an invalid number.
    const invalid =
      error ??
      (leavesNoHailShare(parameters, field.key, candidate)
        ? "hailShareSumZero"
        : null);
    if (invalid) {
      // Say, at this field, why it was not taken. Leaving the field puts
      // the stored value back, so field and model never disagree; the
      // message stays (with what was typed). Enter keeps the text to fix.
      setError(
        field.key,
        t(`parameters.validation.${invalid}`, {
          label: fieldLabel(field),
          rule: ruleText(field),
          typed: raw.trim(),
          value: displayValue(field.key, parameters[field.key], locale),
        }),
      );
      if (source === "blur") {
        setDraft((current) => ({
          ...current,
          [field.key]: displayValue(field.key, parameters[field.key], locale),
        }));
        // The field holds a valid value again: the message goes after a
        // moment instead of staying for good.
        clearTimers.current.set(
          field.key,
          window.setTimeout(() => setError(field.key), REVERTED_MESSAGE_MS),
        );
      }
      return;
    }
    setError(field.key);
    const value = candidate;
    // Unchanged ("30000" for 30.000): show it in the usual notation again.
    if (value === parameters[field.key]) {
      revertDraft(field);
      return;
    }
    // One vehicle value on the page: the hidden default follows it.
    const patch = {
      [field.key]: value,
      ...(field.key === "vehicleValueCarEur" &&
      parameters.vehicleValueDefaultEur === parameters.vehicleValueCarEur
        ? { vehicleValueDefaultEur: value }
        : {}),
    } as Partial<RiskParameters>;
    try {
      notifyRescoreOutcome(await updateParameters(patch), retryRescore);
    } catch (err) {
      setError(
        field.key,
        t("parameters.validation.rejected", {
          label: fieldLabel(field),
          error: errorReason(err),
        }),
      );
    }
  }
  const differs = (key: ParameterKey): boolean =>
    parameters[key] !== DEFAULT_RISK_PARAMETERS[key];
  // As many as the page marks "changed": a hidden field that follows a
  // shown one (the default vehicle value) is not counted twice.
  const changedFields = GROUPS.flatMap((g) => g.fields).filter(
    (field) => !hiddenField(field, parameters) && differs(field.key),
  );
  const anyChanged = (
    Object.keys(DEFAULT_RISK_PARAMETERS) as ParameterKey[]
  ).some(differs);
  const changedFromDefaults = Math.max(
    changedFields.length,
    anyChanged ? 1 : 0,
  );
  function requestReset(): void {
    if (!anyChanged) {
      notify.info(t("parameters.resetNothing"));
      return;
    }
    setConfirmReset(true);
  }
  async function reset(): Promise<void> {
    setConfirmReset(false);
    const previous = parameters;
    const outcome = await resetParameters();
    notify.success(t("parameters.resetDone"), {
      action: {
        label: t("parameters.resetUndo"),
        onClick: () =>
          void updateParameters(previous).then((undone) =>
            notifyRescoreOutcome(undone, retryRescore),
          ),
      },
    });
    notifyRescoreOutcome(outcome, retryRescore);
  }
  /** Rescores every site with the parameters in force (after a failure). */
  function retryRescore(): void {
    void updateParameters({}).then((outcome) =>
      notifyRescoreOutcome(outcome, retryRescore),
    );
  }
  const fieldLabel = (field: ParameterField): string =>
    t(`parameters.parameterFields.${field.key}.label`);
  const fieldDescription = (field: ParameterField): string =>
    t(`parameters.parameterFields.${field.key}.description`);
  const bindings: EditorBindings = {
    parameters,
    draft,
    disabled: parametersUpdating,
    label: fieldLabel,
    onDraftChange: (key, value) => {
      // The next edit answers the message; a new one comes on commit.
      if (errors[key]) setError(key);
      setDraft((current) => ({ ...current, [key]: value }));
    },
    onCommit: (field, raw, source) => void commitValue(field, raw, source),
    errors,
    onRevert: revertDraft,
    locale,
  };
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-8">
      {/* Changes autosave (header: "Automatisch gespeichert · …"), so the
          page has no Save button; only the recalculation state and reset. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-lg font-semibold">{t("parameters.title")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {parametersUpdating && (
            <Badge variant="secondary">
              <Loader2 className="animate-spin" />
              {t("parameters.recalculating")}
            </Badge>
          )}
          <TemplateControls disabled={parametersUpdating} />
          <Button
            variant="outline"
            onClick={requestReset}
            disabled={parametersUpdating}
          >
            <RotateCcw />
            {t("parameters.reset")}
          </Button>
        </div>
        {/* Below the buttons, which squeezed it into a narrow column. */}
        <p className="max-w-3xl basis-full text-sm text-muted-foreground">
          {t("parameters.description")}
        </p>
      </div>
      <StaleParametersBanner dealerships={dealerships} />
      <Alert variant="info">
        <AlertTitle>{t("parameters.startHereTitle")}</AlertTitle>
        <AlertDescription>
          {t("parameters.startHereDescription")}
        </AlertDescription>
        <AlertDescription>{t("parameters.fractionHint")}</AlertDescription>
      </Alert>
      <div className="space-y-4">
        {GROUPS.map((group) => {
          const visible = group.fields.filter(
            (field) => !hiddenField(field, parameters),
          );
          const recommendedCount = visible.filter((f) => f.recommended).length;
          const changedCount = visible.filter((f) => differs(f.key)).length;
          const rows = [
            ...visible.filter((f) => f.recommended),
            ...visible.filter((f) => !f.recommended),
          ].filter(
            (f) =>
              !CAPACITY_KEYS.includes(f.key) && !PML_ONLY_KEYS.includes(f.key),
          );
          const pmlRows = visible.filter((f) => PML_ONLY_KEYS.includes(f.key));
          const hasCapacity = visible.some((f) =>
            CAPACITY_KEYS.includes(f.key),
          );
          return (
            <FoldableCard
              key={group.id}
              title={t(`parameters.groups.${group.id}.title`)}
              badge={
                <span className="flex shrink-0 items-center gap-1.5">
                  {changedCount > 0 && (
                    <Badge variant="outline">
                      {t("parameters.changedCount", { count: changedCount })}
                    </Badge>
                  )}
                  {recommendedCount > 0 && group.id !== "risk" && (
                    <Badge variant="secondary">
                      {t("parameters.recommendedCount", {
                        count: recommendedCount,
                      })}
                    </Badge>
                  )}
                </span>
              }
              summary={t(`parameters.groups.${group.id}.description`)}
              defaultOpen={group.defaultOpen}
              contentClassName="space-y-4"
            >
              {group.id === "risk" ? (
                <>
                  <HailEalNotice parameters={parameters} />
                  <HailCalibrationEditor
                    parameters={parameters}
                    disabled={parametersUpdating}
                    onChange={(patch) => void updateParameters(patch)}
                  />
                  <HailEalTables bindings={bindings} />
                </>
              ) : (
                <>
                  {rows.length > 0 && (
                    <div className="divide-y">
                      {rows.map((field) => (
                        <FieldRow
                          key={field.key}
                          field={field}
                          bindings={bindings}
                          description={fieldDescription(field)}
                          unit={t(`parameters.units.${unitKey(field)}`)}
                          onCommit={(raw, source) =>
                            void commitValue(field, raw, source)
                          }
                        />
                      ))}
                    </div>
                  )}
                  {hasCapacity && (
                    <ParameterTable
                      bindings={bindings}
                      title={t("parameters.capacity.title")}
                      unit={t("parameters.units.eur")}
                      hint={t("parameters.capacity.hint")}
                      columns={CAPACITY_KEYS.map((key, i) => ({
                        id: key,
                        label: t("dashboard.zoneShort", { zone: i + 1 }),
                        key,
                      }))}
                    />
                  )}
                  {pmlRows.length > 0 && (
                    <Disclosure
                      title={t("parameters.pml.title")}
                      summary={t("parameters.pml.summary")}
                    >
                      <p className="pb-2 text-xs text-muted-foreground">
                        {t("parameters.pml.note")}
                      </p>
                      <div className="divide-y">
                        {pmlRows.map((field) => (
                          <FieldRow
                            key={field.key}
                            field={field}
                            bindings={bindings}
                            description={fieldDescription(field)}
                            unit={t(`parameters.units.${unitKey(field)}`)}
                            onCommit={(raw, source) =>
                              void commitValue(field, raw, source)
                            }
                          />
                        ))}
                      </div>
                    </Disclosure>
                  )}
                </>
              )}
            </FoldableCard>
          );
        })}
      </div>
      <ParameterLogSection />
      <ImpactBar />
      <ResetDialog
        open={confirmReset}
        changedCount={changedFromDefaults}
        onOpenChange={setConfirmReset}
        onConfirm={() => void reset()}
      />
    </div>
  );
}

/**
 * The threshold in force while the parameter is at its default: the model
 * then counts with its own, and "22 %" in the field was not the truth.
 */
export function ModelThresholdNote({
  value,
}: Readonly<{ value: number }>): React.JSX.Element | null {
  const { t } = useTranslation();
  const [own, setOwn] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    window.api
      .modelStatus()
      .then((status) => {
        if (!cancelled) setOwn(status.active?.defaultConfidence ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  if (own == null || value !== DETECTION_CONFIDENCE || own === value)
    return null;
  return (
    <p className="text-xs font-medium">
      {t("parameters.modelThreshold", { value: pct(own) })}
    </p>
  );
}

/**
 * One parameter: label with its ⓘ (when it has a tip), one description
 * line, "important" and "changed" as badges, reset in the tooltip button,
 * and the field on the right — the same layout as a Settings row.
 */
function FieldRow({
  field,
  bindings,
  description,
  unit,
  onCommit,
}: Readonly<{
  field: ParameterField;
  bindings: EditorBindings;
  description: string;
  unit: string;
  onCommit: (raw: string, source: "blur" | "enter") => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const label = bindings.label(field);
  const changed =
    bindings.parameters[field.key] !== DEFAULT_RISK_PARAMETERS[field.key];
  const error = bindings.errors[field.key];
  return (
    <div className="grid gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[1fr_200px] sm:items-start">
      <div className="min-w-0">
        {/* Tips sit behind an ⓘ popover: Electron doesn't show native
            `title` tooltips. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <label
            htmlFor={`parameter-${field.key}`}
            className="text-sm font-medium"
          >
            {label}
          </label>
          {field.tip && (
            <TileInfo
              label={label}
              text={t(`parameters.parameterFields.${field.key}.tip`)}
            />
          )}
          {field.recommended && (
            <Badge variant="secondary">{t("parameters.recommended")}</Badge>
          )}
          {changed && (
            <Badge variant="outline">{t("parameters.changed")}</Badge>
          )}
          <ResetToDefault field={field} bindings={bindings} />
        </div>
        <p className="text-xs text-muted-foreground">{description}</p>
        {field.key === "detectionConfidence" && (
          <ModelThresholdNote value={bindings.parameters.detectionConfidence} />
        )}
      </div>
      <ParameterEditor
        field={field}
        label={label}
        unit={unit}
        value={
          bindings.draft[field.key] ??
          displayValue(
            field.key,
            bindings.parameters[field.key],
            bindings.locale,
          )
        }
        locale={bindings.locale}
        onRevert={() => bindings.onRevert(field)}
        onDraftChange={(value) => bindings.onDraftChange(field.key, value)}
        onCommit={onCommit}
        disabled={bindings.disabled}
        error={error}
        showErrorText={false}
      />
      {/* Across the whole row: in the narrow field column a sentence
          wrapped into many short lines. */}
      {error && (
        <p
          id={`parameter-${field.key}-error`}
          role="alert"
          className="text-sm text-destructive sm:col-span-2"
        >
          {error}
        </p>
      )}
    </div>
  );
}
