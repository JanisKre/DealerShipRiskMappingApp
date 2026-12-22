import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  constructSortFn,
  createColumnHelper,
  createPaginatedRowModel,
  createSortedRowModel,
  flexRender,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type SortingState,
} from "@tanstack/react-table";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  MapPin,
} from "lucide-react";
import { REVIEW_STATUSES, type AnalyzedDealership } from "@shared/types";
import {
  dealershipHailZone,
  effectiveVehicleCount,
  isCountUnavailable,
} from "@shared/risk-math";
import { alertIdSet, generateAlerts } from "@shared/analytics";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@renderer/components/ui/card";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { Input } from "@renderer/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import { Badge } from "@renderer/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { eur, isoDate, num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { DeclinedBadge, EstimateMark, NoEalBadge } from "./EstimateMark";
import {
  countedNoVehicles,
  hasDeclaredExposure,
  ealSortValue,
  estimateReasons,
  hasEalBasis,
} from "./estimates";
import { HailZoneBadge } from "./HailZoneBadge";
import { TileInfo } from "./TileInfo";
import { matchesLocation } from "@renderer/lib/locationSearch";

/**
 * Sorting and pagination. The search box filters the rows before they reach
 * the table, with the same rule as the map's location list (name, address,
 * group, sales partner, sub-portfolio, notes; see `matchLocation`). The
 * table keeps its column sort.
 */
const features = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
});

/** Names sort like a phone book: "bhg Autohandel" between "Autohaus" and "BMW". */
const nameCollator = new Intl.Collator("de", { sensitivity: "base" });
const sortByName = constructSortFn({
  sort: (a: string, b: string) => nameCollator.compare(a, b),
});

const columnHelper = createColumnHelper<typeof features, AnalyzedDealership>();

/** Purely numeric columns are right-aligned with tabular-nums. */
const NUMERIC_COLUMNS = new Set([
  "vehicles",
  "exposure",
  "eal",
  "limit",
  "deductible",
  "ealRate",
]);

/**
 * Columns the user can add through the column chooser (stored in the
 * settings, `tableColumns`); the five standard columns always show.
 */
export const OPTIONAL_COLUMNS = [
  "postcode",
  "limit",
  "deductible",
  "reviewStatus",
  "imageDate",
  "ealRate",
  "contractId",
] as const;
export type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number];

/** German postcode of the address (the last five-digit group), if any. */
export function postcodeOf(address: string | undefined): string | undefined {
  return address?.match(/\b\d{5}\b/g)?.at(-1);
}

/**
 * Hail EAL per mille of the exposure (‰); undefined without a vehicle count
 * or an exposure, so no "0 ‰" stands for a missing figure.
 */
export function ealRatePerMille(d: AnalyzedDealership): number | undefined {
  const exposure = d.risk?.exposureEur ?? 0;
  if (!d.risk || !hasEalBasis(d) || exposure <= 0) return undefined;
  return (d.risk.eal / exposure) * 1000;
}

/** Capture date of the image the vehicles were counted on (YYYY-MM-DD). */
function imageDateOf(d: AnalyzedDealership): string | undefined {
  return d.detection?.imagery?.chosen.capturedAt?.slice(0, 10) ?? undefined;
}

