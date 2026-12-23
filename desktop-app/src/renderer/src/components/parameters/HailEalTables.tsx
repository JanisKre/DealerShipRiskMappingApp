import { hailDefaultsNote } from "@renderer/lib/hailDefaults";
import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { RotateCcw, TriangleAlert } from "lucide-react";
import type { RiskParameters } from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import {
  selectHailModelVersion,
  useHailModelStore,
} from "@renderer/store/hailModelStore";
import {
  canMarkCalibrated,
  hailCalibration,
  meanHailSeverityEur,
  UNCALIBRATED_CONFIDENCE_CAP,
  type HailCalibration,
  type HailCalibrationStatus,
  hasHailDefaults,
} from "@shared/risk-math";
import { eur, pct } from "@renderer/lib/format";
import { Badge } from "@renderer/components/ui/badge";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { DatePicker } from "@renderer/components/ui/date-picker";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import {
  formatParameterValue,
  zonesWithFallingFrequency,
  zonesWithImplausibleFrequency,
} from "./parameterInput";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import {
  GROUPS,
  type ParameterField,
  type ParameterKey,
  displayValue,
  isPercent,
} from "./parameterFields";
import { ParameterEditor } from "./ParameterEditor";

/**
 * Hail EAL parameters: the notice on placeholder values and the per-zone
 * tables; the table is also used for the capacity per hail zone.
 */

/** A warning sentence: the colour sits on the icon, the text stays readable. */
function WarningLine({
  className,
  children,
}: Readonly<{ className?: string; children: ReactNode }>): React.JSX.Element {
  return (
    <p className={`flex items-start gap-1.5 ${className ?? ""}`}>
      <TriangleAlert
        aria-hidden
        className="mt-0.5 size-3.5 shrink-0 text-warning-foreground"
      />
      <span>{children}</span>
    </p>
  );
}

/** The calibration status in one sentence, as on the parameters page. */
function calibrationNotice(
  t: ReturnType<typeof useTranslation>["t"],
  calibration: HailCalibration,
): string {
  if (calibration.status === "placeholder")
    return t("parameters.hailEal.placeholders");
  const defaults = hailDefaultsNote(t, calibration);
  const withDefaults = (text: string): string =>
    defaults ? `${text} ${defaults}` : text;
  if (calibration.status === "own")
    return withDefaults(t("parameters.hailEal.ownValues"));
  const documented = [calibration.source, calibration.date]
    .filter(Boolean)
    .join(", ");
  return withDefaults(
    t("parameters.hailEal.calibrated", {
      source: documented || t("parameters.hailEal.calibration.sourceMissing"),
    }),
  );
}

