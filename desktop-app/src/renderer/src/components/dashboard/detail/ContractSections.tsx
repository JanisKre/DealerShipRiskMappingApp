import {
  formatParameterValue,
  parseLocaleNumber,
} from "@renderer/components/parameters/parameterInput";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { notify } from "@renderer/lib/notify";
import { StickyNote } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { DEALERSHIP_NOTES_MAX_LENGTH } from "@shared/constants";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { Textarea } from "@renderer/components/ui/textarea";
import { useAppStore } from "@renderer/store/appStore";
import { eur, formatDateTime, num, pct, uiLocale } from "@renderer/lib/format";
import {
  countedVehicles,
  DECLARED_VALUE_TOLERANCE,
  declaredVsCounted,
  effectiveVehicleCount,
  exposureSource,
} from "@shared/risk-math";

/** Amount fields of the contract tab. */
type AmountKey =
  | "assetValue"
  | "vehicleValueEur"
  | "productLimitEur"
  | "deductibleEur"
  | "declaredVehicles";

/**
 * Shows the stored value in an uncontrolled field that is not being edited
 * (after a save, an import or an undo). The field is never remounted for a
 * new value: a remount during the blur of Tab removed the focused node, and
 * the dialog's focus trap then pulled focus back to the dialog itself.
 */
function showStored(
  el: HTMLInputElement | null,
  text: string,
  keepTyped = false,
): void {
  if (!el || keepTyped || el === document.activeElement) return;
  if (el.value !== text) el.value = text;
}

/**
 * Editable portfolio metadata: business type (existing vs. new business),
 * sales partner, sub-portfolio, group, sum insured (declared value), the
 * site's own vehicle value, maximum indemnity, and deductible. Text and
 * terms write directly to the store (`updateDealershipMeta`); the two
 * values that change the exposure rescore the site
 * (`updateDealershipValues`). Fields commit on blur.
 */
