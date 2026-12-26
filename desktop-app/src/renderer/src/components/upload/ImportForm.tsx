import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { notify } from "@renderer/lib/notify";
import { FilePlus2, FolderInput, RefreshCw } from "lucide-react";
import type { ImportResult } from "@shared/types";
import type { ColumnOverrides } from "@shared/import-fields";
import { ColumnAssignment } from "./ColumnAssignment";
import { ImportAssumptions } from "./ImportAssumptions";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  RadioGroup,
  RadioGroupItem,
} from "@renderer/components/ui/radio-group";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import { Label } from "@renderer/components/ui/label";
import { cn } from "@renderer/lib/utils";
import { type ImportBusinessMode, useAppStore } from "@renderer/store/appStore";
import {
  buildPreviewRows,
  editPreviewRow,
  isSelectable,
  skippedIssues,
  withAddressHints,
} from "./importPreview";
import { NO_USAGE } from "@shared/agent-runs";
import { matchRenewalRows, missingSites } from "@shared/renewal";
import { DeleteSelectedDialog } from "@renderer/components/map/DeleteSelectedDialog";
import { MissingSites } from "./MissingSites";
import { portfolioName } from "@renderer/lib/portfolioName";
import { saveComparisonSnapshot } from "@renderer/lib/comparisonSnapshot";
import { rememberColumns } from "./columnMemory";
import type { TextEncodingName } from "./decodeText";
import { ImportPreviewTable } from "./ImportPreviewTable";

export interface PendingImport {
  fileName: string;
  result: ImportResult;
  /** The assignment comes from an earlier import of the same layout. */
  recalled?: boolean;
  /** File content, kept to parse it again with columns assigned by hand. */
  source:
    | { kind: "csv"; content: string; encoding: TextEncodingName }
    | { kind: "xlsx"; base64: string };
  overrides: ColumnOverrides;
}

/** Mapped fields shown in the dialog, in display order. */
const MAPPED_FIELDS = [
  "name",
  "address",
  "lat",
  "lon",
  "assetValue",
  "insured",
  "productLimitEur",
  "deductibleEur",
  "deductibleText",
  "vehicleValueEur",
  "declaredVehicles",
  "hailNet",
  "canopy",
  "parkingStructure",
  "website",
  "contractId",
  "salesPartner",
  "subPortfolio",
  "group",
] as const;

/** Whether some column of the file can place a row on the map. */
function hasLocationColumn(mapping: Record<string, string | null>): boolean {
  return Boolean(
    mapping.address ||
    mapping.street ||
    mapping.postalCode ||
    mapping.city ||
    (mapping.lat && mapping.lon),
  );
}

/**
 * The import dialog's body: detected columns, target portfolio, business
 * type, assumptions and the row preview, with the import button.
 */