/** Formula, calibration status, and the class-share sum of the hail EAL. */
export function HailEalNotice({
  parameters,
}: Readonly<{ parameters: RiskParameters }>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const hailModel = useHailModelStore(selectHailModelVersion);
  const shareSum =
    parameters.hailShareSmall +
    parameters.hailShareMedium +
    parameters.hailShareLarge;
  const mean = meanHailSeverityEur(parameters);
  const calibration = hailCalibration(parameters);
  // S above the vehicle value is capped there: say so, or Σ p·S does not
  // add up from the values in the table.
  const capped =
    parameters.vehicleValueCarEur > 0 &&
    [
      parameters.hailSeveritySmallEur,
      parameters.hailSeverityMediumEur,
      parameters.hailSeverityLargeEur,
    ].some((s) => s > parameters.vehicleValueCarEur);
  const fallingZones = zonesWithFallingFrequency([
    parameters.hailFrequencyZone1,
    parameters.hailFrequencyZone2,
    parameters.hailFrequencyZone3,
    parameters.hailFrequencyZone4,
    parameters.hailFrequencyZone5,
    parameters.hailFrequencyZone6,
  ]);
  // More than one damaging event a year is implausible for a zone rate;
  // allowed for stress tests, but said (UW-12).
  const highZones = zonesWithImplausibleFrequency(
    ([1, 2, 3, 4, 5, 6] as const).map(
      (z) => parameters[`hailFrequencyZone${z}`],
    ),
  );
  return (
    <div className="space-y-2 rounded-lg border border-warning/40 p-4 text-sm">
      <p className="font-mono text-xs">
        EAL = N × λ × (p<sub>S</sub>·S<sub>S</sub> + p<sub>M</sub>·S
        <sub>M</sub> + p<sub>L</sub>·S<sub>L</sub>)
      </p>
      <p className="text-muted-foreground">{t("parameters.hailEal.formula")}</p>
      {calibration.status === "calibrated" &&
      !hasHailDefaults(calibration.defaults) ? (
        <p className="font-medium">{calibrationNotice(t, calibration)}</p>
      ) : (
        <WarningLine className="font-medium">
          {calibrationNotice(t, calibration)}
        </WarningLine>
      )}
      {hailModel && (
        <p className="font-medium">
          {t("parameters.hailEal.hailModel", { version: hailModel })}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t("parameters.hailEal.meanSeverity", { value: eur(mean) })}
      </p>
      {capped && (
        <WarningLine className="text-xs">
          {t("parameters.hailEal.severityCapped", {
            value: eur(parameters.vehicleValueCarEur),
          })}
        </WarningLine>
      )}
      {Math.abs(shareSum - 1) > 0.001 && (
        <WarningLine className="text-xs">
          {t("parameters.hailEal.shareSum", {
            sum: formatParameterValue(Number(shareSum.toFixed(2)), locale),
          })}
        </WarningLine>
      )}
      {highZones.length > 0 && (
        <WarningLine className="text-xs">
          {t("parameters.hailEal.frequencyHigh", {
            count: highZones.length,
            zones: highZones.join(", "),
          })}
        </WarningLine>
      )}
      {fallingZones.length > 0 && (
        <WarningLine className="text-xs">
          {t("parameters.hailEal.frequencyOrder", {
            count: fallingZones.length,
            zones: fallingZones.join(", "),
          })}
        </WarningLine>
      )}
    </div>
  );
}

const CALIBRATION_STATUSES: HailCalibrationStatus[] = [
  "placeholder",
  "own",
  "calibrated",
];

/**
 * Calibration status of λ, p and S with its source and date. The status
 * sets the notice above, the confidence cap of every result and the line in
 * reports and exports; a change rescores the portfolio like any parameter.
 */
export function HailCalibrationEditor({
  parameters,
  disabled,
  onChange,
}: Readonly<{
  parameters: RiskParameters;
  disabled: boolean;
  onChange: (patch: Partial<RiskParameters>) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const calibration = hailCalibration(parameters);
  const evidenced = canMarkCalibrated(parameters);
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="space-y-1">
        <Label className="text-sm font-semibold">
          {t("parameters.hailEal.calibration.title")}
        </Label>
        <p className="text-xs text-muted-foreground">
          {t("parameters.hailEal.calibration.hint", {
            cap: pct(UNCALIBRATED_CONFIDENCE_CAP),
          })}
        </p>
      </div>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={calibration.stored}
        disabled={disabled}
        aria-label={t("parameters.hailEal.calibration.title")}
        onValueChange={(value) =>
          value &&
          onChange({
            hailCalibrationStatus: value as HailCalibrationStatus,
          })
        }
      >
        {CALIBRATION_STATUSES.map((status) => (
          <ToggleGroupItem
            key={status}
            value={status}
            className="px-3"
            // "Calibrated" is a record of evidence, not a switch (AK-3).
            disabled={status === "calibrated" && !evidenced}
          >
            {t(`parameters.hailEal.calibration.${status}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {!evidenced && calibration.stored !== "calibrated" && (
        <p className="text-xs text-muted-foreground">
          {t("parameters.hailEal.calibration.needsEvidence")}
        </p>
      )}
      {calibration.stored === "calibrated" && (
        <p className="text-xs text-muted-foreground">
          {t("parameters.hailEal.calibration.editResets")}
        </p>
      )}
      {calibration.stored === "placeholder" && calibration.valuesEdited && (
        <p className="text-xs text-muted-foreground">
          {t("parameters.hailEal.calibration.editedHint")}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
        <div className="flex flex-col gap-1">
          <Label
            htmlFor="hail-calibration-source"
            className="text-xs font-normal text-muted-foreground"
          >
            {t("parameters.hailEal.calibration.source")}
          </Label>
          <Input
            id="hail-calibration-source"
            // Remount when the stored text changes (template, reset).
            key={parameters.hailCalibrationSource}
            defaultValue={parameters.hailCalibrationSource}
            maxLength={500}
            disabled={disabled}
            placeholder={t("parameters.hailEal.calibration.sourcePlaceholder")}
            onBlur={(e) => {
              const next = e.target.value.trim();
              if (next !== parameters.hailCalibrationSource)
                onChange({ hailCalibrationSource: next });
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label
            htmlFor="hail-calibration-date"
            className="text-xs font-normal text-muted-foreground"
          >
            {t("parameters.hailEal.calibration.date")}
          </Label>
          <DatePicker
            id="hail-calibration-date"
            value={parameters.hailCalibrationDate || undefined}
            disabled={disabled}
            placeholder={t("parameters.hailEal.calibration.datePlaceholder")}
            onChange={(iso) => onChange({ hailCalibrationDate: iso })}
          />
        </div>
      </div>
    </div>
  );
}

export type EditorBindings = {
  parameters: RiskParameters;
  draft: Record<string, string>;
  disabled: boolean;
  label: (field: ParameterField) => string;
  onDraftChange: (key: ParameterKey, value: string) => void;
  onCommit: (
    field: ParameterField,
    raw: string,
    source?: "blur" | "enter",
  ) => void;
  onRevert: (field: ParameterField) => void;
  locale: string;
  errors: Partial<Record<ParameterKey, string>>;
};

const FIELD_BY_KEY = new Map(
  GROUPS.flatMap((g) => g.fields).map((field) => [field.key, field]),
);

/**
 * Reset for one value that differs from the default: the default is in its
 * tooltip, so the row needs no "changed · default …" text (PAR-10).
 */
export function ResetToDefault({
  field,
  bindings,
}: Readonly<{
  field: ParameterField;
  bindings: EditorBindings;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const standard = DEFAULT_RISK_PARAMETERS[field.key];
  if (bindings.parameters[field.key] === standard) return null;
  const shown = `${displayValue(field.key, standard, bindings.locale)}${isPercent(field) ? " %" : ""}`;
  return (
    <HintButton
      type="button"
      variant="ghost"
      size="icon-xs"
      disabled={bindings.disabled}
      aria-label={t("parameters.resetFieldTo", {
        label: bindings.label(field),
        value: shown,
      })}
      onClick={() =>
        bindings.onCommit(
          field,
          displayValue(field.key, standard, bindings.locale),
        )
      }
    >
      <RotateCcw />
    </HintButton>
  );
}

/**
 * Several values of one kind (λ per zone, capacity per zone, p and S per
 * class) as one compact table: a header row and one input row. Errors go
 * under the table, so a message never widens a column.
 */
export function ParameterTable({
  title,
  unit,
  hint,
  columns,
  bindings,
}: Readonly<{
  title: string;
  unit: string;
  hint: string;
  columns: Array<{ id: string; label: string; key: ParameterKey }>;
  bindings: EditorBindings;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const errors = columns.flatMap((c) =>
    bindings.errors[c.key]
      ? [{ key: c.key, text: bindings.errors[c.key]! }]
      : [],
  );
  const changed = columns.some(
    (c) => bindings.parameters[c.key] !== DEFAULT_RISK_PARAMETERS[c.key],
  );
  return (
    <div className="space-y-1">
      <h4 className="text-sm font-semibold">
        {title}{" "}
        <span className="font-normal text-muted-foreground">({unit})</span>
        {changed && (
          <Badge variant="outline" className="ml-2 align-middle">
            {t("parameters.changed")}
          </Badge>
        )}
      </h4>
      <p className="text-xs text-muted-foreground">{hint}</p>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead key={c.id} className="h-8 px-2 text-right">
                {c.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow className="hover:bg-transparent">
            {columns.map((c) => {
              const field = FIELD_BY_KEY.get(c.key)!;
              return (
                <TableCell key={c.id} className="px-2 py-1.5 align-top">
                  <ParameterEditor
                    field={field}
                    label={bindings.label(field)}
                    unit=""
                    value={
                      bindings.draft[c.key] ??
                      displayValue(
                        c.key,
                        bindings.parameters[c.key],
                        bindings.locale,
                      )
                    }
                    locale={bindings.locale}
                    onDraftChange={(value) =>
                      bindings.onDraftChange(c.key, value)
                    }
                    onCommit={(raw, source) =>
                      bindings.onCommit(field, raw, source)
                    }
                    onRevert={() => bindings.onRevert(field)}
                    disabled={bindings.disabled}
                    error={bindings.errors[c.key]}
                    compact
                  />
                  {/* Same height in every cell, so the row stays aligned;
                      only while a value in the table differs, so an
                      unchanged table has no empty band (R-PAR-03). */}
                  {changed && (
                    <div className="flex h-7 justify-end">
                      <ResetToDefault field={field} bindings={bindings} />
                    </div>
                  )}
                </TableCell>
              );
            })}
          </TableRow>
        </TableBody>
      </Table>
      {errors.map((e) => (
        <p
          key={e.key}
          id={`parameter-${e.key}-error`}
          role="alert"
          className="text-sm text-destructive"
        >
          {e.text}
        </p>
      ))}
    </div>
  );
}

/**
 * Frequency (λ per zone), probability (p per class) and severity (S per
 * class) as three compact tables: one input row each, instead of twelve cards.
 */
export function HailEalTables({
  bindings,
}: Readonly<{ bindings: EditorBindings }>): React.JSX.Element {
  const { t } = useTranslation();
  const classes = [
    { id: "small", label: t("parameters.hailEal.small") },
    { id: "medium", label: t("parameters.hailEal.medium") },
    { id: "large", label: t("parameters.hailEal.large") },
  ] as const;
  return (
    <div className="space-y-4">
      <ParameterTable
        bindings={bindings}
        title={t("parameters.hailEal.frequency")}
        unit={t("parameters.units.eventsPerYear")}
        hint={t("parameters.hailEal.frequencyHint")}
        columns={[1, 2, 3, 4, 5, 6].map((zone) => ({
          id: `z${zone}`,
          label: t("dashboard.zoneShort", { zone }),
          key: `hailFrequencyZone${zone}` as ParameterKey,
        }))}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <ParameterTable
          bindings={bindings}
          title={t("parameters.hailEal.probability")}
          unit={t("parameters.units.percent")}
          hint={t("parameters.hailEal.probabilityHint")}
          columns={classes.map((c) => ({
            id: c.id,
            label: c.label,
            key: `hailShare${c.id[0].toUpperCase()}${c.id.slice(1)}` as ParameterKey,
          }))}
        />
        <ParameterTable
          bindings={bindings}
          title={t("parameters.hailEal.severity")}
          unit={t("parameters.units.eurPerVehicle")}
          hint={t("parameters.hailEal.severityHint")}
          columns={classes.map((c) => ({
            id: c.id,
            label: c.label,
            key: `hailSeverity${c.id[0].toUpperCase()}${c.id.slice(1)}Eur` as ParameterKey,
          }))}
        />
      </div>
    </div>
  );
}
