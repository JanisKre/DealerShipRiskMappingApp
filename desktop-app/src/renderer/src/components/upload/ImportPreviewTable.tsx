/**
 * The import dialog's row preview: placement, parser notes, duplicates,
 * renewal matches, the address check and inline repairs per row.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Check,
  Loader2,
  MapPin,
  Pencil,
  RefreshCw,
  Search,
  TriangleAlert,
} from "lucide-react";
import { contractValueText } from "@renderer/lib/contractValue";
import { AiRepairButton, RowRepairDiff } from "./RowRepairParts";
import {
  acceptableInGroup,
  ruleRepair,
  type GeocodeLabel,
  type RowRepair,
} from "./rowRepair";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Checkbox } from "@renderer/components/ui/checkbox";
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
import { Input } from "@renderer/components/ui/input";
import {
  geocodePrecision,
  isFlagged,
  isSelectable,
  needsAttention,
  placedByExistingSite,
  type AddressCheckResult,
  type PreviewRow,
} from "./importPreview";
import { localizeImportIssue } from "./importMessages";

/** Preview rows listed at first; more on demand, so the dialog stays light. */
const PREVIEW_PAGE = 50;

/** Skipped rows listed right away; more start folded. */
const SKIPPED_OPEN_MAX = 5;

type AddressCheck = AddressCheckResult;

/**
 * Row-by-row preview before anything is analysed: how each row will be
 * placed, parser notes, duplicates, a tick to leave rows out and an inline
 * fix for name and address. "Check addresses" geocodes the address rows
 * one by one (Nominatim allows one request per second); the results land in
 * the same cache the analysis uses, so nothing is looked up twice.
 */
export function ImportPreviewTable({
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
  const flagged = rows.filter((row) => isFlagged(row, checks[row.row.id]));
  const [onlyFlagged, setOnlyFlagged] = useState(
    () => rows.filter(needsAttention).length > 0,
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", address: "" });
  const [checking, setChecking] = useState(false);
  const [limit, setLimit] = useState(PREVIEW_PAGE);
  // The rows as rendered last, read after the lookups' awaits.
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const cancelRef = useRef(false);
  useEffect(
    () => () => {
      cancelRef.current = true;
    },
    [],
  );

  const filtered = onlyFlagged ? flagged : rows;
  const shown = filtered.slice(0, limit);
  // A matched renewal row keeps its site's position: nothing to look up.
  const toCheck = rows.filter(
    (row) =>
      row.include &&
      row.placement === "address" &&
      !placedByExistingSite(row) &&
      !checks[row.row.id],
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
      // The row may be edited while its lookup runs: an answer for the
      // text it had before must not be shown (or offered as a repair).
      const unchanged = (): boolean => {
        const now = rowsRef.current.find((r) => r.row.id === id)?.row;
        return now?.address === row.row.address && now?.name === row.row.name;
      };
      setChecks((c) => ({ ...c, [id]: { state: "checking" } }));
      try {
        // Same pick as the analysis: name, postcode and house number count.
        const [hit] = await window.api.geocode(
          row.row.address ?? "",
          row.row.name,
        );
        if (!unchanged()) continue;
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
          if (repair && unchanged())
            setRepairs((r) => ({ ...r, [id]: repair }));
        }
      } catch {
        if (unchanged()) setChecks((c) => ({ ...c, [id]: { state: "error" } }));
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
  // Spelling fixes the geocoder confirmed to the house: one decision.
  const groupable = rows.flatMap((row) => {
    const repair = repairs[row.row.id];
    return repair && acceptableInGroup(repair)
      ? [{ id: row.row.id, repair }]
      : [];
  });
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

      {groupable.length > 1 && (
        <Alert>
          <AlertTitle>
            {t("importPreview.repair.groupTitle", { count: groupable.length })}
          </AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{t("importPreview.repair.groupHint")}</p>
            <ul className="max-h-40 space-y-0.5 overflow-y-auto text-xs">
              {groupable.map(({ id, repair }) => (
                <li key={id} className="break-words">
                  {repair.from} → {repair.to}
                </li>
              ))}
            </ul>
            <Button
              size="xs"
              disabled={checking}
              onClick={() => {
                for (const { id, repair } of groupable)
                  acceptRepair(id, repair);
              }}
            >
              <Check />
              {t("importPreview.repair.acceptGroup", {
                count: groupable.length,
              })}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Above the rows: what the file held but the import leaves out, and
          why. A long list starts closed, so the preview stays in view. */}
      {skipped.length > 0 && (
        <Disclosure
          defaultOpen={skipped.length <= SKIPPED_OPEN_MAX}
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
              {/* Narrow, one line; the placement column gets two fifths, so
                  "old → new" contract lines do not break mid-value. */}
              <TableHead className="w-px whitespace-nowrap text-right text-xs">
                {t("importPreview.fileRow")}
              </TableHead>
              <TableHead>{t("importPreview.location")}</TableHead>
              <TableHead className="w-2/5">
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
                ...(row.postcodeWarning
                  ? [
                      row.postcodeWarning.kind === "missing"
                        ? t("importPreview.postcodeMissing")
                        : t("importPreview.postcodeMalformed", {
                            found: row.postcodeWarning.found,
                          }),
                    ]
                  : []),
                ...(row.possibleDuplicateOfRow != null
                  ? [
                      t("importPreview.possibleDuplicateRow", {
                        row: row.possibleDuplicateOfRow,
                      }),
                    ]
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
  const answers = renewal.answers ?? [];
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
      {renewal.changes.length + answers.length === 0 ? (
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
              <span className="whitespace-nowrap">
                {contractValueText(t, change.field, change.before)}
              </span>{" "}
              →{" "}
              <span className="whitespace-nowrap">
                {contractValueText(t, change.field, change.after)}
              </span>
            </li>
          ))}
          {answers.map(({ before, after }) => (
            <li key={after.question} className="break-words">
              <span className="text-muted-foreground">
                {t(`portfolioImport.field.${after.question}`)}:
              </span>{" "}
              {before ? t(`siteQuestions.value.${before.value}`) : "–"} →{" "}
              {t(`siteQuestions.value.${after.value}`)}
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
