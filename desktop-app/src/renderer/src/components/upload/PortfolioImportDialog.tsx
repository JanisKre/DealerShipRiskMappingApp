import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { notify } from "@renderer/lib/notify";
import {
  Check,
  FilePlus2,
  FolderInput,
  Loader2,
  MapPin,
  Pencil,
  RefreshCw,
  Search,
  TriangleAlert,
} from "lucide-react";
import { contractValueText } from "@renderer/lib/contractValue";
import type { ImportResult } from "@shared/types";
import type { ColumnOverrides } from "@shared/import-fields";
import { ColumnAssignment } from "./ColumnAssignment";
import { ImportAssumptions } from "./ImportAssumptions";
import { AiRepairButton, RowRepairDiff } from "./RowRepairParts";
import { ruleRepair, type GeocodeLabel, type RowRepair } from "./rowRepair";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import {
  RadioGroup,
  RadioGroupItem,
} from "@renderer/components/ui/radio-group";
import { Toggle } from "@renderer/components/ui/toggle";
import { Disclosure } from "@renderer/components/common/Disclosure";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { cn } from "@renderer/lib/utils";
import { type ImportBusinessMode, useAppStore } from "@renderer/store/appStore";
import {
  buildPreviewRows,
  editPreviewRow,
  geocodePrecision,
  isSelectable,
  needsAttention,
  skippedIssues,
  type PreviewRow,
} from "./importPreview";
import { portfolioName } from "@renderer/lib/portfolioName";
import { decodeImportText, type TextEncodingName } from "./decodeText";
import {
  isBrokenWorkbookError,
  localizeImportIssue,
  looksLikeTable,
} from "./importMessages";

interface PendingImport {
  fileName: string;
  result: ImportResult;
  /** File content, kept to parse it again with columns assigned by hand. */
  source:
    | { kind: "csv"; content: string; encoding: TextEncodingName }
    | { kind: "xlsx"; base64: string };
  overrides: ColumnOverrides;
}

/** File types the parser reads; anything else is refused with that list. */
const IMPORTABLE_FILE = /\.(csv|tsv|txt|xlsx)$/i;
/** One toast for the messages before the dialog opens (see `startImport`). */
const IMPORT_TOAST_ID = "portfolio-import";

/**
 * Reads a CSV/TSV with encoding detection (UTF-8, UTF-16, Windows-1252);
 * null for a binary file.
 */
async function csvSource(file: File): Promise<PendingImport["source"] | null> {
  const decoded = decodeImportText(await file.arrayBuffer());
  return decoded.ok
    ? { kind: "csv", content: decoded.text, encoding: decoded.encoding }
    : null;
}

