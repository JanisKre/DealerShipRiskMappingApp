import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  BarChart3,
  ClipboardCheck,
  FunnelX,
  LayoutGrid,
  Loader2,
  Sparkles,
} from "lucide-react";
import { notify } from "@renderer/lib/notify";
import type { AccumulationCluster, AnalyzedDealership } from "@shared/types";
import { SampleDataMenu } from "@renderer/components/upload/SampleDataMenu";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Alert, AlertTitle } from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { AI_SETTINGS_PATH } from "@renderer/components/ai/LlmSetupNotice";
import { useLlmReady } from "@renderer/lib/useLlmReady";
import { usePortfolioImport } from "@renderer/components/upload/PortfolioImportDialog";
import { largestAccumulations } from "@renderer/components/dashboard/AccumulationClusterTable";
import { DashboardAssistant } from "@renderer/components/dashboard/DashboardAssistant";
import { DealershipDetailDialog } from "@renderer/components/dashboard/DealershipDetailDialog";
import {
  ModelVersionBanner,
  StaleParametersBanner,
} from "@renderer/components/dashboard/ModelVersionBanner";
import { PortfolioFilterBar } from "@renderer/components/dashboard/PortfolioFilterBar";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { useFilteredDealerships } from "@renderer/lib/useFilteredDealerships";
import { useReviewRun } from "./useReviewRun";
import { useUnlocatedRows } from "@renderer/lib/useUnlocatedRows";
import { DataCompletenessBanner } from "./DataCompletenessBanner";
import { WorkStatusCard } from "@renderer/components/work/WorkStatusCard";
import { ScreeningRunDialog } from "./ScreeningRunDialog";
import { useScreeningRunStore } from "@renderer/lib/screeningRun";
import { useDecisionStore } from "@renderer/store/decisionStore";
import { defaultDashboardSurface, type A2uiSurface } from "@shared/a2ui";
import {
  dashboardDisplayName,
  isTemplateName,
  localizeTemplateSurface,
  templateLabels,
} from "./a2ui/templateLabels";
import {
  DashboardTabPanel,
  DashboardTabs,
  DashboardTabsRoot,
} from "./a2ui/DashboardTabs";
import {
  rememberedDashboardId,
  useDashboardStore,
} from "@renderer/store/dashboardStore";
import {
  DEFAULT_TILE_ORDER,
  TILE_DEFINITIONS,
  applyDashboardCommand,
  type DashboardTileId,
  moveDashboardTile,
  tileSpans,
  parseDashboardCommand,
  parseTileLayout,
  serializeTileLayout,
} from "./dashboardTiles";
import { Actions, TileMenu } from "./DashboardActions";
import { DashboardTile, renderTile } from "./DashboardTileParts";
import { DashboardSurfaceSection } from "./a2ui/DashboardSurfaceSection";

// v3: hail-focused layout. Bumped so stored v2 layouts (PML, coverage,
// seasonal tiles) do not carry over.
const TILE_STORAGE_KEY = "dealership-risk-dashboard-tiles-v3";

/** Stored layout; hidden tiles stay hidden (see `parseTileLayout`). */
function readTileOrder(): DashboardTileId[] {
  try {
    return parseTileLayout(window.localStorage.getItem(TILE_STORAGE_KEY));
  } catch {
    return DEFAULT_TILE_ORDER;
  }
}

