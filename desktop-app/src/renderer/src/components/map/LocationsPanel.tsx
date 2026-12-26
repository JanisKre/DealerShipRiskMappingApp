import { useMapStore } from "@renderer/store/mapStore";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  BriefcaseBusiness,
  CheckSquare,
  ClipboardCheck,
  FileDown,
  Files,
  Loader2,
  RefreshCw,
  ChevronRight,
  MapPinned,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  ShieldOff,
  Trash2,
  X,
} from "lucide-react";
import { notify } from "@renderer/lib/notify";
import {
  REVIEW_STATUSES,
  type AnalyzedDealership,
  type ReviewStatus,
} from "@shared/types";
import { locationReportItem } from "@renderer/components/dashboard/locationReportItem";
import { exportIncludesNotes } from "@renderer/lib/exportOptions";
import { exportLocale } from "@renderer/lib/format";
import {
  dealershipHailZone,
  haversineKm,
  nearbyInsured,
} from "@shared/risk-math";
import { SampleDataMenu } from "@renderer/components/upload/SampleDataMenu";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Input } from "@renderer/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import { PortfolioFilterBar } from "@renderer/components/dashboard/PortfolioFilterBar";
import { ealSortValue } from "@shared/estimates";
import { useFilteredDealerships } from "@renderer/lib/useFilteredDealerships";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { Toggle } from "@renderer/components/ui/toggle";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@renderer/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { cn } from "@renderer/lib/utils";
import {
  businessType,
  unlocatedInputs,
  useAppStore,
} from "@renderer/store/appStore";
import { useWorkDialogStore } from "@renderer/store/workDialogStore";
import {
  matchLocation,
  matchSnippet,
  matchesLocation,
  type LocationSearchMatch,
} from "@renderer/lib/locationSearch";
import { unlocatedReason } from "@renderer/lib/unlocatedReason";
import { allRowsSelected, frozenOrder } from "./mapSelection";
import { LocationRow, type Row, neighborSummaryText } from "./LocationRow";
import { AddLocationField } from "./AddLocationField";
import { DeleteSelectedDialog } from "./DeleteSelectedDialog";
import { BulkReviewDialog } from "./BulkReviewDialog";
import { RelocateDialog } from "@renderer/components/dashboard/detail/RelocateDialog";
import type { DealershipInput } from "@shared/types";

const ADD_ADDRESS_BUTTON_ID = "locations-add-address";

interface Props {
  /** All locations with coordinates (full registry, independent of map text filters). */
  dealerships: AnalyzedDealership[];
  selectedId: string | null;
  /** IDs with an ongoing background analysis (spinner while analysing). */
  analyzingIds: string[];
  onSelect: (id: string) => void;
  onOpenDetails: (id: string) => void;
  /** Optional portfolio upload (CSV/Excel) directly from the header. */
  onUploadFile?: (file: File) => void | Promise<void>;
}

type SortKey = "eal" | "name" | "zone" | "nearby";
/** Rows rendered at first and per "show more" click. */
const PAGE = 100;
/** From this many locations on, search, sort and filter are offered. */
const TOOLS_FROM = 10;
/** Site reports per batch export (each fetches aerial tiles). */
const BULK_REPORTS_MAX = 500;

/** Why a search lists a row whose name did not match (see `matchLocation`). */
function matchHintText(
  t: TFunction,
  d: AnalyzedDealership,
  match: LocationSearchMatch,
  query: string,
): string | undefined {
  switch (match.field) {
    case "name":
      return undefined;
    case "address":
      return d.address;
    case "notes":
      return d.notes
        ? `${t("map.locationsPanel.matchNote")}: ${matchSnippet(d.notes, query)}`
        : undefined;
    default: {
      const value = d[match.field];
      return value ? `${t(`ui.${match.field}`)}: ${value}` : undefined;
    }
  }
}

/**
 * Locations panel: lists all locations with a risk dot and relationship badges.
 * Can be embedded as a floating glass pane (`variant="float"`, default) or as a dock
 * (`variant="dock"`) in a panel.
 */