export function PortfolioMetaSection({
  d,
}: {
  d: AnalyzedDealership;
}): React.JSX.Element {
  const { t } = useTranslation();
  const counted = countedVehicles(d.detection);
  const updateMeta = useAppStore((s) => s.updateDealershipMeta);
  const updateValues = useAppStore((s) => s.updateDealershipValues);
  const portfolioVehicleValue = useAppStore(
    (s) => s.parameters.vehicleValueCarEur,
  );

  // Amount fields whose last input could not be read; the stored value stays.
  const [invalidAmounts, setInvalidAmounts] = useState<
    Partial<Record<AmountKey, boolean>>
  >({});
  useEffect(() => setInvalidAmounts({}), [d.id]);

  // The inputs are uncontrolled; the key ties each one to its location, so
  // paging in the dialog never shows (or writes back) the previous
  // location's text. A changed stored value is shown by `showStored`.
  const textField = (
    label: string,
    key:
      | "salesPartner"
      | "subPortfolio"
      | "group"
      | "contractId"
      | "deductibleText",
    maxLength?: number,
  ): React.JSX.Element => (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <Input
        key={`${key}-${d.id}`}
        ref={(el) => showStored(el, d[key] ?? "")}
        defaultValue={d[key] ?? ""}
        maxLength={maxLength}
        onBlur={(e) => {
          const next = e.target.value.trim() || undefined;
          if (next !== (d[key] ?? undefined)) updateMeta(d.id, { [key]: next });
        }}
      />
    </label>
  );

  // Amounts in the UI notation ("3.967.001 €"), read back with the same
  // locale rules as the parameters page (UW-30).
  const amountField = (
    label: string,
    key: AmountKey,
    placeholder?: string,
  ): React.JSX.Element => (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <Label htmlFor={`${key}-${d.id}`} className="text-xs font-normal">
        {label}
      </Label>
      <Input
        id={`${key}-${d.id}`}
        // Remount for another location only; an unreadable entry stays in
        // the field next to its error.
        key={`${key}-${d.id}`}
        ref={(el) =>
          showStored(
            el,
            d[key] != null ? formatParameterValue(d[key], uiLocale()) : "",
            invalidAmounts[key],
          )
        }
        type="text"
        inputMode="decimal"
        aria-invalid={invalidAmounts[key] ? true : undefined}
        aria-describedby={
          invalidAmounts[key] ? `${key}-${d.id}-error` : undefined
        }
        placeholder={placeholder}
        defaultValue={
          d[key] != null ? formatParameterValue(d[key], uiLocale()) : ""
        }
        onBlur={(e) => {
          const raw = e.target.value.replace(/€/g, "").trim();
          // An emptied field removes the amount; anything unreadable keeps
          // the stored one and is marked instead of deleting it silently.
          const typed = raw ? parseLocaleNumber(raw, uiLocale()) : undefined;
          const max =
            key === "vehicleValueEur"
              ? 1e7
              : key === "declaredVehicles"
                ? 1e6
                : 1e12;
          const invalid =
            typed !== undefined &&
            (!Number.isFinite(typed) ||
              typed < 0 ||
              typed > max ||
              (key === "declaredVehicles" && !Number.isInteger(typed)));
          setInvalidAmounts((current) => ({ ...current, [key]: invalid }));
          // A value of 0 is no value: it would price every vehicle at 0 €.
          const n =
            key === "vehicleValueEur" && typed === 0 ? undefined : typed;
          if (invalid || n === d[key]) return;
          if (key === "assetValue" || key === "vehicleValueEur")
            void updateValues(d.id, { [key]: n }).catch((err: unknown) =>
              notify.failed(err, t("common.saveFailed")),
            );
          else updateMeta(d.id, { [key]: n });
        }}
      />
      {invalidAmounts[key] && (
        <p
          id={`${key}-${d.id}-error`}
          role="alert"
          className="text-xs text-destructive"
        >
          {key === "declaredVehicles"
            ? t("dashboard.detailDialog.countInvalid")
            : t("dashboard.detailDialog.amountInvalid")}
        </p>
      )}
    </div>
  );

  return (
    <div className="space-y-3">
      {/* A two-way choice instead of a switch whose label ("Bestand") and
          description ("Neugeschäft") contradicted each other when off. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <Label className="text-sm font-semibold">
            {t("dashboard.detailDialog.businessTypeLabel")}
          </Label>
          <p className="text-xs text-muted-foreground">
            {d.insured
              ? t("dashboard.detailDialog.insuredYesDesc")
              : t("dashboard.detailDialog.insuredNoDesc")}
          </p>
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={d.insured ? "existing" : "new"}
          onValueChange={(v) =>
            v && updateMeta(d.id, { insured: v === "existing" })
          }
        >
          <ToggleGroupItem value="new" className="px-3">
            {t("dashboard.detailDialog.businessNew")}
          </ToggleGroupItem>
          <ToggleGroupItem value="existing" className="px-3">
            {t("dashboard.detailDialog.businessExisting")}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {textField(
          t("dashboard.detailDialog.salesPartnerLabel"),
          "salesPartner",
        )}
        {textField(
          t("dashboard.detailDialog.subPortfolioLabel"),
          "subPortfolio",
        )}
        {textField(t("dashboard.detailDialog.groupLabel"), "group")}
        {textField(t("dashboard.detailDialog.contractIdLabel"), "contractId")}
        {amountField(
          t("dashboard.detailDialog.declaredValueLabel"),
          "assetValue",
        )}
        {amountField(
          t("dashboard.detailDialog.vehicleValueLabel"),
          "vehicleValueEur",
          t("dashboard.detailDialog.vehicleValuePlaceholder", {
            value: formatParameterValue(portfolioVehicleValue, uiLocale()),
          }),
        )}
        {amountField(
          t("dashboard.detailDialog.productLimitLabel"),
          "productLimitEur",
        )}
        {amountField(
          t("dashboard.detailDialog.deductibleLabel"),
          "deductibleEur",
        )}
        {textField(
          t("dashboard.detailDialog.deductibleTextLabel"),
          "deductibleText",
          120,
        )}
        {amountField(
          t("dashboard.detailDialog.declaredVehiclesLabel"),
          "declaredVehicles",
        )}
      </div>
      {d.deductibleText && (
        <p className="text-xs text-warning-foreground">
          {t("dashboard.detailDialog.deductibleTextHint")}
        </p>
      )}
      {d.declaredVehicles != null && counted != null && (
        <p className="text-xs text-muted-foreground">
          {t("dashboard.detailDialog.declaredVehiclesCompare", {
            declared: num(d.declaredVehicles),
            counted: num(counted),
          })}
        </p>
      )}
      <ExposureProvenance d={d} portfolioVehicleValue={portfolioVehicleValue} />
    </div>
  );
}

/**
 * Where the exposure comes from (`exposureSource`) and, with a count and a
 * declared value, the counted exposure against the declared value: a
 * screening hint on possible under- or over-insurance.
 */
function ExposureProvenance({
  d,
  portfolioVehicleValue,
}: Readonly<{
  d: AnalyzedDealership;
  portfolioVehicleValue: number;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  if (!d.risk) return null;
  const source = exposureSource(d.detection, d.assetValue);
  const ownValue = d.vehicleValueEur != null && d.vehicleValueEur > 0;
  const comparison = declaredVsCounted(d);
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <p>
        {t(`dashboard.detailDialog.exposureSource.${source}`, {
          exposure: eur(d.risk.exposureEur),
          vehicles: num(effectiveVehicleCount(d.detection)),
          value: eur(ownValue ? d.vehicleValueEur : portfolioVehicleValue),
          valueSource: t(
            ownValue
              ? "dashboard.detailDialog.valueSourceSite"
              : "dashboard.detailDialog.valueSourceParameter",
          ),
        })}
      </p>
      {comparison && (
        <p className="text-foreground">
          {t(
            `dashboard.detailDialog.countedVsDeclared.${comparison.indication}`,
            {
              counted: eur(comparison.countedEur),
              declared: eur(comparison.declaredEur),
              difference: eur(Math.abs(comparison.differenceEur)),
              share: pct(comparison.differenceShare),
              tolerance: pct(DECLARED_VALUE_TOLERANCE),
            },
          )}{" "}
          <span className="text-muted-foreground">
            {t("dashboard.detailDialog.countedVsDeclared.note")}
          </span>
        </p>
      )}
    </div>
  );
}

/** Pause after typing before notes are saved on their own. */
const NOTES_AUTOSAVE_MS = 800;

/**
 * Free-text underwriting notes for one location, stored with the portfolio.
 * Saved automatically a moment after typing stops, on blur, and when the
 * dialog closes, so there is no save button to forget.
 */
export function NotesSection({
  d,
}: {
  d: AnalyzedDealership;
}): React.JSX.Element {
  const { t } = useTranslation();
  const updateNotes = useAppStore((s) => s.updateDealershipNotes);
  const [draft, setDraft] = useState(d.notes ?? "");
  const [saving, setSaving] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    setDraft(d.notes ?? "");
  }, [d.id, d.notes]);

  // Flush unsaved text on unmount (dialog closed or another location opened).
  useEffect(() => {
    const id = d.id;
    return () => {
      void useAppStore
        .getState()
        .updateDealershipNotes(id, draftRef.current)
        .catch((err: unknown) => {
          console.error("Saving notes on close failed:", err);
        });
    };
  }, [d.id]);

  const dirty = (draft.trim() === "" ? "" : draft) !== (d.notes ?? "");

  async function save(): Promise<void> {
    if (!dirty) return;
    setSaving(true);
    try {
      await updateNotes(d.id, draftRef.current);
    } catch (error) {
      notify.failed(error, t("common.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  // `save` reads the latest draft through the ref; each keystroke restarts
  // the wait.
  const saveLater = useEffectEvent(() => void save());
  useEffect(() => {
    if (!dirty) return;
    const timer = window.setTimeout(() => saveLater(), NOTES_AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, dirty]);

  return (
    <div className="space-y-1.5">
      <Label
        htmlFor={`notes-${d.id}`}
        className="flex items-center gap-1.5 text-sm font-semibold"
      >
        <StickyNote className="size-3.5 text-muted-foreground" />
        {t("dashboard.detailDialog.notesTitle")}
      </Label>
      <Textarea
        id={`notes-${d.id}`}
        value={draft}
        rows={4}
        maxLength={DEALERSHIP_NOTES_MAX_LENGTH}
        placeholder={t("dashboard.detailDialog.notesPlaceholder")}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void save()}
      />
      <p className="text-xs text-muted-foreground">
        {saving || dirty
          ? t("dashboard.detailDialog.notesSaving")
          : !d.notes
            ? t("dashboard.detailDialog.notesEmpty")
            : d.notesUpdatedAt
              ? t("dashboard.detailDialog.notesUpdatedAt", {
                  date: formatDateTime(d.notesUpdatedAt),
                })
              : t("dashboard.detailDialog.notesSaved")}
      </p>
    </div>
  );
}