function parseSource(
  source: PendingImport["source"],
  overrides?: ColumnOverrides,
): Promise<ImportResult> {
  return source.kind === "xlsx"
    ? window.api.parseXlsx(source.base64, overrides)
    : window.api.parseCsv(source.content, overrides);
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

/** Preview rows listed at first; more on demand, so the dialog stays light. */
const PREVIEW_PAGE = 50;

/**
 * Portfolio upload: parses the CSV/TSV/Excel file, then asks where the rows
 * go (a new portfolio named after the file, or the current one) and whether
 * they are existing or new business before analyzing them. Shared by the
 * start page and the location list.
 */
export function usePortfolioImport(onImported?: () => void): {
  startImport: (file: File) => Promise<void>;
  dialog: React.JSX.Element;
} {
  const { t } = useTranslation();
  const setImportReport = useAppStore((s) => s.setImportReport);
  const [pending, setPending] = useState<PendingImport | null>(null);
  // The import whose analysis is still running: reported once it is done.
  const watched = useRef<{
    sessionId: string | null;
    name: string;
    count: number;
  } | null>(null);

  useEffect(
    () =>
      useAppStore.subscribe((state, previous) => {
        const watch = watched.current;
        if (!watch || !previous.analyzing || state.analyzing) return;
        watched.current = null;
        // Canceled, or another portfolio opened meanwhile: nothing to report.
        if (
          previous.analysisCancelRequested ||
          state.analysisCancelRequested ||
          state.sessionId !== watch.sessionId
        )
          return;
        const failed = Object.keys(state.analysisErrors).length;
        notify.success(
          t("portfolioImport.analysisDone", {
            count: watch.count,
            name: watch.name,
          }),
          failed > 0
            ? {
                description: t("portfolioImport.analysisFailedSome", {
                  count: failed,
                }),
              }
            : undefined,
        );
      }),
    [t],
  );

  async function startImport(file: File): Promise<void> {
    // Each cause gets its own sentence: an empty file, a file type the
    // parser does not read, a file without location rows (IMP-04). They
    // share one toast id: a second attempt replaces the first message, and
    // opening the dialog removes it, so no stale message covers the
    // dialog's own (inline) reasons (R-SHELL-05).
    const id = IMPORT_TOAST_ID;
    if (!IMPORTABLE_FILE.test(file.name)) {
      notify.error(t("portfolioImport.unsupportedType"), {
        id,
        description: t("portfolioImport.supportedTypes"),
      });
      return;
    }
    if (file.size === 0) {
      notify.error(t("portfolioImport.emptyFile"), { id });
      return;
    }
    try {
      const isXlsx = /\.xlsx$/i.test(file.name);
      const source: PendingImport["source"] | null = isXlsx
        ? {
            kind: "xlsx",
            base64: arrayBufferToBase64(await file.arrayBuffer()),
          }
        : await csvSource(file);
      if (!source) {
        notify.error(t("portfolioImport.notText"), {
          id,
          description: t("portfolioImport.supportedTypes"),
        });
        return;
      }
      if (source.kind === "csv" && source.content.trim() === "") {
        notify.error(t("portfolioImport.emptyFile"), { id });
        return;
      }
      // Plain text without any column separator (a note saved as .txt):
      // not a table, so said as such before the parser reports "no rows"
      // (R-SHELL-06).
      if (source.kind === "csv" && !looksLikeTable(source.content)) {
        notify.error(t("portfolioImport.notTable"), {
          id,
          description: t("portfolioImport.supportedTypes"),
        });
        return;
      }
      const result = await parseSource(source);
      if (result.rows.length === 0) {
        setImportReport(result.report);
        if (result.report.totalRows === 0)
          notify.warning(t("portfolioImport.noRows"), {
            id,
            description: t("portfolioImport.noRowsHint"),
          });
        else
          notify.warning(
            t("portfolioImport.allRowsSkipped", {
              count: result.report.totalRows,
            }),
            { id, description: t("portfolioImport.allRowsSkippedHint") },
          );
        return;
      }
      notify.dismiss(id);
      setPending({ fileName: file.name, result, source, overrides: {} });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // The technical reason stays available, below a plain explanation;
      // a file that is no workbook gets just that sentence (UW-17).
      if (isBrokenWorkbookError(message))
        notify.error(t("portfolioImport.notExcel"), { id });
      else
        notify.error(t("portfolioImport.parseFailedTitle"), {
          id,
          description: `${t("portfolioImport.parseFailedHint")} ${t("portfolioImport.parseFailed", { error: message })}`,
        });
    }
  }

  /** Parses the file again with the assigned columns; edits in the preview start over. */
  async function remap(overrides: ColumnOverrides): Promise<void> {
    if (!pending) return;
    try {
      const result = await parseSource(pending.source, overrides);
      setPending({ ...pending, result, overrides });
    } catch (error) {
      notify.error(t("portfolioImport.parseFailedTitle"), { cause: error });
    }
  }

  const dialog = (
    <Dialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) setPending(null);
      }}
    >
      {/* The body scrolls; header and footer (the import button) stay in
          view at any window height. */}
      <DialogContent
        className="flex max-h-[90vh] max-w-3xl flex-col overflow-hidden"
        onEscapeKeyDown={keepOpenWhileEditing}
      >
        {pending && (
          <ImportForm
            key={JSON.stringify(pending.overrides)}
            pending={pending}
            onRemap={remap}
            onClose={() => setPending(null)}
            onDone={(imported) => {
              setPending(null);
              watched.current = imported;
              onImported?.();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );

  return { startImport, dialog };
}

/**
 * Escape inside an inline row edit cancels that edit, not the whole import.
 * Radix listens for Escape on the document in the capture phase, so the
 * input's own `stopPropagation` comes too late; the dialog has to opt out.
 */
function keepOpenWhileEditing(event: KeyboardEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest("[data-inline-edit]")) event.preventDefault();
}

function ImportForm({
  pending,
  onRemap,
  onClose,
  onDone,
}: {
  pending: PendingImport;
  onRemap: (overrides: ColumnOverrides) => Promise<void>;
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
  const intoCurrent = currentCount > 0 && (target === "current" || renewing);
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
    [base, overrides],
  );
  const selected = preview.filter((row) => row.include);
  const placeable = preview.filter(isSelectable);
  const skipped = useMemo(
    () => skippedIssues(report.issues, result.rowNumbers),
    [report.issues, result.rowNumbers],
  );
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

  const showTarget = currentCount > 0;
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
        : !business
          ? t("portfolioImport.businessRequired")
          : null;

  /**
   * Closes right away: the rows show up as pins immediately and the
   * analysis runs in the background, so `importPortfolio` (which resolves
   * once the rows are in) is not awaited by the dialog.
   */
  function confirm(): void {
    if (!business || blockedBy) return;
    onClose();
    void runImport(business);
  }

  async function runImport(mode: ImportBusinessMode): Promise<void> {
    const count = selected.length;
    try {
      const skipped = await importPortfolio({
        rows: selected.map((row) => row.row),
        target: currentCount === 0 ? "current" : target,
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
            }
          : {}),
        name,
        business: mode,
        report,
        ...(assumptionsEditable ? { parameters: assumptions } : {}),
      });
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
              <OptionCard
                id="portfolio-import-target-renew"
                value="renew"
                selected={target === "renew"}
                icon={<RefreshCw className="size-4" />}
                title={t("workflow.renewal.target")}
                description={t("workflow.renewal.targetDesc")}
              />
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
            {t("portfolioImport.businessTitle")}
          </div>
          <RadioGroup
            aria-labelledby="portfolio-import-business"
            aria-required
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
      </div>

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
            : t("portfolioImport.confirm", { count: selected.length })}
        </Button>
      </DialogFooter>
    </>
  );
}