export function LocationsPanel({
  dealerships,
  selectedId,
  analyzingIds,
  onSelect,
  onOpenDetails,
  onUploadFile,
  variant = "float",
}: Readonly<Props & { variant?: "float" | "dock" }>): React.JSX.Element {
  const { t } = useTranslation();
  const batchRunning = useAppStore((s) => s.analyzing);
  // The same radius as the ring on the map (the parameter), not a fixed
  // 10 km: list and map disagreed once the parameter was changed.
  const accumulationRadiusKm = useAppStore(
    (s) => s.parameters.accumulationRadiusKm,
  );
  // Local instead of in mapStore: a pure UI flap for the row list, decoupled
  // from `locationsPanelOpen` (which only controls whether the entire dock panel in
  // WorkspacePage is collapsed to width 0 via the resizer). Otherwise a click
  // on the chevron in the header would make the entire left dock disappear.
  const [open, setOpen] = useState(true);
  const [adding, setAdding] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const removeDealerships = useAppStore((s) => s.removeDealerships);
  const discardUnlocated = useAppStore((s) => s.discardUnlocatedInput);
  /** The unlocated row whose address is being corrected. */
  const [locating, setLocating] = useState<DealershipInput | null>(null);
  const pendingAnalysis = useAppStore((s) => s.pendingAnalysis);
  const failedInputs = useAppStore((s) => s.failedInputs);
  const analysisErrors = useAppStore((s) => s.analysisErrors);
  const allDealerships = useAppStore((s) => s.dealerships);
  // Imported rows without coordinates are not on the map until the address
  // search placed them; they are listed here so none disappears (UW-07).
  const unlocated = useMemo(
    () =>
      unlocatedInputs({
        pendingAnalysis,
        failedInputs,
        analysisErrors,
        dealerships: allDealerships,
      }),
    [pendingAnalysis, failedInputs, analysisErrors, allDealerships],
  );
  const setInsuredForDealerships = useAppStore(
    (s) => s.setInsuredForDealerships,
  );
  const reanalyzeDealerships = useAppStore((s) => s.reanalyzeDealerships);
  const setReviewDecision = useAppStore((s) => s.setReviewDecision);
  const sessionId = useAppStore((s) => s.sessionId);
  const [exportingReports, setExportingReports] = useState(false);

  // Multi-select for bulk removal — purely local UI state, decoupled from
  // `selectedId` (which drives the map focus / detail subject).
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Status chosen in the bulk menu, waiting for the optional reason.
  const [pendingReviewStatus, setPendingReviewStatus] =
    useState<ReviewStatus | null>(null);
  // Large portfolios: search, sort, the shared portfolio filters, and rows
  // rendered in pages so a 500-row list stays quick and scannable.
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("eal");
  const [showFilters, setShowFilters] = useState(false);
  const [visible, setVisible] = useState(PAGE);
  const filtersActive = useAppStore((s) =>
    Object.values(s.filters).some((v) => v != null),
  );
  const resetFilters = useAppStore((s) => s.resetFilters);
  const searching = query.trim().length > 0;
  const filtered = useFilteredDealerships(dealerships);
  const tools = dealerships.length >= TOOLS_FROM;
  const mixedBusiness = useMemo(() => {
    const types = new Set(dealerships.map(businessType));
    return types.size > 1;
  }, [dealerships]);
  useEffect(() => setVisible(PAGE), [query, sort, filtered]);

  function toggleSelectMode(): void {
    setSelectMode((v) => !v);
    setSelectedIds(new Set());
  }

  // Escape also leaves the selection mode when the focus is nowhere in
  // particular, e.g. on the page after the delete dialog was canceled
  // (R-SHELL-07). Inside the panel its own onKeyDown handles it.
  useEffect(() => {
    if (!selectMode || confirmingDelete) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target && target !== document.body) return;
      setSelectMode(false);
      setSelectedIds(new Set());
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectMode, confirmingDelete]);

  function toggleChecked(id: string): void {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAll(): void {
    // What the list shows (search and filters applied), not the whole book.
    setSelectedIds(new Set(rows.map((row) => row.d.id)));
  }

  function deselectAll(): void {
    setSelectedIds(new Set());
  }

  // Names for the confirmation: what goes, not only how many.
  const selectedNames = useMemo(
    () =>
      allDealerships.filter((d) => selectedIds.has(d.id)).map((d) => d.name),
    [allDealerships, selectedIds],
  );

  function confirmDelete(): void {
    const count = selectedIds.size;
    removeDealerships([...selectedIds]);
    setConfirmingDelete(false);
    setSelectedIds(new Set());
    setSelectMode(false);
    notify.success(t("map.locationsPanel.deleteSelectedToast", { count }));
  }

  /** Runs the analysis again for the selected sites (one batch run). */
  function reanalyzeSelected(): void {
    const ids = [...selectedIds];
    setSelectedIds(new Set());
    notify.info(t("workflow.bulk.reanalyzeStarted", { count: ids.length }));
    void reanalyzeDealerships(ids);
  }

  /** Records the same review status for every selected site. */
  function setSelectedReviewStatus(
    status: ReviewStatus,
    reason?: string,
  ): void {
    const ids = [...selectedIds];
    setReviewDecision(ids, status, reason)
      .then(() =>
        notify.success(
          t("workflow.bulk.reviewStatusSet", {
            count: ids.length,
            status: t(`workflow.review.status.${status}`),
          }),
        ),
      )
      .catch((err: unknown) => notify.failed(err, t("common.saveFailed")));
  }

  /** One site report per selected site, into a folder the user picks. */
  async function exportSelectedReports(combined = false): Promise<void> {
    const state = useAppStore.getState();
    const sites = state.dealerships.filter((d) => selectedIds.has(d.id));
    if (sites.length === 0) return;
    if (sites.length > BULK_REPORTS_MAX) {
      notify.warning(
        t("workflow.bulk.reportsTooMany", { max: BULK_REPORTS_MAX }),
      );
      return;
    }
    setExportingReports(true);
    try {
      const { path, count } = await window.api.exportLocationReports({
        ...(combined ? { combined: true } : {}),
        items: sites.map((d) =>
          locationReportItem(t, d, state.dealerships, state.parameters),
        ),
        locale: exportLocale(),
        includeNotes: await exportIncludesNotes(),
        parameters: state.parameters,
        ...(sessionId ? { sessionId } : {}),
      });
      if (path && count > 0)
        notify.exported("workflow.bulk.reportsExported", path);
    } catch (err) {
      notify.error(t("dashboard.detailDialog.reportFailed"), { cause: err });
    } finally {
      setExportingReports(false);
    }
  }

  function markSelectedInsured(insured: boolean): void {
    const count = selectedIds.size;
    setInsuredForDealerships([...selectedIds], insured);
    setSelectedIds(new Set());
    notify.success(
      t(
        insured
          ? "map.locationsPanel.markInsuredToast"
          : "map.locationsPanel.markNotInsuredToast",
        { count },
      ),
    );
  }

  async function onFileChange(
    e: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = e.target.files?.[0];
    if (file && onUploadFile) await onUploadFile(file);
    if (uploadRef.current) uploadRef.current.value = "";
  }

  const subject = useMemo(
    () => dealerships.find((d) => d.id === selectedId) ?? null,
    [dealerships, selectedId],
  );

  // Rows with relationship info, in the chosen order ("nearby" sorts by
  // distance to the subject). The selected row keeps its place: moving it to
  // the top while the scroll position stayed made it jump out of view.
  const frozenRef = useRef<{ key: string; ids: string[] } | null>(null);
  const matches = useMemo(() => {
    const out = new Map<string, LocationSearchMatch>();
    if (!query.trim()) return out;
    for (const d of filtered) {
      const match = matchLocation(d, query);
      if (match) out.set(d.id, match);
    }
    return out;
  }, [filtered, query]);
  const rows = useMemo<Row[]>(() => {
    const searchActive = query.trim().length > 0;
    // While searching only matches are listed, also when the selected
    // location is not one: it stayed as an unexplained extra row.
    const source = searchActive
      ? filtered.filter((d) => matches.has(d.id))
      : filtered;
    const built = source.map<Row>((d) => {
      const isSubject = subject != null && d.id === subject.id;
      const distanceKm =
        subject && !isSubject
          ? haversineKm(subject.lat, subject.lon, d.lat, d.lon)
          : null;
      return {
        d,
        distanceKm,
        sameGroup: !isSubject && !!subject?.group && d.group === subject.group,
        inRadius: distanceKm != null && distanceKm <= accumulationRadiusKm,
      };
    });
    const by: Record<SortKey, (a: Row, b: Row) => number> = {
      eal: (a, b) => ealSortValue(b.d) - ealSortValue(a.d),
      name: (a, b) => a.d.name.localeCompare(b.d.name),
      zone: (a, b) =>
        (dealershipHailZone(b.d)?.zone ?? 0) -
        (dealershipHailZone(a.d)?.zone ?? 0),
      // The reference location itself is at distance 0 (first row);
      // comparing it as "unknown" put it at an arbitrary place.
      nearby: (a, b) =>
        (a.d.id === subject?.id ? 0 : (a.distanceKm ?? Infinity)) -
        (b.d.id === subject?.id ? 0 : (b.distanceKm ?? Infinity)),
    };
    const order = sort === "nearby" && !subject ? "eal" : sort;
    // While searching the best matches come first; the chosen order breaks
    // ties.
    const relevance = (row: Row): number =>
      searchActive ? (matches.get(row.d.id)?.score ?? 0) : 0;
    const sorted = built.sort(
      (a, b) =>
        relevance(b) - relevance(a) ||
        by[order](a, b) ||
        a.d.name.localeCompare(b.d.name),
    );
    // While a batch runs, results would make rows jump (a site moves up as
    // soon as it has an EAL): keep the order and append new rows (UW-04).
    // A different sort, search or filter re-sorts once.
    const key = `${sort}|${query}|${subject?.id ?? ""}`;
    const previous =
      batchRunning && frozenRef.current?.key === key
        ? frozenRef.current.ids
        : null;
    const ids = frozenOrder(
      previous,
      sorted.map((row) => row.d.id),
    );
    frozenRef.current = batchRunning ? { key, ids } : null;
    const byId = new Map(sorted.map((row) => [row.d.id, row]));
    return ids.map((id) => byId.get(id)).filter((r): r is Row => r != null);
  }, [
    filtered,
    matches,
    subject,
    query,
    sort,
    batchRunning,
    accumulationRadiusKm,
  ]);

  // Matches the portfolio filters hide: said under the search field, so a
  // location the user knows is there does not seem to be missing.
  const hiddenByFilters = useMemo(() => {
    if (!searching || !filtersActive) return 0;
    const shown = new Set(filtered.map((d) => d.id));
    return dealerships.filter(
      (d) => !shown.has(d.id) && matchesLocation(d, query),
    ).length;
  }, [searching, filtersActive, filtered, dealerships, query]);

  // The detail dialog pages through the locations in this order.
  const rowOrder = useMemo(() => rows.map((row) => row.d.id).join("|"), [rows]);
  useEffect(() => {
    useMapStore
      .getState()
      .setLocationsOrder(rowOrder ? rowOrder.split("|") : []);
  }, [rowOrder]);

  // A site selected elsewhere (map, chat) is scrolled into view once: the
  // page of rows grows to include it, then the row is brought into view.
  const listRef = useRef<HTMLDivElement>(null);
  const scrolledForRef = useRef<string | null>(null);
  const selectedIndex = rows.findIndex((row) => row.d.id === selectedId);
  useEffect(() => {
    if (selectedIndex >= visible)
      setVisible(Math.ceil((selectedIndex + 1) / PAGE) * PAGE);
  }, [selectedIndex, visible]);
  useEffect(() => {
    if (!selectedId || scrolledForRef.current === selectedId) return;
    const row = listRef.current?.querySelector(
      `[data-row-id="${CSS.escape(selectedId)}"]`,
    );
    if (!row) return;
    scrolledForRef.current = selectedId;
    row.scrollIntoView({ block: "nearest" });
  }, [selectedId, visible, open]);

  // Compared with what the list shows (search and filters applied).
  const allShownSelected = allRowsSelected(
    selectedIds,
    rows.map((row) => row.d.id),
  );

  // Summary: insured neighbors within the subject's accumulation radius.
  const neighborCount = useMemo(
    () =>
      subject
        ? nearbyInsured(subject, dealerships, accumulationRadiusKm).length
        : 0,
    [subject, dealerships, accumulationRadiusKm],
  );

  return (
    <TooltipProvider>
      <Collapsible
        open={open}
        onOpenChange={setOpen}
        className={cn(
          "flex min-h-0 flex-col overflow-hidden",
          variant === "dock"
            ? "h-full border-r bg-card"
            : "glass rounded-lg border shadow-lg",
          variant === "float" && open && "flex-1",
        )}
        // Escape leaves the selection mode (after a dialog or the search
        // field had their turn).
        onKeyDown={(e) => {
          if (
            e.key === "Escape" &&
            selectMode &&
            !confirmingDelete &&
            !e.defaultPrevented
          ) {
            e.preventDefault();
            toggleSelectMode();
          }
        }}
      >
        {/* Header — always visible, one line. The count never truncates
            (a Badge), only the title; the rarer actions sit in one "More"
            menu so the title has room at the default dock width
            (R-SHELL-01). */}
        <div className="flex shrink-0 items-center gap-1 px-2 py-1.5">
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-w-0 flex-1 justify-start gap-1.5 px-1.5 font-semibold"
            >
              <ChevronRight
                className={cn("transition-transform", open && "rotate-90")}
              />
              <span className="truncate">{t("dashboard.locations")}</span>
              <Badge
                variant="secondary"
                className="shrink-0 font-normal tabular-nums"
              >
                {rows.length === dealerships.length
                  ? dealerships.length
                  : t("map.locationsPanel.countOf", {
                      shown: rows.length,
                      total: dealerships.length,
                    })}
              </Badge>
            </Button>
          </CollapsibleTrigger>
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {onUploadFile && (
              <input
                ref={uploadRef}
                type="file"
                accept=".csv,.tsv,.txt,.xlsx"
                className="hidden"
                onChange={onFileChange}
              />
            )}
            {(onUploadFile || dealerships.length > 0) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <HintButton
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t("ui.moreActions")}
                  >
                    <MoreHorizontal />
                  </HintButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {onUploadFile && (
                    <DropdownMenuItem
                      onSelect={() => uploadRef.current?.click()}
                    >
                      <Paperclip />
                      {t("map.locationsPanel.importPortfolio")}
                    </DropdownMenuItem>
                  )}
                  {dealerships.length > 0 && (
                    <DropdownMenuItem onSelect={toggleSelectMode}>
                      <CheckSquare />
                      {t(
                        selectMode
                          ? "map.locationsPanel.selectModeExit"
                          : "map.locationsPanel.selectModeEnter",
                      )}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <HeaderToggle
              id={ADD_ADDRESS_BUTTON_ID}
              pressed={adding}
              onPressedChange={() => setAdding((v) => !v)}
              label={t("map.locationsPanel.addAddress")}
            >
              <Plus />
            </HeaderToggle>
          </div>
        </div>

        {/* Add address */}
        {adding && (
          <div className="shrink-0 border-t px-2.5 py-2">
            <AddLocationField
              onDone={(added) => {
                setAdding(false);
                // Canceled: back to the button that opened the field. After
                // an add the list takes the focus; on the button its
                // tooltip stayed open over the header (SHL-04).
                if (added) listRef.current?.focus({ preventScroll: true });
                else document.getElementById(ADD_ADDRESS_BUTTON_ID)?.focus();
              }}
            />
          </div>
        )}

        {open && tools && (
          <div className="shrink-0 space-y-1.5 border-t px-2.5 py-2">
            <div className="flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter selects the best match, Escape clears the search.
                    if (e.key === "Enter" && searching && rows.length > 0) {
                      e.preventDefault();
                      onSelect(rows[0].d.id);
                    } else if (e.key === "Escape" && query) {
                      e.preventDefault();
                      setQuery("");
                    }
                  }}
                  aria-keyshortcuts="Enter Escape"
                  placeholder={t("map.locationsPanel.searchPlaceholder")}
                  aria-label={t("map.locationsPanel.search")}
                  className="h-8 pl-7 text-xs"
                />
              </div>
              <HintButton
                type="button"
                size="icon-sm"
                variant={showFilters || filtersActive ? "secondary" : "ghost"}
                className="relative"
                onClick={() => setShowFilters((v) => !v)}
                aria-label={t("map.locationsPanel.filters")}
                aria-expanded={showFilters}
              >
                <SlidersHorizontal />
                {filtersActive && (
                  <span className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
                )}
              </HintButton>
            </div>
            <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
              <SelectTrigger
                className="h-8 w-full min-w-0 text-xs [&>span]:truncate"
                aria-label={t("map.locationsPanel.sortLabel")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="eal">
                  {t("map.locationsPanel.sort.eal")}
                </SelectItem>
                <SelectItem value="zone">
                  {t("map.locationsPanel.sort.zone")}
                </SelectItem>
                <SelectItem value="name">
                  {t("map.locationsPanel.sort.name")}
                </SelectItem>
                {subject && (
                  <SelectItem value="nearby">
                    {t("map.locationsPanel.sort.nearby", {
                      name: subject.name,
                    })}
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
            {batchRunning ? (
              <p className="text-xs text-muted-foreground">
                {t("map.locationsPanel.sortPaused")}
              </p>
            ) : (
              searching && (
                <p className="text-xs text-muted-foreground">
                  {t("map.locationsPanel.searchBestFirst")}
                </p>
              )
            )}
            {hiddenByFilters > 0 && (
              <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                {t("map.locationsPanel.hiddenByFilters", {
                  count: hiddenByFilters,
                })}
                {/* The open filter bar has its own reset button. */}
                {!showFilters && (
                  <Button
                    type="button"
                    variant="link"
                    size="inline"
                    onClick={resetFilters}
                  >
                    {t("ui.resetFilters")}
                  </Button>
                )}
              </p>
            )}
            {showFilters && (
              <PortfolioFilterBar dealerships={dealerships} variant="panel" />
            )}
          </div>
        )}

        <CollapsibleContent className="flex min-h-0 flex-1 flex-col">
          {/* Bulk-selection toolbar: a select-all checkbox with the count,
                then icon actions (R-SHELL-08). The count is never cut; when
                the list is too narrow for both, the icons wrap below it. */}
          {selectMode && (
            <div className="flex shrink-0 flex-wrap items-center gap-1 border-t py-1 pr-1 pl-2.5 text-xs">
              <label className="mr-auto flex shrink-0 items-center gap-2">
                <Checkbox
                  checked={
                    allShownSelected && rows.length > 0
                      ? true
                      : rows.some((row) => selectedIds.has(row.d.id))
                        ? "indeterminate"
                        : false
                  }
                  onCheckedChange={() =>
                    allShownSelected ? deselectAll() : selectAll()
                  }
                  aria-label={t(
                    allShownSelected
                      ? "map.locationsPanel.deselectAll"
                      : "map.locationsPanel.selectAll",
                  )}
                />
                <span
                  className="whitespace-nowrap text-muted-foreground"
                  role="status"
                >
                  {t("map.locationsPanel.selectedCount", {
                    count: selectedIds.size,
                  })}
                </span>
              </label>
              <div className="ml-auto flex items-center gap-1">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <HintButton
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={selectedIds.size === 0}
                      aria-label={t("map.locationsPanel.markAsMenu")}
                    >
                      <BriefcaseBusiness />
                    </HintButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel>
                      {t("map.locationsPanel.markAsMenu")}
                    </DropdownMenuLabel>
                    <DropdownMenuItem
                      onSelect={() => markSelectedInsured(true)}
                    >
                      <ShieldCheck />
                      {t("map.locationsPanel.markInsured")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => markSelectedInsured(false)}
                    >
                      <ShieldOff />
                      {t("map.locationsPanel.markNotInsured")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <HintButton
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={selectedIds.size === 0}
                      aria-label={t("workflow.bulk.reviewStatus")}
                    >
                      <ClipboardCheck />
                    </HintButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel>
                      {t("workflow.bulk.reviewStatus")}
                    </DropdownMenuLabel>
                    {REVIEW_STATUSES.map((status) => (
                      <DropdownMenuItem
                        key={status}
                        onSelect={() => setPendingReviewStatus(status)}
                      >
                        {t(`workflow.review.status.${status}`)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <HintButton
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={selectedIds.size === 0 || batchRunning}
                  onClick={reanalyzeSelected}
                  aria-label={
                    batchRunning
                      ? t("workflow.bulk.reanalyzeBusy")
                      : t("workflow.bulk.reanalyze")
                  }
                >
                  <RefreshCw />
                </HintButton>
                <HintButton
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={selectedIds.size === 0 || exportingReports}
                  onClick={() => void exportSelectedReports()}
                  aria-label={t("workflow.bulk.reports")}
                >
                  {exportingReports ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <FileDown />
                  )}
                </HintButton>
                <HintButton
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={selectedIds.size === 0 || exportingReports}
                  onClick={() => void exportSelectedReports(true)}
                  aria-label={t("workflow.bulk.reportsCombined")}
                >
                  <Files />
                </HintButton>
                <HintButton
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  disabled={selectedIds.size === 0}
                  onClick={() => setConfirmingDelete(true)}
                  aria-label={t("map.locationsPanel.deleteSelected")}
                >
                  <Trash2 />
                </HintButton>
                <HintButton
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  onClick={toggleSelectMode}
                  aria-label={t("map.locationsPanel.selectModeExit")}
                >
                  <X />
                </HintButton>
              </div>
            </div>
          )}

          {/* List */}
          <div
            ref={listRef}
            tabIndex={-1}
            className="min-h-0 flex-1 overflow-y-auto border-t outline-none"
          >
            {/* The selected location's insured neighbors: part of the
                  list (it scrolls away with it) instead of a strip that
                  looked stuck over the rows (R-SHELL-08 / SHL-04). */}
            {subject && !selectMode && (
              <p className="border-b px-2.5 py-1.5 text-xs text-muted-foreground">
                {neighborSummaryText(
                  t,
                  neighborCount,
                  accumulationRadiusKm,
                  subject.name,
                )}
              </p>
            )}
            {unlocated.length > 0 && (
              <ul
                className="divide-y border-b bg-muted/30"
                aria-label={t("map.locationsPanel.unlocatedTitle", {
                  count: unlocated.length,
                })}
              >
                <li className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs font-medium text-muted-foreground">
                  {t("map.locationsPanel.unlocatedTitle", {
                    count: unlocated.length,
                  })}
                  {!batchRunning && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        useWorkDialogStore.getState().show("addresses")
                      }
                    >
                      <Search />
                      {t("work.addresses.title")}
                    </Button>
                  )}
                </li>
                {unlocated.map(({ input, error }) => (
                  <li
                    key={input.id}
                    className="flex items-start gap-2 px-2.5 py-2 text-sm"
                    data-testid="unlocated-row"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{input.name}</div>
                      {input.address && (
                        <div className="truncate text-xs text-muted-foreground">
                          {input.address}
                        </div>
                      )}
                      <div
                        className={cn(
                          "mt-0.5 text-xs",
                          error ? "text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {error
                          ? t("map.locationsPanel.unlocatedFailed", {
                              reason: unlocatedReason(error, t),
                            })
                          : analyzingIds.includes(input.id)
                            ? t("map.locationsPanel.unlocatedSearching")
                            : batchRunning
                              ? t("map.locationsPanel.unlocatedWaiting")
                              : // Stopped or interrupted: nothing is
                                // "about to" happen to this row.
                                t("map.locationsPanel.notAnalyzed")}
                      </div>
                    </div>
                    {(error || !batchRunning) && (
                      <HintButton
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={t("map.locationsPanel.unlocatedLocate")}
                        onClick={() => setLocating(input)}
                      >
                        <Pencil />
                      </HintButton>
                    )}
                    {error && (
                      <HintButton
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={t("map.locationsPanel.unlocatedDiscard")}
                        onClick={() => discardUnlocated(input.id)}
                      >
                        <Trash2 />
                      </HintButton>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {rows.length === 0 && unlocated.length > 0 ? null : rows.length ===
              0 ? (
              dealerships.length > 0 ? (
                <EmptyState
                  compact
                  icon={Search}
                  title={t("map.locationsPanel.noMatches")}
                  action={
                    filtersActive && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={resetFilters}
                      >
                        {t("ui.resetFilters")}
                      </Button>
                    )
                  }
                />
              ) : (
                // The one empty state of an empty portfolio, with its
                // two ways in and the sample data (SHL-02).
                <EmptyState
                  compact
                  icon={MapPinned}
                  title={t("map.page.emptyTitle")}
                  description={t("map.locationsPanel.emptyHint")}
                  action={
                    <>
                      {onUploadFile && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => uploadRef.current?.click()}
                        >
                          <Paperclip />
                          {t("map.locationsPanel.importFileShort")}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setAdding(true)}
                      >
                        <Plus />
                        {t("map.locationsPanel.addAddress")}
                      </Button>
                      {onUploadFile && (
                        <SampleDataMenu onUploadFile={onUploadFile} />
                      )}
                    </>
                  }
                />
              )
            ) : (
              <>
                <ul className="divide-y">
                  {rows.slice(0, visible).map((row) => (
                    <LocationRow
                      key={row.d.id}
                      row={row}
                      selected={row.d.id === selectedId}
                      analyzing={analyzingIds.includes(row.d.id)}
                      batchRunning={batchRunning}
                      showBusiness={mixedBusiness}
                      onSelect={onSelect}
                      onOpenDetails={onOpenDetails}
                      selectMode={selectMode}
                      checked={selectedIds.has(row.d.id)}
                      onToggleCheck={toggleChecked}
                      matchHint={
                        searching && matches.has(row.d.id)
                          ? matchHintText(
                              t,
                              row.d,
                              matches.get(row.d.id)!,
                              query,
                            )
                          : undefined
                      }
                    />
                  ))}
                </ul>
                {rows.length > visible && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full rounded-none border-t"
                    onClick={() => setVisible((v) => v + PAGE)}
                  >
                    {t("map.locationsPanel.showMore", {
                      count: Math.min(PAGE, rows.length - visible),
                      rest: rows.length - visible,
                    })}
                  </Button>
                )}
              </>
            )}
          </div>
        </CollapsibleContent>

        <BulkReviewDialog
          status={pendingReviewStatus}
          count={selectedIds.size}
          onCancel={() => setPendingReviewStatus(null)}
          onConfirm={(status, reason) => {
            setPendingReviewStatus(null);
            setSelectedReviewStatus(status, reason);
          }}
        />
        {locating && (
          <RelocateDialog
            d={locating}
            open
            onOpenChange={() => setLocating(null)}
          />
        )}
        <DeleteSelectedDialog
          open={confirmingDelete}
          count={selectedIds.size}
          names={selectedNames}
          onOpenChange={setConfirmingDelete}
          onConfirm={confirmDelete}
        />
      </Collapsible>
    </TooltipProvider>
  );
}

/** An on/off button of the panel header: a Toggle with its tooltip. */
function HeaderToggle({
  id,
  pressed,
  onPressedChange,
  label,
  children,
}: Readonly<{
  id?: string;
  pressed: boolean;
  onPressedChange: () => void;
  label: string;
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <Toggle
          id={id}
          size="sm"
          pressed={pressed}
          onPressedChange={onPressedChange}
          aria-label={label}
        >
          {children}
        </Toggle>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}