export function ImportForm({
  pending,
  onRemap,
  onSheet,
  onClose,
  onDone,
}: {
  pending: PendingImport;
  onRemap: (overrides: ColumnOverrides) => Promise<void>;
  /** Reads another sheet of the workbook. */
  onSheet: (sheet: string) => Promise<void>;
  onClose: () => void;
  /** After a confirmed import: the portfolio and rows to report on. */
  onDone: (imported: {
    sessionId: string | null;
    name: string;
    count: number;
  }) => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const importPortfolio = useAppStore((s) => s.importPortfolio);
  const analyzing = useAppStore((s) => s.analyzing);
  const currentName = useAppStore((s) => s.sessionName);
  const existing = useAppStore((s) => s.dealerships);
  const currentParameters = useAppStore((s) => s.parameters);
  const [assumptions, setAssumptions] = useState(currentParameters);
  const currentCount = existing.length;
  // Rows still waiting for a position belong to the open portfolio too: with
  // only such rows the import must ask where to go, not join them silently.
  const waitingCount = useAppStore((s) => s.pendingAnalysis.length);
  const occupied = currentCount > 0 || waitingCount > 0;
  const { result, fileName } = pending;
  const { report, rows } = result;
  const businessColumn = report.columnMapping.insured ?? null;
  const locationColumn = hasLocationColumn(report.columnMapping);

  const [target, setTarget] = useState<"new" | "current" | "renew">("new");
  const [name, setName] = useState(() => fileName.replace(/\.[^.]+$/, ""));
  const [business, setBusiness] = useState<ImportBusinessMode | null>(
    businessColumn ? "file" : null,
  );
  // Saved portfolio names: a second one with the same name is allowed, but
  // said before it happens.
  const [savedNames, setSavedNames] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    window.api
      .listSessions()
      .then((sessions) => {
        if (alive) setSavedNames(sessions.map((s) => s.name.trim()));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const renewing = currentCount > 0 && target === "renew";
  const intoCurrent = occupied && (target === "current" || renewing);
  // A filled portfolio keeps its parameters; a new or empty one starts
  // from what the assumptions step says.
  const assumptionsEditable = !intoCurrent;

  // Preview rows: duplicates against the portfolio only count when the rows
  // go into it. Edits and ticks are kept per row across that switch.
  const base = useMemo(
    () =>
      buildPreviewRows(
        rows,
        result.rowNumbers,
        report.issues,
        intoCurrent ? existing : [],
        renewing ? "renew" : "add",
      ),
    [rows, result.rowNumbers, report.issues, intoCurrent, existing, renewing],
  );
  const [overrides, setOverrides] = useState<
    Record<string, { name?: string; address?: string; include?: boolean }>
  >({});
  const preview = useMemo(
    () =>
      withAddressHints(
        base.map((row) => {
          const o = overrides[row.row.id];
          if (!o) return row;
          const edited =
            o.name !== undefined || o.address !== undefined
              ? editPreviewRow(row, { name: o.name, address: o.address })
              : row;
          return o.include === undefined
            ? edited
            : { ...edited, include: o.include && isSelectable(edited) };
        }),
      ),
    [base, overrides],
  );
  const selected = preview.filter((row) => row.include);
  const placeable = preview.filter(isSelectable);
  // In a renewal the matched rows update their site; only the others are
  // new sites, and only those need a business type from the dialog.
  const renewedCount = renewing
    ? selected.filter((row) => row.renewal?.match.kind === "matched").length
    : 0;
  const freshCount = selected.length - renewedCount;
  const needsBusiness = !renewing || freshCount > 0;
  const skipped = useMemo(
    () => skippedIssues(report.issues, result.rowNumbers),
    [report.issues, result.rowNumbers],
  );
  // Portfolio sites the renewal file does not name (possible departures).
  // They stay unless the user ticks them and confirms the removal.
  const missing = useMemo(
    () =>
      renewing
        ? missingSites(rows, matchRenewalRows(rows, existing), existing)
        : [],
    [renewing, rows, existing],
  );
  const [departed, setDeparted] = useState<ReadonlySet<string>>(new Set());
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const leaving = missing.filter((d) => departed.has(d.id));
  const patchRow = (
    id: string,
    patch: { name?: string; address?: string; include?: boolean },
  ): void =>
    setOverrides((current) => ({
      ...current,
      [id]: { ...current[id], ...patch },
    }));

  const fromFile = useMemo(() => {
    let existing = 0;
    let fresh = 0;
    for (const row of rows) {
      if (row.insured === true) existing++;
      else if (row.insured === false) fresh++;
    }
    return { existing, fresh, unknown: rows.length - existing - fresh };
  }, [rows]);

  const mapped = MAPPED_FIELDS.flatMap((field) => {
    const column = report.columnMapping[field];
    return column ? [{ field, column }] : [];
  });

  const showTarget = occupied;
  const intoNew = target === "new" || !showTarget;
  const nameTaken =
    intoNew &&
    name.trim() !== "" &&
    savedNames.some((n) => n.toLowerCase() === name.trim().toLowerCase());

  // One reason, the first that applies, next to the disabled button.
  const blockedBy: string | null = analyzing
    ? t("portfolioImport.waitForAnalysis")
    : placeable.length === 0
      ? t("portfolioImport.noPlaceableRows")
      : selected.length === 0
        ? t("portfolioImport.noneSelected")
        : !business && needsBusiness
          ? t("portfolioImport.businessRequired")
          : null;

  /**
   * Closes right away: the rows show up as pins immediately and the
   * analysis runs in the background, so `importPortfolio` (which resolves
   * once the rows are in) is not awaited by the dialog.
   */
  function confirm(): void {
    if (blockedBy) return;
    if (leaving.length > 0 && !confirmRemoval) {
      setConfirmRemoval(true);
      return;
    }
    // A renewal without new sites needs no choice: the updated sites keep
    // their business type ("file" leaves every row as the file has it).
    const mode = business ?? (needsBusiness ? null : "file");
    if (!mode) return;
    onClose();
    void runImport(mode);
  }

  async function runImport(mode: ImportBusinessMode): Promise<void> {
    const count = selected.length;
    let snapshot: { id: string; name: string } | null = null;
    if (renewing) {
      // The renewal overwrites last year's contract data and, with it, the
      // only basis for a comparison. Without a saved state nothing changes.
      try {
        snapshot = await saveComparisonSnapshot(t);
      } catch (error) {
        notify.error(t("workflow.renewal.snapshotFailed"), { cause: error });
        return;
      }
    }
    try {
      const skipped = await importPortfolio({
        rows: selected.map((row) => row.row),
        target: occupied ? target : "current",
        ...(renewing
          ? {
              renewMatches: Object.fromEntries(
                selected.flatMap((row) =>
                  row.renewal?.match.kind === "matched"
                    ? [
                        [
                          row.row.id,
                          {
                            existingId: row.renewal.match.existingId,
                            by: row.renewal.match.by,
                          },
                        ],
                      ]
                    : [],
                ),
              ),
              ...(leaving.length > 0
                ? { removeIds: leaving.map((d) => d.id) }
                : {}),
            }
          : {}),
        name,
        business: mode,
        report,
        ...(assumptionsEditable ? { parameters: assumptions } : {}),
      });
      rememberColumns(report.columns ?? [], pending.overrides);
      if (snapshot) {
        const now = new Date().toISOString();
        // The work that follows, on the dashboard's work status until the
        // user ends it (components/work/RenewalDialog.tsx).
        useAppStore.getState().recordRun({
          id: crypto.randomUUID(),
          kind: "renewal",
          status: "paused",
          startedAt: now,
          updatedAt: now,
          startedBy: "person",
          ai: false,
          done: 0,
          total: 0,
          usage: NO_USAGE,
          renewal: {
            baselineId: snapshot.id,
            missing: missing
              .filter((d) => !departed.has(d.id))
              .map((d) => d.id),
          },
        });
        await useAppStore.getState().saveSession();
      }
      const state = useAppStore.getState();
      const shownName = portfolioName(state.sessionName, t);
      const renewed = renewing
        ? selected.filter((row) => row.renewal?.match.kind === "matched")
        : [];
      const added = Math.max(0, count - renewed.length - skipped);
      notify.success(
        renewing
          ? t("workflow.renewal.done", {
              count: renewed.length,
              changed: renewed.filter((row) => row.renewal?.changes.length)
                .length,
              added,
            })
          : t("portfolioImport.done", { count: added, name: shownName }),
        {
          description: [
            skipped > 0
              ? t("start.duplicatesSkipped", { count: skipped })
              : null,
            leaving.length > 0
              ? t("workflow.renewal.removed", { count: leaving.length })
              : null,
            snapshot
              ? t("workflow.renewal.snapshotSaved", { name: snapshot.name })
              : null,
            state.analyzing ? t("portfolioImport.analysisRunning") : null,
          ]
            .filter(Boolean)
            .join(" "),
        },
      );
      onDone({ sessionId: state.sessionId, name: shownName, count: added });
    } catch (error) {
      notify.failed(error, t("common.importFailed"));
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("portfolioImport.title")}</DialogTitle>
        <DialogDescription>
          {t("portfolioImport.summary", {
            file: fileName,
            importable: placeable.length,
            total: report.totalRows,
          })}
          {report.skippedRows > 0 &&
            ` ${t("portfolioImport.skipped", { count: report.skippedRows })}`}
          {pending.source.kind === "csv" &&
            pending.source.encoding === "windows-1252" &&
            ` ${t("portfolioImport.encodingWindows1252")}`}
          {report.warnings.some((w) => w.startsWith("No header row")) &&
            ` ${t("portfolioImport.noHeader")}`}
        </DialogDescription>
      </DialogHeader>

      {/* One scroll area: required choices first, the long preview last. */}
      <div className="-mx-1 min-h-0 flex-1 space-y-5 overflow-y-auto px-1 pb-1">
        {!locationColumn && (
          <Alert variant="destructive">
            <AlertTitle>{t("portfolioImport.noLocationColumn")}</AlertTitle>
            <AlertDescription>
              {t("portfolioImport.noLocationColumnHint")}
            </AlertDescription>
          </Alert>
        )}

        {report.sheet && report.sheet.tables.length > 1 && (
          <Alert variant="warning">
            <AlertTitle>
              {t("portfolioImport.sheets.title", {
                count: report.sheet.tables.length,
              })}
            </AlertTitle>
            <AlertDescription>
              {t("portfolioImport.sheets.hint")}
            </AlertDescription>
            <Select
              value={report.sheet.name}
              onValueChange={(sheet) => void onSheet(sheet)}
            >
              <SelectTrigger
                className="mt-2 max-w-full"
                aria-label={t("portfolioImport.sheets.label")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {report.sheet.tables.map((sheet) => (
                  <SelectItem key={sheet.name} value={sheet.name}>
                    {t("portfolioImport.sheets.option", {
                      name: sheet.name,
                      count: sheet.rows,
                    })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Alert>
        )}

        <div className="space-y-1.5">
          <div className="text-sm font-semibold">
            {t("portfolioImport.detectedColumns")}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {mapped.map(({ field, column }) => (
              <Badge key={field} variant="outline" className="font-normal">
                <span className="text-muted-foreground">
                  {t(`portfolioImport.field.${field}`)}
                </span>
                &nbsp;← {column}
              </Badge>
            ))}
          </div>
          {!report.columnMapping.productLimitEur &&
            !report.columnMapping.deductibleEur && (
              <p className="text-xs text-muted-foreground">
                {t("portfolioImport.noTermsColumns")}
              </p>
            )}
          {(report.columns ?? [])
            .filter((c) => c.notice === "annualLimit")
            .map((c) => (
              <p key={c.name} className="text-xs text-warning-foreground">
                {t("portfolioImport.annualLimitColumn", { column: c.name })}
              </p>
            ))}
          {pending.recalled && (
            <p className="text-xs text-muted-foreground">
              {t("portfolioImport.assign.recalled")}
            </p>
          )}
          <ColumnAssignment
            columns={report.columns ?? []}
            overrides={pending.overrides}
            onApply={onRemap}
            defaultOpen={!locationColumn}
          />
        </div>

        {showTarget && (
          <div className="space-y-2">
            <div id="portfolio-import-target" className="text-sm font-semibold">
              {t("portfolioImport.targetTitle")}
            </div>
            <RadioGroup
              aria-labelledby="portfolio-import-target"
              value={target}
              onValueChange={(value) =>
                setTarget(value as "new" | "current" | "renew")
              }
              className="gap-2 sm:grid-cols-3"
            >
              <OptionCard
                id="portfolio-import-target-new"
                value="new"
                selected={target === "new"}
                icon={<FilePlus2 className="size-4" />}
                title={t("portfolioImport.targetNew")}
              />
              <OptionCard
                id="portfolio-import-target-current"
                value="current"
                selected={target === "current"}
                icon={<FolderInput className="size-4" />}
                title={t("portfolioImport.targetCurrent", {
                  name: portfolioName(currentName, t),
                })}
              />
              {/* Only located sites can be matched and updated. */}
              {currentCount > 0 && (
                <OptionCard
                  id="portfolio-import-target-renew"
                  value="renew"
                  selected={target === "renew"}
                  icon={<RefreshCw className="size-4" />}
                  title={t("workflow.renewal.target")}
                  description={t("workflow.renewal.targetDesc")}
                />
              )}
            </RadioGroup>
          </div>
        )}

        {intoNew && (
          <div className="space-y-1.5">
            <Label htmlFor="portfolio-import-name">
              {t("portfolioImport.nameLabel")}
            </Label>
            <Input
              id="portfolio-import-name"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
            {nameTaken && (
              <p className="text-xs text-muted-foreground">
                {t("portfolioImport.nameTaken")}
              </p>
            )}
          </div>
        )}

        <div className="space-y-2">
          <div id="portfolio-import-business" className="text-sm font-semibold">
            {renewing
              ? t("portfolioImport.businessTitleRenewal")
              : t("portfolioImport.businessTitle")}
          </div>
          {renewing && (
            <p className="text-xs text-muted-foreground">
              {t("portfolioImport.businessRenewalHint")}
            </p>
          )}
          <RadioGroup
            aria-labelledby="portfolio-import-business"
            aria-required={needsBusiness}
            value={business ?? ""}
            onValueChange={(value) => setBusiness(value as ImportBusinessMode)}
            className="gap-2"
          >
            {businessColumn && (
              <OptionCard
                id="portfolio-import-business-file"
                value="file"
                selected={business === "file"}
                title={t("portfolioImport.businessFile", {
                  column: businessColumn,
                })}
                description={t("portfolioImport.businessFileCounts", {
                  existing: fromFile.existing,
                  fresh: fromFile.fresh,
                  unknown: fromFile.unknown,
                })}
              />
            )}
            <OptionCard
              id="portfolio-import-business-existing"
              value="existing"
              selected={business === "existing"}
              title={t("portfolioImport.businessExisting")}
              description={t("portfolioImport.businessExistingDesc")}
            />
            <OptionCard
              id="portfolio-import-business-new"
              value="new"
              selected={business === "new"}
              title={t("portfolioImport.businessNew")}
              description={t("portfolioImport.businessNewDesc")}
            />
          </RadioGroup>
        </div>

        <ImportAssumptions
          value={assumptions}
          onChange={setAssumptions}
          editable={assumptionsEditable}
          onLeave={onClose}
        />

        <ImportPreviewTable
          rows={preview}
          skipped={skipped}
          onPatch={patchRow}
          onToggleAll={(include) =>
            setOverrides((current) => {
              const next = { ...current };
              for (const row of preview)
                next[row.row.id] = { ...next[row.row.id], include };
              return next;
            })
          }
        />

        {missing.length > 0 && (
          <MissingSites
            sites={missing}
            departed={departed}
            onChange={setDeparted}
          />
        )}
      </div>

      <DeleteSelectedDialog
        open={confirmRemoval}
        count={leaving.length}
        names={leaving.map((d) => d.name)}
        onOpenChange={setConfirmRemoval}
        onConfirm={confirm}
      />

      <DialogFooter className="gap-2 sm:items-center">
        {blockedBy && (
          // Next to the disabled button: why it cannot be pressed yet.
          <span
            className="text-xs text-muted-foreground sm:mr-auto"
            id="portfolio-import-blocked"
          >
            {blockedBy}
          </span>
        )}
        <Button variant="outline" onClick={onClose}>
          {t("portfolioImport.cancel")}
        </Button>
        <Button
          disabled={blockedBy !== null}
          aria-describedby={blockedBy ? "portfolio-import-blocked" : undefined}
          onClick={confirm}
        >
          {selected.length === 0
            ? t("portfolioImport.confirmNone")
            : renewing && renewedCount > 0
              ? freshCount > 0
                ? t("portfolioImport.confirmRenewal", {
                    renewed: renewedCount,
                    fresh: freshCount,
                  })
                : t("portfolioImport.confirmRenewalOnly", {
                    count: renewedCount,
                  })
              : t("portfolioImport.confirm", { count: selected.length })}
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * One described choice of a RadioGroup: the whole card is the label, so a
 * click anywhere selects it; arrow keys move between the cards.
 */
function OptionCard({
  id,
  value,
  selected,
  title,
  description,
  icon,
}: {
  id: string;
  value: string;
  selected: boolean;
  title: string;
  description?: string;
  icon?: React.ReactNode;
}): React.JSX.Element {
  return (
    <Label
      htmlFor={id}
      className={cn(
        "flex w-full cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm font-normal leading-snug transition-colors hover:bg-muted/50",
        selected && "border-primary bg-primary/5",
      )}
    >
      <RadioGroupItem id={id} value={value} className="mt-0.5" />
      {icon && <span className="mt-0.5 text-muted-foreground">{icon}</span>}
      {/* A long portfolio name in the title wraps inside the card. */}
      <span className="min-w-0 wrap-anywhere">
        <span className="block font-medium">{title}</span>
        {description && (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {description}
          </span>
        )}
      </span>
    </Label>
  );
}