type AddressCheck =
  | { state: "checking" }
  | { state: "found"; label: string }
  | { state: "notFound" }
  | { state: "error" };

/**
 * Row-by-row preview before anything is analysed: how each row will be
 * placed, parser notes, duplicates, a tick to leave rows out and an inline
 * fix for name and address. "Check addresses" geocodes the address rows
 * one by one (Nominatim allows one request per second); the results land in
 * the same cache the analysis uses, so nothing is looked up twice.
 */
function ImportPreviewTable({
  rows,
  skipped,
  onPatch,
  onToggleAll,
}: Readonly<{
  rows: PreviewRow[];
  skipped: Array<{ row: number; message: string }>;
  onPatch: (
    id: string,
    patch: { name?: string; address?: string; include?: boolean },
  ) => void;
  onToggleAll: (include: boolean) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [checks, setChecks] = useState<Record<string, AddressCheck>>({});
  // Corrected addresses the geocoder found for rows it did not find; a row
  // changes only when the user accepts one (shared/address-repair.ts).
  const [repairs, setRepairs] = useState<Record<string, RowRepair>>({});
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  // Rows the address check placed only roughly count as needing a look.
  const flagged = rows.filter((row) => {
    if (needsAttention(row)) return true;
    const check = checks[row.row.id];
    return (
      check?.state === "notFound" ||
      (check?.state === "found" &&
        geocodePrecision(row.row.address ?? "", check.label).kind !== "exact")
    );
  });
  const [onlyFlagged, setOnlyFlagged] = useState(
    () => rows.filter(needsAttention).length > 0,
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", address: "" });
  const [checking, setChecking] = useState(false);
  const [limit, setLimit] = useState(PREVIEW_PAGE);
  const cancelRef = useRef(false);
  useEffect(
    () => () => {
      cancelRef.current = true;
    },
    [],
  );

  const filtered = onlyFlagged ? flagged : rows;
  const shown = filtered.slice(0, limit);
  const toCheck = rows.filter(
    (row) => row.include && row.placement === "address" && !checks[row.row.id],
  );
  // Rows that cannot be placed can never be ticked: they do not count,
  // or the header box would never read "all" and could not untick.
  const selectable = rows.filter(isSelectable);
  const allIncluded =
    selectable.length > 0 && selectable.every((row) => row.include);

  async function checkAddresses(): Promise<void> {
    cancelRef.current = false;
    setChecking(true);
    for (const row of toCheck) {
      if (cancelRef.current) break;
      const id = row.row.id;
      setChecks((c) => ({ ...c, [id]: { state: "checking" } }));
      try {
        // Same pick as the analysis: name, postcode and house number count.
        const [hit] = await window.api.geocode(
          row.row.address ?? "",
          row.row.name,
        );
        setChecks((c) => ({
          ...c,
          [id]: hit
            ? { state: "found", label: hit.label }
            : { state: "notFound" },
        }));
        // Not found: the fixed repair rules first, each candidate geocoded.
        if (!hit && !dismissed.has(id)) {
          const repair = await ruleRepair(
            row.row.address ?? "",
            geocodeLabel(row.row.name),
            () => cancelRef.current,
          );
          if (repair) setRepairs((r) => ({ ...r, [id]: repair }));
        }
      } catch {
        setChecks((c) => ({ ...c, [id]: { state: "error" } }));
      }
    }
    setChecking(false);
  }

  function startEdit(row: PreviewRow): void {
    setEditingId(row.row.id);
    setDraft({ name: row.row.name, address: row.row.address ?? "" });
  }
  /** The first geocoder hit's label (ranked by the row's name). */
  function geocodeLabel(name?: string): GeocodeLabel {
    return async (query) => {
      const [hit] = await window.api.geocode(query, name);
      return hit?.label ?? null;
    };
  }
  // Rows still not found and without a suggestion: the optional AI step.
  const unrepaired = rows.flatMap((row) =>
    checks[row.row.id]?.state === "notFound" &&
    !repairs[row.row.id] &&
    !dismissed.has(row.row.id) &&
    row.row.address
      ? [{ id: row.row.id, address: row.row.address.slice(0, 300) }]
      : [],
  );
  function dropRepair(id: string): void {
    setRepairs((r) => {
      const next = { ...r };
      delete next[id];
      return next;
    });
  }
  function acceptRepair(id: string, repair: RowRepair): void {
    onPatch(id, { address: repair.to });
    setChecks((c) => ({ ...c, [id]: { state: "found", label: repair.label } }));
    dropRepair(id);
  }
  function dismissRepair(id: string): void {
    setDismissed((d) => new Set(d).add(id));
    dropRepair(id);
  }

  function commitEdit(id: string): void {
    onPatch(id, { name: draft.name, address: draft.address });
    dropRepair(id);
    setChecks((c) => {
      const next = { ...c };
      delete next[id];
      return next;
    });
    setEditingId(null);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto text-sm font-semibold">
          {t("importPreview.title")}
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {t("importPreview.selected", {
              selected: rows.filter((r) => r.include).length,
              total: rows.length,
            })}
          </span>
        </div>
        {flagged.length > 0 && (
          <Toggle
            size="sm"
            variant="outline"
            className="px-2 text-xs"
            pressed={onlyFlagged}
            onPressedChange={(pressed) => {
              setOnlyFlagged(pressed);
              setLimit(PREVIEW_PAGE);
            }}
          >
            <TriangleAlert className="size-3.5" />
            {t("importPreview.onlyFlagged", { count: flagged.length })}
          </Toggle>
        )}
        {!checking && (
          <AiRepairButton
            rows={unrepaired}
            geocode={geocodeLabel()}
            onRepairs={(found) => setRepairs((r) => ({ ...r, ...found }))}
          />
        )}
        {checking ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              cancelRef.current = true;
            }}
          >
            <Loader2 className="size-3.5 animate-spin" />
            {t("importPreview.stopCheck")}
          </Button>
        ) : (
          toCheck.length > 0 && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => void checkAddresses()}
            >
              <Search className="size-3.5" />
              {t("importPreview.checkAddresses", { count: toCheck.length })}
            </Button>
          )
        )}
      </div>

      {/* No scroll area of its own: the dialog body is the one scroll. */}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <Checkbox
                  checked={allIncluded}
                  onCheckedChange={(v) => onToggleAll(v === true)}
                  aria-label={t("importPreview.toggleAll")}
                />
              </TableHead>
              <TableHead className="w-16 whitespace-normal text-right text-xs leading-tight">
                {t("importPreview.fileRow")}
              </TableHead>
              <TableHead>{t("importPreview.location")}</TableHead>
              <TableHead className="w-48">
                {t("importPreview.placement")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={4}
                  className="py-4 text-center text-xs text-muted-foreground"
                >
                  {t("importPreview.nothingFlagged")}
                </TableCell>
              </TableRow>
            )}
            {shown.map((row) => {
              const id = row.row.id;
              const check = checks[id];
              const notes = [
                ...(row.duplicateOfExisting
                  ? [
                      t("importPreview.duplicateExisting", {
                        name: row.duplicateOfExisting,
                      }),
                    ]
                  : []),
                ...(row.duplicateOfRow != null
                  ? [
                      t("importPreview.duplicateRow", {
                        row: row.duplicateOfRow,
                      }),
                    ]
                  : []),
                ...(row.coordinateWarning &&
                row.renewal?.match.kind !== "matched"
                  ? [t(`importPreview.coords.${row.coordinateWarning}`)]
                  : []),
                ...(row.renewal?.match.kind === "ambiguous"
                  ? [
                      t(`workflow.renewal.ambiguous.${row.renewal.match.by}`, {
                        count: row.renewal.match.count,
                      }),
                    ]
                  : []),
                ...row.issues.map((issue) =>
                  localizeImportIssue(t, issue.message),
                ),
              ];
              return (
                <TableRow key={id} className={row.include ? "" : "opacity-60"}>
                  <TableCell className="align-top">
                    <Checkbox
                      checked={row.include}
                      disabled={!isSelectable(row)}
                      onCheckedChange={(v) =>
                        onPatch(id, { include: v === true })
                      }
                      aria-label={t("importPreview.include", {
                        name: row.row.name,
                      })}
                    />
                  </TableCell>
                  <TableCell className="align-top text-right text-xs tabular-nums text-muted-foreground">
                    {row.sourceRow ?? ""}
                  </TableCell>
                  <TableCell className="min-w-0 whitespace-normal align-top">
                    {editingId === id ? (
                      <div className="space-y-1" data-inline-edit>
                        <Input
                          autoFocus
                          value={draft.name}
                          aria-label={t("importPreview.nameLabel")}
                          onChange={(e) =>
                            setDraft((v) => ({ ...v, name: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitEdit(id);
                            }
                            if (e.key === "Escape") {
                              e.stopPropagation();
                              setEditingId(null);
                            }
                          }}
                          className="h-8 text-sm"
                        />
                        <Input
                          value={draft.address}
                          aria-label={t("importPreview.addressLabel")}
                          placeholder={t("importPreview.addressLabel")}
                          onChange={(e) =>
                            setDraft((v) => ({ ...v, address: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitEdit(id);
                            }
                            if (e.key === "Escape") {
                              e.stopPropagation();
                              setEditingId(null);
                            }
                          }}
                          className="h-8 text-sm"
                        />
                        <div className="flex gap-1">
                          <Button size="xs" onClick={() => commitEdit(id)}>
                            {t("importPreview.apply")}
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => setEditingId(null)}
                          >
                            {t("common.cancel")}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-1">
                        <div className="min-w-0 flex-1">
                          <div className="break-words text-sm font-medium">
                            {row.row.name}
                          </div>
                          <div className="break-words text-xs text-muted-foreground">
                            {row.row.address ?? t("importPreview.noAddress")}
                          </div>
                          {notes.length > 0 && (
                            <ul className="mt-0.5 space-y-0.5 text-xs text-warning-foreground">
                              {notes.map((note) => (
                                <li key={note}>{note}</li>
                              ))}
                            </ul>
                          )}
                          {repairs[id] && (
                            <RowRepairDiff
                              repair={repairs[id]}
                              onAccept={() => acceptRepair(id, repairs[id])}
                              onDismiss={() => dismissRepair(id)}
                            />
                          )}
                        </div>
                        <HintButton
                          size="icon-xs"
                          variant="ghost"
                          className="text-muted-foreground"
                          onClick={() => startEdit(row)}
                          aria-label={t("importPreview.edit", {
                            name: row.row.name,
                          })}
                        >
                          <Pencil />
                        </HintButton>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-normal align-top text-xs">
                    {row.renewal?.match.kind === "matched" ? (
                      <RenewalCell row={row} />
                    ) : (
                      <PlacementCell row={row} check={check} />
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {filtered.length > shown.length && (
        <Button
          variant="ghost"
          size="sm"
          className="w-full"
          onClick={() => setLimit((n) => n + PREVIEW_PAGE)}
        >
          {t("importPreview.showMore", {
            count: Math.min(PREVIEW_PAGE, filtered.length - shown.length),
          })}
        </Button>
      )}

      {/* Open: dropped rows (exact repeats, rows without a name) are listed
          with their reason instead of hiding behind a count (UW-18). */}
      {skipped.length > 0 && (
        <Disclosure
          defaultOpen
          title={t("importPreview.skippedRows", {
            count: new Set(skipped.map((s) => s.row)).size,
          })}
        >
          <ul className="space-y-0.5 text-xs">
            {skipped.map((issue, index) => (
              <li key={`${issue.row}-${index}`}>
                <span className="tabular-nums text-muted-foreground">
                  {t("importPreview.rowLabel", { row: issue.row })}
                </span>{" "}
                {localizeImportIssue(t, issue.message)}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  );
}

/** A renewal row: which site it updates, how it was matched, what changes. */
function RenewalCell({
  row,
}: Readonly<{ row: PreviewRow }>): React.JSX.Element {
  const { t } = useTranslation();
  const renewal = row.renewal;
  if (renewal?.match.kind !== "matched") return <></>;
  return (
    <div className="space-y-0.5">
      <span className="flex items-start gap-1 text-success">
        <RefreshCw className="mt-px size-3.5 shrink-0" />
        <span className="min-w-0 break-words">
          {t(`workflow.renewal.matchedBy.${renewal.match.by}`, {
            name: renewal.existingName ?? "",
          })}
        </span>
      </span>
      {renewal.changes.length === 0 ? (
        <span className="block text-muted-foreground">
          {t("workflow.renewal.noChanges")}
        </span>
      ) : (
        <ul className="space-y-0.5">
          {renewal.changes.map((change) => (
            <li key={change.field} className="break-words">
              <span className="text-muted-foreground">
                {t(`portfolioImport.field.${change.field}`)}:
              </span>{" "}
              {contractValueText(t, change.field, change.before)} →{" "}
              {contractValueText(t, change.field, change.after)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PlacementCell({
  row,
  check,
}: Readonly<{ row: PreviewRow; check?: AddressCheck }>): React.JSX.Element {
  const { t } = useTranslation();
  if (row.placement === "coordinates") {
    return (
      <span className="inline-flex items-center gap-1 text-success">
        <MapPin className="size-3.5 shrink-0" />
        {t("importPreview.fromFile")}
      </span>
    );
  }
  if (row.placement === "missing") {
    return (
      <span className="inline-flex items-center gap-1 text-destructive">
        <TriangleAlert className="size-3.5 shrink-0" />
        {t("importPreview.cannotPlace")}
      </span>
    );
  }
  if (!check)
    return (
      <span className="text-muted-foreground">
        {t("importPreview.willGeocode")}
      </span>
    );
  if (check.state === "checking")
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" />
        {t("importPreview.checking")}
      </span>
    );
  if (check.state === "found") {
    const precision = geocodePrecision(row.row.address ?? "", check.label);
    if (precision.kind === "exact")
      return (
        <span className="flex items-start gap-1 text-success">
          <Check className="mt-px size-3.5 shrink-0" />
          <span className="line-clamp-2 break-words">{check.label}</span>
        </span>
      );
    // Found, but only roughly: such sites often get an estimated circle.
    return (
      <span className="flex items-start gap-1 text-warning-foreground">
        <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" />
        <span className="min-w-0">
          <span className="block font-medium">
            {precision.kind === "postcodeDiffers"
              ? t("importPreview.postcodeDiffers", {
                  requested: precision.requested,
                  found: precision.found,
                })
              : t("importPreview.streetOnly", {
                  number: precision.houseNumber,
                })}
          </span>
          <span className="line-clamp-2 break-words text-muted-foreground">
            {check.label}
          </span>
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-destructive">
      <TriangleAlert className="size-3.5 shrink-0" />
      {check.state === "notFound"
        ? t("importPreview.notFound")
        : t("importPreview.checkFailed")}
    </span>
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
      <span className="min-w-0">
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

/** ArrayBuffer -> base64 (for XLSX transport over IPC). */
function arrayBufferToBase64(buf: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