/** Reads the chosen optional columns from the settings and stores changes. */
function useTableColumns(): [
  Set<OptionalColumn>,
  (id: OptionalColumn) => void,
] {
  const { t } = useTranslation();
  const [shown, setShown] = useState<Set<OptionalColumn>>(new Set());
  useEffect(() => {
    let alive = true;
    window.api
      .getSettings()
      .then((settings) => {
        if (!alive) return;
        const known = new Set<string>(OPTIONAL_COLUMNS);
        setShown(
          new Set(
            (settings.tableColumns ?? []).filter((id): id is OptionalColumn =>
              known.has(id),
            ),
          ),
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  function toggle(id: OptionalColumn): void {
    const next = new Set(shown);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setShown(next);
    // In the chooser's order, so the table's column order stays fixed.
    window.api
      .setSettings({
        tableColumns: OPTIONAL_COLUMNS.filter((c) => next.has(c)),
      })
      .catch((err: unknown) => notify.failed(err, t("common.saveFailed")));
  }
  return [shown, toggle];
}
/**
 * Dropped as the dashboard gets narrower (assistant open, small window), so
 * name, zone and hail EAL always stay in view: vehicles go first, then
 * exposure.
 */
/** The order the table opens in, and returns to after the third click. */
const DEFAULT_SORTING: SortingState = [{ id: "eal", desc: true }];

const NARROW_HIDDEN: Record<string, string> = {
  vehicles: "hidden @5xl:table-cell",
  exposure: "hidden @4xl:table-cell",
};

/**
 * Sortable and searchable portfolio table (@tanstack/react-table) as a
 * dashboard tile. The search only narrows this table; the portfolio filters
 * above the tiles apply to every tile. Clicking a row opens the detail
 * dialog (via `onSelect`).
 */
export function DealershipTable({
  dealerships,
  portfolio,
  onSelect,
  onShowOnMap,
  onOrderChange,
  highlightIds,
}: {
  dealerships: AnalyzedDealership[];
  /** The whole portfolio when `dealerships` is a filtered selection. */
  portfolio?: AnalyzedDealership[];
  onSelect: (d: AnalyzedDealership) => void;
  /** Opens the location on the map (icon button per row). */
  onShowOnMap?: (d: AnalyzedDealership) => void;
  /** Ids in the table's sorted and searched order (detail dialog arrows). */
  onOrderChange?: (ids: string[]) => void;
  highlightIds?: string[] | null;
}): React.JSX.Element {
  const { t } = useTranslation();
  const [sorting, setSortingState] = useState<SortingState>(DEFAULT_SORTING);
  // A column's third click clears its sort; the table then goes back to
  // its default order (hail EAL, highest first), not to the import order.
  const setSorting = (
    updater: SortingState | ((old: SortingState) => SortingState),
  ): void =>
    setSortingState((old) => {
      const next = typeof updater === "function" ? updater(old) : updater;
      return next.length > 0 ? next : DEFAULT_SORTING;
    });
  const [filter, setFilter] = useState("");
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 25 });
  const parameters = useAppStore((s) => s.parameters);
  const [shownColumns, toggleColumn] = useTableColumns();

  const alertIds = useMemo(
    () => alertIdSet(generateAlerts(dealerships, parameters, portfolio)),
    [dealerships, parameters, portfolio],
  );
  const searched = useMemo(
    () => dealerships.filter((d) => matchesLocation(d, filter)),
    [dealerships, filter],
  );

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("name", {
          header: t("ui.name"),
          sortFn: sortByName,
          // The name is the row's keyboard target: Tab reaches it, Enter
          // opens the details (the whole row stays clickable).
          cell: (info) => (
            <span className="flex items-center gap-1.5 font-medium">
              {alertIds.has(info.row.original.id) && (
                <Tooltip delayDuration={150}>
                  <TooltipTrigger asChild>
                    <AlertTriangle
                      role="img"
                      aria-label={t("dashboard.table.alertIcon")}
                      className="size-3.5 shrink-0 text-warning-foreground"
                    />
                  </TooltipTrigger>
                  <TooltipContent>
                    {t("dashboard.table.alertIcon")}
                  </TooltipContent>
                </Tooltip>
              )}
              <Button
                variant="link"
                size="inline"
                className="text-left whitespace-normal text-foreground"
                aria-label={t("dashboard.table.openDetails", {
                  name: info.getValue(),
                })}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(info.row.original);
                }}
              >
                {info.getValue()}
              </Button>
              <DeclinedBadge d={info.row.original} />
            </span>
          ),
        }),
        columnHelper.accessor((d) => dealershipHailZone(d)?.zone ?? 0, {
          id: "zone",
          header: t("dashboard.hailZone"),
          cell: (info) => {
            const zone = info.getValue();
            if (!info.row.original.risk) return <PendingLabel />;
            if (zone === 0) return "–";
            const estimated =
              dealershipHailZone(info.row.original)?.source === "estimated";
            return <HailZoneBadge zone={zone} estimated={estimated} />;
          },
        }),
        columnHelper.accessor((d) => effectiveVehicleCount(d.detection), {
          id: "vehicles",
          header: t("common.vehicles"),
          cell: (info) =>
            // No image to count on is not a count of 0.
            info.row.original.risk &&
            !isCountUnavailable(info.row.original.detection) ? (
              <Estimated d={info.row.original}>
                {num(info.getValue())}
              </Estimated>
            ) : (
              "–"
            ),
        }),
        columnHelper.accessor((d) => d.risk?.exposureEur ?? 0, {
          id: "exposure",
          header: t("dashboard.totalExposure"),
          cell: (info) =>
            info.row.original.risk ? (
              <Estimated d={info.row.original}>
                {eur(info.getValue())}
              </Estimated>
            ) : (
              "–"
            ),
        }),
        // Sort key, not the figure: counted sites by EAL, then sites
        // without a vehicle count by exposure (`ealSortValue`).
        columnHelper.accessor(ealSortValue, {
          id: "eal",
          header: t("dashboard.hailEal"),
          cell: (info) => {
            const d = info.row.original;
            if (!d.risk) return "–";
            if (!hasEalBasis(d))
              return (
                <NoEalBadge
                  zeroCounted={countedNoVehicles(d)}
                  noImage={isCountUnavailable(d.detection)}
                  declaredExposure={hasDeclaredExposure(d)}
                />
              );
            return <Estimated d={d}>{eur(d.risk.eal)}</Estimated>;
          },
        }),
        ...(shownColumns.has("ealRate")
          ? [
              columnHelper.accessor((d) => ealRatePerMille(d) ?? -1, {
                id: "ealRate",
                header: t("workflow.table.ealRate"),
                cell: (info) => {
                  const rate = ealRatePerMille(info.row.original);
                  return rate == null ? "–" : `${num(rate, 2)} ‰`;
                },
              }),
            ]
          : []),
        ...(shownColumns.has("postcode")
          ? [
              columnHelper.accessor((d) => postcodeOf(d.address) ?? "", {
                id: "postcode",
                header: t("workflow.table.postcode"),
                cell: (info) => info.getValue() || "–",
              }),
            ]
          : []),
        ...(shownColumns.has("contractId")
          ? [
              columnHelper.accessor((d) => d.contractId ?? "", {
                id: "contractId",
                header: t("workflow.table.contractId"),
                cell: (info) => info.getValue() || "–",
              }),
            ]
          : []),
        ...(shownColumns.has("limit")
          ? [
              columnHelper.accessor((d) => d.productLimitEur ?? -1, {
                id: "limit",
                header: t("workflow.table.limit"),
                cell: (info) =>
                  info.row.original.productLimitEur == null
                    ? "–"
                    : eur(info.row.original.productLimitEur),
              }),
            ]
          : []),
        ...(shownColumns.has("deductible")
          ? [
              columnHelper.accessor((d) => d.deductibleEur ?? -1, {
                id: "deductible",
                header: t("workflow.table.deductible"),
                cell: (info) =>
                  info.row.original.deductibleEur == null
                    ? "–"
                    : eur(info.row.original.deductibleEur),
              }),
            ]
          : []),
        ...(shownColumns.has("reviewStatus")
          ? [
              columnHelper.accessor(
                (d) => REVIEW_STATUSES.indexOf(d.review?.status ?? "open"),
                {
                  id: "reviewStatus",
                  header: t("workflow.table.reviewStatus"),
                  cell: (info) => {
                    const status = info.row.original.review?.status;
                    return status ? (
                      <Badge variant="outline" className="font-normal">
                        {t(`workflow.review.status.${status}`)}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {t("workflow.review.status.open")}
                      </span>
                    );
                  },
                },
              ),
            ]
          : []),
        ...(shownColumns.has("imageDate")
          ? [
              columnHelper.accessor((d) => imageDateOf(d) ?? "", {
                id: "imageDate",
                header: t("workflow.table.imageDate"),
                cell: (info) =>
                  info.getValue() ? isoDate(info.getValue()) : "–",
              }),
            ]
          : []),
        columnHelper.display({
          id: "actions",
          header: "",
          cell: (info) =>
            onShowOnMap ? (
              <HintButton
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground hover:text-primary"
                aria-label={t("ui.showOnMap")}
                side="left"
                onClick={(e) => {
                  e.stopPropagation();
                  onShowOnMap(info.row.original);
                }}
              >
                <MapPin className="size-4" />
              </HintButton>
            ) : null,
        }),
      ]),
    [alertIds, onSelect, onShowOnMap, t, shownColumns],
  );

  const table = useTable({
    features,
    data: searched,
    columns,
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    autoResetPageIndex: false,
  });
  const matching = searched.length;
  const orderKey = table
    .getSortedRowModel()
    .rows.map((row) => row.original.id)
    .join("\n");
  useEffect(() => {
    onOrderChange?.(orderKey ? orderKey.split("\n") : []);
  }, [orderKey, onOrderChange]);
  const pageCount = table.getPageCount();
  // Fewer rows (a filter changed elsewhere) can leave the page past the end.
  if (pagination.pageIndex > 0 && pagination.pageIndex >= pageCount)
    setPagination((p) => ({ ...p, pageIndex: Math.max(0, pageCount - 1) }));

  const highlight = highlightIds ? new Set(highlightIds) : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5 text-base">
          {t("dashboard.tiles.table")}
          <TileInfo topic="table" label={t("dashboard.tiles.table")} />
        </CardTitle>
        <CardDescription>{t("dashboard.table.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-2">
          <Input
            type="search"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              // A new search starts on the first page.
              setPagination((p) => ({ ...p, pageIndex: 0 }));
            }}
            placeholder={t("dashboard.table.search")}
            aria-label={t("dashboard.table.search")}
            className="max-w-xs"
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <HintButton
                variant="outline"
                size="icon-sm"
                className="ml-auto"
                aria-label={t("workflow.table.columns")}
              >
                <Columns3 className="size-4" />
              </HintButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>
                {t("workflow.table.columns")}
              </DropdownMenuLabel>
              {OPTIONAL_COLUMNS.map((id) => (
                <DropdownMenuCheckboxItem
                  key={id}
                  checked={shownColumns.has(id)}
                  onCheckedChange={() => toggleColumn(id)}
                  onSelect={(e) => e.preventDefault()}
                >
                  {t(`workflow.table.${id}`)}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((hg) => (
                <TableRow key={hg.id}>
                  {hg.headers.map((header) => {
                    const numeric = NUMERIC_COLUMNS.has(header.column.id);
                    const sorted = header.column.getIsSorted();
                    const canSort = header.column.getCanSort();
                    const SortIcon =
                      sorted === "asc"
                        ? ArrowUp
                        : sorted === "desc"
                          ? ArrowDown
                          : ArrowUpDown;
                    return (
                      <TableHead
                        key={header.id}
                        className={`${numeric ? "text-right" : ""} ${
                          NARROW_HIDDEN[header.column.id] ?? ""
                        }`}
                        aria-sort={
                          !canSort
                            ? undefined
                            : sorted === "asc"
                              ? "ascending"
                              : sorted === "desc"
                                ? "descending"
                                : "none"
                        }
                      >
                        {header.isPlaceholder || !canSort ? null : (
                          // The shadcn data-table header: a ghost button
                          // flush with the column's text edge.
                          <Button
                            variant="ghost"
                            size="xs"
                            className={`gap-1 font-medium ${
                              numeric ? "-mr-2 flex-row-reverse" : "-ml-2"
                            } ${sorted ? "text-foreground" : "text-muted-foreground"}`}
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            {flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                            <SortIcon
                              aria-hidden
                              className={`size-3 ${sorted ? "" : "opacity-50"}`}
                            />
                          </Button>
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  onClick={() => onSelect(row.original)}
                  className={`cursor-pointer ${
                    highlight?.has(row.original.id)
                      ? "bg-primary/10"
                      : "even:bg-muted/30"
                  }`}
                >
                  {row.getAllCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className={`${
                        NUMERIC_COLUMNS.has(cell.column.id)
                          ? "text-right tabular-nums"
                          : ""
                      } ${NARROW_HIDDEN[cell.column.id] ?? ""}`}
                    >
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
              {table.getRowModel().rows.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={columns.length}
                    className="text-center text-muted-foreground"
                  >
                    {t("ui.noMatches")}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {matching > PAGE_SIZES[0] && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {t("dashboard.table.range", {
                from: pagination.pageIndex * pagination.pageSize + 1,
                to: Math.min(
                  matching,
                  (pagination.pageIndex + 1) * pagination.pageSize,
                ),
                count: matching,
              })}
            </span>
            <div className="flex items-center gap-2">
              <Select
                value={String(pagination.pageSize)}
                onValueChange={(v) =>
                  setPagination({ pageIndex: 0, pageSize: Number(v) })
                }
              >
                <SelectTrigger
                  className="h-8 w-auto gap-2 text-xs"
                  aria-label={t("dashboard.table.rowsPerPage")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZES.map((size) => (
                    <SelectItem key={size} value={String(size)}>
                      {t("dashboard.table.perPage", { count: size })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <HintButton
                variant="outline"
                size="icon-sm"
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
                aria-label={t("dashboard.table.previousPage")}
              >
                <ChevronLeft className="size-4" />
              </HintButton>
              <span className="tabular-nums">
                {t("dashboard.table.page", {
                  page: pagination.pageIndex + 1,
                  pages: pageCount,
                })}
              </span>
              <HintButton
                variant="outline"
                size="icon-sm"
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
                aria-label={t("dashboard.table.nextPage")}
              >
                <ChevronRight className="size-4" />
              </HintButton>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const PAGE_SIZES = [25, 50, 100];

/** A figure with the "≈" mark when it is an estimate. */
function Estimated({
  d,
  children,
}: Readonly<{
  d: AnalyzedDealership;
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <>
      <EstimateMark reasons={estimateReasons(d)} />
      {children}
    </>
  );
}

/** Not analysed yet: no figure to show, rather than a misleading "0 €". */
function PendingLabel(): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <span className="text-xs text-muted-foreground">
      {t("dashboard.table.pending")}
    </span>
  );
}
