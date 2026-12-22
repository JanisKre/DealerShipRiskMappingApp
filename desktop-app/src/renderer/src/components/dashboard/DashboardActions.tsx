import { eur, exportLocale } from "@renderer/lib/format";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  Download,
  GitCompare,
  ListChecks,
  ScanSearch,
  Loader2,
  MoreHorizontal,
  RotateCcw,
  Save,
  Settings2,
  TriangleAlert,
} from "lucide-react";
import { notify } from "@renderer/lib/notify";
import { savedPortfolioId } from "@renderer/lib/savedPortfolio";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { AI_SETTINGS_PATH } from "@renderer/components/ai/LlmSetupNotice";
import { useLlmReady } from "@renderer/lib/useLlmReady";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import {
  ComparisonView,
  useSaveSnapshot,
} from "@renderer/components/dashboard/ComparisonView";
import { useAppStore } from "@renderer/store/appStore";
import { useFilteredDealerships } from "@renderer/lib/useFilteredDealerships";
import { useExportIncludesNotes } from "@renderer/lib/exportOptions";
import { ealCoverage } from "@shared/estimates";
import type { AnalyzedDealership } from "@shared/types";
import { unlocatedSumInsured, type UnlocatedRow } from "@shared/unlocated-rows";
import { useUnlocatedRows } from "@renderer/lib/useUnlocatedRows";
import { useSiteQuestionsRun } from "./useSiteQuestionsRun";
import { TILE_DEFINITIONS, type DashboardTileId } from "./dashboardTiles";