export function DashboardPage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const dealerships = useAppStore((s) => s.dealerships);
  const select = useAppStore((s) => s.select);
  const setFilters = useAppStore((s) => s.setFilters);
  const resetFilters = useAppStore((s) => s.resetFilters);
  const focusDealerships = useAppStore((s) => s.focusDealerships);
  // Opened only by an explicit row/card click (`onSelect` below) — never
  // derived from the shared `selectedId`, which other actions (e.g. adding
  // a single address) set for the map's fly-to behavior and would otherwise
  // pop this dialog open the moment the Dashboard mounts. Only the id is
  // kept so edits made in the dialog (notes, website, …) show up live.
  const [detailId, setDetailId] = useState<string | null>(null);
  const [screeningOpen, setScreeningOpen] = useState(false);
  // A run started elsewhere (the agent gateway) shows its summary here.
  const screeningUnseen = useScreeningRunStore((s) => s.unseen);
  // Loaded by the actions menu (useSiteQuestionsRun).
  const screeningEngine = useDecisionStore((s) => s.engine);
  const detail = useMemo(
    () => dealerships.find((d) => d.id === detailId) ?? null,
    [dealerships, detailId],
  );
  const [tileOrder, setTileOrder] = useState<DashboardTileId[]>(readTileOrder);
  const [draggedTile, setDraggedTile] = useState<DashboardTileId | null>(null);
  // One assistant for Map and Dashboard: the app header's toggle opens and
  // closes it (AppShell), the page only reads the state.
  const assistantOpen = useMapStore((s) => s.chatPanelOpen);
  // Export folds into "⋯" when the header is narrow (small window or
  // assistant open). Measured, not a breakpoint: the menu is portaled, so a
  // container query cannot reach it.
  // A callback ref: the header first exists once a portfolio is loaded.
  const [header, setHeader] = useState<HTMLElement | null>(null);
  const [headerNarrow, setHeaderNarrow] = useState(false);
  useEffect(() => {
    if (!header || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) =>
      setHeaderNarrow((entry?.contentRect.width ?? 0) < 760),
    );
    observer.observe(header);
    return () => observer.disconnect();
  }, [header]);
  const llmReady = useLlmReady();
  // The empty state's "Portfolio importieren" opens the file picker and the
  // shared import dialog; afterwards the map shows the analysis running.
  const importInputRef = useRef<HTMLInputElement>(null);
  const { startImport, dialog: importDialog } = usePortfolioImport(
    () => void navigate("/"),
  );
  // The table's sorted, searched order: the dialog's arrows follow it.
  const [tableOrder, setTableOrder] = useState<string[] | undefined>();
  const onTableOrder = useCallback((ids: string[]) => setTableOrder(ids), []);
  const aiDashboard = useDashboardStore((s) => s.active);
  // The starter template reads in the current UI language, whatever
  // language it was saved in.
  const shownSurface = useMemo(
    () =>
      aiDashboard
        ? localizeTemplateSurface(
            aiDashboard.surface,
            aiDashboard.prompt,
            i18n,
            t,
          )
        : null,
    [aiDashboard, i18n, t],
  );
  const building = useDashboardStore((s) => s.building);
  const arrange = useDashboardStore((s) => s.arrange);
  // A different dashboard starts at its top, not where the last one was.
  const scrollRef = useRef<HTMLDivElement>(null);
  const aiDashboardId = aiDashboard?.id ?? null;
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [aiDashboardId]);
  /** Sentence start put into the assistant's composer. */
  const [chatDraft, setChatDraft] = useState<
    { text: string; key: number } | undefined
  >(undefined);
  function openAssistantWith(text: string): void {
    // Without an AI provider a prefilled prompt leads nowhere: the
    // dashboard is built by the model.
    if (llmReady === false) {
      notify.info(t("a2ui.needsAi"), {
        description: t("a2ui.needsAiHint"),
        action: {
          label: t("aiSetup.openSettings"),
          onClick: () => navigate(AI_SETTINGS_PATH),
        },
      });
      return;
    }
    useMapStore.getState().setChatPanelOpen(true);
    setChatDraft({ text, key: Date.now() });
  }

  /**
   * "New dashboard": the assistant builds it. Without an AI provider the
   * app's own starter template is saved instead (no AI needed), and the
   * toast says how to get the AI version. The template exists once: a
   * second click opens the one already saved instead of adding an
   * identical tab.
   */
  async function newDashboard(): Promise<void> {
    if (llmReady !== false) {
      openAssistantWith(t("a2ui.newDraft"));
      return;
    }
    const setupAction = {
      label: t("aiSetup.openSettings"),
      onClick: () => navigate(AI_SETTINGS_PATH),
    };
    try {
      const store = useDashboardStore.getState();
      for (const entry of store.list) {
        if (!isTemplateName(entry.name, i18n)) continue;
        await store.open(entry.id);
        const opened = useDashboardStore.getState().active;
        if (opened?.id === entry.id && !opened.prompt.trim()) {
          notify.info(
            t("a2ui.templateExists", {
              name: dashboardDisplayName(entry.name, i18n, t),
            }),
            { description: t("a2ui.templateCreatedHint"), action: setupAction },
          );
          return;
        }
      }
      const surface = defaultDashboardSurface(
        templateLabels(t),
        crypto.randomUUID(),
      );
      const dashboard = await store.saveNew(surface, "");
      notify.success(t("a2ui.templateCreated", { name: dashboard.name }), {
        description: t("a2ui.templateCreatedHint"),
        action: setupAction,
      });
    } catch (error) {
      notify.failed(error, t("common.saveFailed"));
    }
  }

  // Saved AI dashboards, and the one shown last time.
  useEffect(() => {
    const store = useDashboardStore.getState();
    void store.loadList().catch(() => undefined);
    const remembered = rememberedDashboardId();
    if (!store.active && remembered)
      void store.open(remembered).catch(() => undefined);
  }, []);
  const reviewRun = useReviewRun({
    openLocation: (id) => {
      setDetailId(id);
      select(id);
    },
    closeDialog: () => {
      setDetailId(null);
      select(null);
    },
  });

  const filtered = useFilteredDealerships(dealerships);
  const unlocated = useUnlocatedRows();
  const analyzedCount = useMemo(
    () => dealerships.filter((d) => d.risk).length,
    [dealerships],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        TILE_STORAGE_KEY,
        serializeTileLayout(tileOrder),
      );
    } catch {
      // Storage unavailable: the layout lasts for this visit only.
    }
  }, [tileOrder]);
  const parameters = useAppStore((s) => s.parameters);
  // No accumulations: the KPI already says "none", so the empty tile is left
  // out instead of repeating it.
  const hasAccumulations = useMemo(
    () => largestAccumulations(dealerships, parameters, filtered).length > 0,
    [dealerships, filtered, parameters],
  );
  const visibleTiles = tileOrder.filter(
    (id) => id !== "clusters" || hasAccumulations,
  );
  const spans = tileSpans(visibleTiles);

  const tileLabels = useMemo(
    () => new Map(TILE_DEFINITIONS.map((tile) => [tile.id, t(tile.labelKey)])),
    [t],
  );

  function showOnMap(d: AnalyzedDealership): void {
    select(d.id);
    navigate("/map");
  }

  function showAccumulationOnMap(cluster: AccumulationCluster): void {
    setFilters({ clusterId: cluster.clusterId });
    showLocationsOnMap(cluster.memberIds);
  }

  function showLocationsOnMap(ids: string[]): void {
    useMapStore.getState().setLayers({ accumulationClusters: true });
    focusDealerships(
      ids,
      useAppStore.getState().parameters.accumulationRadiusKm,
    );
    navigate("/map");
  }

  function toggleTile(id: DashboardTileId, checked: boolean): void {
    setTileOrder((current) => {
      if (checked) return current.includes(id) ? current : [...current, id];
      return current.filter((tile) => tile !== id);
    });
  }

  function resetTiles(): void {
    setTileOrder(DEFAULT_TILE_ORDER);
  }

  function moveTile(target: DashboardTileId): void {
    if (!draggedTile || draggedTile === target) return;
    setTileOrder((current) => moveDashboardTile(current, draggedTile, target));
    setDraggedTile(null);
  }

  /** Stores a rearranged AI dashboard; null means the move is not allowed. */
  function arrangeSurface(next: A2uiSurface | null): void {
    if (!next) {
      notify.info(t("a2ui.moveRefused"), {
        description: t("a2ui.moveRefusedHint"),
      });
      return;
    }
    if (next === aiDashboard?.surface) return;
    void arrange(next).catch(() => notify.error(t("a2ui.arrangeFailed")));
  }

  /**
   * Moves a tile one place among the visible tiles: the keyboard and
   * single-click way to reorder, next to drag and drop (WCAG 2.1.1, 2.5.7).
   */
  function shiftTile(id: DashboardTileId, step: -1 | 1): void {
    const neighbour = visibleTiles[visibleTiles.indexOf(id) + step];
    if (!neighbour) return;
    setTileOrder((current) => moveDashboardTile(current, id, neighbour));
  }

  function handleDashboardCommand(prompt: string): string | null {
    const command = parseDashboardCommand(prompt);
    if (!command) return null;
    if (command.action === "reset") {
      resetTiles();
      return t("dashboard.commandReset");
    }
    const changed = command.ids.filter((id) =>
      command.action === "show"
        ? !tileOrder.includes(id)
        : tileOrder.includes(id),
    );
    setTileOrder((current) => applyDashboardCommand(current, command));
    const labels = command.ids.map((id) => tileLabels.get(id) ?? id).join(", ");
    // "Hinzugefügt" for a tile that was already there would be wrong.
    if (changed.length === 0)
      return t(
        command.action === "show"
          ? "dashboard.commandAlreadyShown"
          : "dashboard.commandAlreadyHidden",
        { tiles: labels },
      );
    return t(
      command.action === "show"
        ? "dashboard.commandAdded"
        : "dashboard.commandRemoved",
      { tiles: labels },
    );
  }

  if (dealerships.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <input
          ref={importInputRef}
          type="file"
          accept=".csv,.tsv,.txt,.xlsx"
          className="hidden"
          aria-hidden
          tabIndex={-1}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void startImport(file);
          }}
        />
        <EmptyState
          icon={BarChart3}
          title={t("ui.noAnalysis")}
          description={t("ui.importDescription")}
          action={
            <>
              <Button onClick={() => importInputRef.current?.click()}>
                {t("ui.importPortfolio")}
              </Button>
              <SampleDataMenu onUploadFile={startImport} />
            </>
          }
        />
        {importDialog}
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-h-0">
      <DashboardTabsRoot>
        <div className="flex min-w-0 flex-1 flex-col">
          <header
            ref={setHeader}
            className="shrink-0 border-b px-4 py-3 sm:px-6 lg:px-8"
          >
            {/* The portfolio name is in the app header's switcher; this row
              only adds the analysis state and the page actions. */}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              {/* Same page header as Parameters and Settings: title and
                  one line (here the analysis state). */}
              <div className="min-w-0 space-y-1">
                <h2 className="text-lg font-semibold">
                  {t("dashboard.title")}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {filtered.length !== dealerships.length
                    ? t("ui.locationsFiltered", {
                        filtered: filtered.length,
                        total: dealerships.length,
                      })
                    : analyzedCount < dealerships.length
                      ? t("ui.locationsPartlyAnalyzed", {
                          analyzed: analyzedCount,
                          total: dealerships.length,
                          pending: dealerships.length - analyzedCount,
                        })
                      : t("ui.locationsAnalyzed", {
                          count: dealerships.length,
                        })}
                </p>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                {/* The page's main action while points are open. The count
                    is the whole portfolio's, also while a filter narrows
                    the tiles: the tooltip says so. */}
                <Tooltip delayDuration={150}>
                  <TooltipTrigger asChild>
                    <Button
                      variant={
                        (reviewRun.openCount ?? 0) > 0 ? "default" : "outline"
                      }
                      size="sm"
                      onClick={() => reviewRun.start()}
                      disabled={reviewRun.openCount === 0}
                    >
                      <ClipboardCheck />
                      {reviewRun.openCount == null
                        ? t("review.start")
                        : t("review.startCount", {
                            count: reviewRun.openCount,
                          })}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-64">
                    {t("review.startScope")}
                  </TooltipContent>
                </Tooltip>
                {llmReady && (reviewRun.openCount ?? 0) > 1 && (
                  <Tooltip delayDuration={150}>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void reviewRun.startWithAiOrder()}
                        disabled={reviewRun.planning}
                      >
                        {reviewRun.planning ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <Sparkles />
                        )}
                        {t("review.aiOrder")}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-64">
                      {t("review.aiOrderHint")}
                    </TooltipContent>
                  </Tooltip>
                )}
                {/* Export folds into "⋯" when the header itself is narrow
                    (small window or assistant open), not on a fixed width. */}
                <Actions
                  compact={headerNarrow}
                  onScreeningRun={() => setScreeningOpen(true)}
                />
              </div>
            </div>
            <div className="mt-3">
              <DashboardTabs
                onNew={() => void newDashboard()}
                onChange={() => openAssistantWith(t("a2ui.changeDraft"))}
                trailing={
                  aiDashboard ? undefined : (
                    <TileMenu
                      tileOrder={tileOrder}
                      tileLabels={tileLabels}
                      emptyHints={
                        hasAccumulations
                          ? undefined
                          : new Map([
                              [
                                "clusters",
                                t("dashboard.kpi.noAccumulation", {
                                  radius: parameters.accumulationRadiusKm,
                                }),
                              ],
                            ])
                      }
                      onToggle={toggleTile}
                      onReset={resetTiles}
                    />
                  )
                }
              />
            </div>
          </header>

          {/* Not a <main>: the app shell already provides the page's main
            landmark, and landmarks must not nest. */}
          <div
            ref={scrollRef}
            className="@container min-h-0 flex-1 overflow-y-auto"
          >
            <DashboardTabPanel className="mt-0 space-y-5 p-4 sm:p-6 lg:p-8">
              <ModelVersionBanner dealerships={dealerships} />
              <StaleParametersBanner dealerships={dealerships} />
              <WorkStatusCard
                onAnalyse={() => setScreeningOpen(true)}
                onReview={(ids) => reviewRun.start(undefined, ids)}
              />
              {/* Follows the filters, like the KPI figures it qualifies. */}
              <DataCompletenessBanner
                dealerships={filtered}
                unlocated={unlocated.filtered}
              />
              {/* With no match the empty state below carries the one
                  "Reset filters" button. */}
              <PortfolioFilterBar
                dealerships={dealerships}
                showReset={filtered.length > 0}
              />
              {building && (
                <Alert variant="info" busy>
                  <AlertTitle>
                    {aiDashboard ? t("a2ui.updating") : t("a2ui.building")}
                  </AlertTitle>
                </Alert>
              )}
              {filtered.length === 0 ? (
                // Every tile would read "0", "no EAL yet" or "every rule is
                // clear" for nothing: one empty state names the cause.
                <EmptyState
                  icon={FunnelX}
                  title={t("dashboard.noMatchTitle")}
                  description={t("dashboard.noMatchDescription")}
                  action={
                    <Button variant="outline" onClick={resetFilters}>
                      {t("ui.resetFilters")}
                    </Button>
                  }
                />
              ) : aiDashboard && shownSurface ? (
                <DashboardSurfaceSection
                  dashboard={aiDashboard}
                  surface={shownSurface}
                  building={building}
                  dealerships={filtered}
                  narrowed={filtered.length !== dealerships.length}
                  onOpenLocation={(id) => {
                    setDetailId(id);
                    select(id);
                  }}
                  onArrange={arrangeSurface}
                />
              ) : visibleTiles.length === 0 ? (
                <EmptyState
                  icon={LayoutGrid}
                  title={t("dashboard.noTilesTitle")}
                  description={t("dashboard.noTilesDescription")}
                  action={
                    <Button onClick={resetTiles}>
                      {t("dashboard.resetTiles")}
                    </Button>
                  }
                />
              ) : (
                // Tiles in a row share its height, so a short tile next to a
                // tall one leaves no gap below it.
                <div className="grid grid-cols-1 gap-x-4 gap-y-6 @3xl:grid-cols-2 @5xl:grid-cols-3">
                  {visibleTiles.map((id, index) => (
                    <DashboardTile
                      key={id}
                      id={id}
                      span={spans.get(id) ?? ""}
                      label={tileLabels.get(id) ?? id}
                      dragged={draggedTile === id}
                      onDragStart={() => setDraggedTile(id)}
                      onDragEnd={() => setDraggedTile(null)}
                      onDrop={() => moveTile(id)}
                      onShift={(step) => shiftTile(id, step)}
                      first={index === 0}
                      last={index === visibleTiles.length - 1}
                      onRemove={() => toggleTile(id, false)}
                      t={t}
                    >
                      {renderTile(id, {
                        filtered,
                        dealerships,
                        onSelect: (d: AnalyzedDealership) => setDetailId(d.id),
                        onShowOnMap: showOnMap,
                        onShowAccumulation: showAccumulationOnMap,
                        onShowLocations: showLocationsOnMap,
                        onTableOrder,
                      })}
                    </DashboardTile>
                  ))}
                </div>
              )}
            </DashboardTabPanel>
          </div>
        </div>
      </DashboardTabsRoot>

      {/* Beside the tiles only from 1280 px; narrower windows overlay it, so
          the table keeps its key columns. */}
      {assistantOpen && (
        <div className="absolute inset-y-0 right-0 z-30 flex w-96 max-w-full border-l bg-background shadow-2xl xl:static xl:shrink-0 xl:shadow-none">
          <DashboardAssistant
            draft={chatDraft}
            onDashboardCommand={
              aiDashboard ? undefined : handleDashboardCommand
            }
            onOpenLocation={(id) => setDetailId(id)}
          />
        </div>
      )}

      <DealershipDetailDialog
        dealership={detail}
        open={detail !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDetailId(null);
            select(null);
            reviewRun.stop();
          }
        }}
        onNavigate={(id) => {
          setDetailId(id);
          select(id);
        }}
        order={tableOrder}
        review={reviewRun.review}
      />
      <ScreeningRunDialog
        open={screeningOpen || screeningUnseen}
        onOpenChange={setScreeningOpen}
        aiEngine={
          screeningEngine ? t(`siteQuestions.engine.${screeningEngine}`) : null
        }
        onStartReview={() => reviewRun.start()}
      />
      {/* Stays mounted when the import fills the empty portfolio. */}
      {importDialog}
    </div>
  );
}