export function TileMenu({
  tileOrder,
  tileLabels,
  emptyHints,
  onToggle,
  onReset,
}: Readonly<{
  tileOrder: DashboardTileId[];
  tileLabels: Map<DashboardTileId, string>;
  /** Why a tile shows nothing now (it is left out of the page). */
  emptyHints?: Map<DashboardTileId, string>;
  onToggle: (id: DashboardTileId, checked: boolean) => void;
  onReset: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground"
        >
          <Settings2 /> {t("dashboard.manageTiles")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>{t("dashboard.visibleTiles")}</DropdownMenuLabel>
        {TILE_DEFINITIONS.map((tile) => (
          <DropdownMenuCheckboxItem
            key={tile.id}
            checked={tileOrder.includes(tile.id)}
            onCheckedChange={(checked) => onToggle(tile.id, checked)}
            // Keep the menu open so several tiles can be toggled in a row.
            onSelect={(event) => event.preventDefault()}
          >
            <MenuItemText
              label={tileLabels.get(tile.id) ?? tile.id}
              hint={emptyHints?.get(tile.id)}
            />
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onReset}>
          <RotateCcw /> {t("dashboard.resetTiles")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Compare, snapshot and export. The portfolio autosaves, so there is no
 * "Save": "Stand speichern" keeps a copy as a comparison point. From 1280 px
 * they are buttons; narrower windows (or an open assistant) fold them into
 * one "…" menu, so the header stays one row.
 */
export function Actions({
  compact,
  onScreeningRun,
}: Readonly<{
  compact: boolean;
  /** Opens the screening run (analysis → AI site questions → review). */
  onScreeningRun: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [compareOpen, setCompareOpen] = useState(false);
  const snapshot = useSaveSnapshot();
  const siteRun = useSiteQuestionsRun();
  const llmReady = useLlmReady();
  const navigate = useNavigate();
  // The "AI model" engine answers with the AI provider of the settings.
  const siteNeedsAi = siteRun.engine === "llm" && llmReady === false;
  function notifyAiMissing(): void {
    notify.info(t("aiSetup.missingTitle"), {
      description: t("common.aiNotConfigured"),
      action: {
        label: t("aiSetup.openSettings"),
        onClick: () => navigate(AI_SETTINGS_PATH),
      },
    });
  }

  // Export scope: with a filter on, the filtered selection by default
  // (what the page shows), or the whole portfolio on request.
  const allDealerships = useAppStore((s) => s.dealerships);
  const filtered = useFilteredDealerships(allDealerships);
  const filterActive = useAppStore((s) =>
    Object.values(s.filters).some((v) => v != null),
  );
  const [scope, setScope] = useState<"filtered" | "all">("filtered");
  const exportFiltered =
    filterActive &&
    scope === "filtered" &&
    filtered.length !== allDealerships.length;
  const [includeNotes, setIncludeNotes] = useExportIncludesNotes();
  const unlocated = useUnlocatedRows();
  const precheck = (
    <ExportPrecheck
      dealerships={exportFiltered ? filtered : allDealerships}
      unlocated={exportFiltered ? unlocated.filtered : unlocated.all}
    />
  );

  /**
   * Ids of the filtered selection, rows without a location that match the
   * filter included; undefined for the whole portfolio.
   */
  function exportSiteIds(): string[] | undefined {
    return exportFiltered
      ? [
          ...filtered.map((d) => d.id),
          ...unlocated.filtered.map(({ input }) => input.id),
        ]
      : undefined;
  }

  async function exportReport(format: "csv" | "pdf" | "excel"): Promise<void> {
    try {
      const siteIds = exportSiteIds();
      const { path } = await window.api.exportReport(
        await savedPortfolioId(),
        format,
        exportLocale(),
        { includeNotes, ...(siteIds ? { siteIds } : {}) },
      );
      if (path) notify.exported("ui.reportExported", path);
    } catch (err) {
      notify.error(t("ui.exportFailed"), { cause: err });
    }
  }

  async function exportReadonly(): Promise<void> {
    try {
      const { path } = await window.api.exportReadonlyView(
        await savedPortfolioId(),
        exportLocale(),
        exportSiteIds(),
      );
      if (path) notify.exported("ui.viewExported", path);
    } catch (err) {
      notify.error(t("ui.exportFailed"), { cause: err });
    }
  }

  async function exportFile(): Promise<void> {
    try {
      // The scope and the notes choice of this menu apply here too.
      const siteIds = exportSiteIds();
      const { path } = await window.api.exportPortfolioFile(
        await savedPortfolioId(),
        exportLocale(),
        { includeNotes, ...(siteIds ? { siteIds } : {}) },
      );
      if (path) notify.exported("ui.portfolioExported", path);
    } catch (err) {
      notify.error(t("ui.exportFailed"), { cause: err });
    }
  }

  const exportItems = (
    <>
      {filterActive && filtered.length !== allDealerships.length && (
        <>
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            {t("workflow.export.scope")}
          </DropdownMenuLabel>
          <DropdownMenuCheckboxItem
            checked={scope === "filtered"}
            onCheckedChange={() => setScope("filtered")}
            onSelect={(e) => e.preventDefault()}
          >
            {t("workflow.export.filtered", { count: filtered.length })}
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={scope === "all"}
            onCheckedChange={() => setScope("all")}
            onSelect={(e) => e.preventDefault()}
          >
            {t("workflow.export.all", { count: allDealerships.length })}
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuCheckboxItem
        checked={includeNotes}
        onCheckedChange={(checked) =>
          void setIncludeNotes(checked === true).catch((err: unknown) =>
            notify.failed(err, t("common.saveFailed")),
          )
        }
        onSelect={(e) => e.preventDefault()}
      >
        {t("workflow.export.includeNotes")}
      </DropdownMenuCheckboxItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => exportReport("pdf")}>
        {t("ui.pdfReport")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => exportReport("excel")}>
        {t("ui.excelReport")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => exportReport("csv")}>
        {t("ui.csvReport")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={exportReadonly}>
        {t("ui.readonlyView")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={exportFile}>
        {t("ui.portfolioFile")}
      </DropdownMenuItem>
    </>
  );

  // Rarely used actions share one menu; review and export stay buttons
  // (UX review, November 2026: six buttons in a row hid the main step).
  const moreItems = (
    <>
      <DropdownMenuItem onSelect={() => setCompareOpen(true)}>
        <GitCompare /> {t("ui.compare")}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onScreeningRun}>
        <ListChecks />
        <MenuItemText
          label={t("screeningRun.button")}
          hint={t("screeningRun.buttonHint")}
        />
      </DropdownMenuItem>
      {siteRun.engine && (
        <DropdownMenuItem
          disabled={siteRun.running}
          onSelect={() => {
            // The AI engine without a provider: say so, as "New dashboard"
            // does, instead of failing on every location.
            if (siteNeedsAi) {
              notifyAiMissing();
              return;
            }
            siteRun.start();
          }}
        >
          {siteRun.running ? (
            <Loader2 className="animate-spin" />
          ) : (
            <ScanSearch />
          )}
          <MenuItemText
            label={t("siteQuestions.run.button")}
            hint={
              siteNeedsAi
                ? t("aiSetup.missingTitle")
                : siteRun.local
                  ? t("siteQuestions.run.hintLocal")
                  : t("siteQuestions.run.hint", {
                      engine: t(`siteQuestions.engine.${siteRun.engine}`),
                    })
            }
          />
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        disabled={snapshot.saving}
        onSelect={() => void snapshot.save()}
      >
        {snapshot.saving ? <Loader2 className="animate-spin" /> : <Save />}
        {t("ui.saveSnapshot")}
      </DropdownMenuItem>
    </>
  );

  return (
    <>
      <div className={compact ? "hidden" : "flex items-center gap-2"}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <Download /> {t("common.export")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            {precheck}
            {exportItems}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <HintButton
            variant="outline"
            size="icon-sm"
            aria-label={t("ui.moreActions")}
          >
            <MoreHorizontal />
          </HintButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {moreItems}
          <div className={compact ? "" : "hidden"}>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t("common.export")}</DropdownMenuLabel>
            {precheck}
            {exportItems}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      <ComparisonView open={compareOpen} onOpenChange={setCompareOpen} />
    </>
  );
}

/** A menu item's label with an optional short second line. */
function MenuItemText({
  label,
  hint,
}: Readonly<{ label: string; hint?: string }>): React.JSX.Element {
  if (!hint) return <span>{label}</span>;
  return (
    <span className="flex min-w-0 flex-col">
      {label}
      <span className="text-xs text-muted-foreground">{hint}</span>
    </span>
  );
}

/**
 * Before a report leaves the app: what in it is still provisional. The
 * export is not blocked; the report marks the same points.
 */
export function ExportPrecheck({
  dealerships,
  unlocated,
}: Readonly<{
  /** The sites the export covers. */
  dealerships: AnalyzedDealership[];
  /** Reported rows without a location in the export's scope. */
  unlocated: UnlocatedRow[];
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const { withBasis, analyzed } = ealCoverage(dealerships);
  const boundaries = dealerships.filter(
    (d) => d.boundary?.reviewRequired,
  ).length;
  const missing = analyzed - withBasis;
  const pending = analyzed < dealerships.length;
  if (!pending && missing === 0 && boundaries === 0 && unlocated.length === 0)
    return null;
  const sum = unlocatedSumInsured(unlocated);
  return (
    <>
      <div className="flex items-start gap-1.5 px-2 py-1.5 text-xs text-muted-foreground">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" />
        <span>
          {[
            // While the analysis runs every sum of the export is partial.
            pending &&
              t("dashboard.exportPrecheck.pending", {
                analyzed,
                total: dealerships.length,
              }),
            missing > 0 &&
              t("dashboard.exportPrecheck.noCount", { count: missing }),
            boundaries > 0 &&
              t("dashboard.exportPrecheck.boundaries", { count: boundaries }),
            unlocated.length > 0 &&
              (sum.withValue > 0
                ? t("dashboard.exportPrecheck.unlocatedWithSum", {
                    count: unlocated.length,
                    sum: eur(sum.totalEur),
                  })
                : t("dashboard.exportPrecheck.unlocated", {
                    count: unlocated.length,
                  })),
          ]
            .filter(Boolean)
            .join(" · ")}
          {" – "}
          {t("dashboard.exportPrecheck.marked")}
        </span>
      </div>
      <DropdownMenuSeparator />
    </>
  );
}
