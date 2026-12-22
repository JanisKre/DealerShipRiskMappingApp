import "../renderer/src/components/theme/themeInit";
import {
  StrictMode,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import { geoJSON, Map as LeafletMap } from "leaflet";
import i18n from "@renderer/i18n";
import "@renderer/styles/globals.css";
import { ThemeProvider } from "@renderer/components/theme/ThemeProvider";
import { Toaster } from "@renderer/components/ui/sonner";
import { Button } from "@renderer/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@renderer/components/ui/tabs";
import { TooltipProvider } from "@renderer/components/ui/tooltip";
import { BoundaryPanel } from "@renderer/components/dashboard/detail/BoundaryPanel";
import { BoundaryPreview } from "@renderer/components/dashboard/detail/BoundaryPreview";
import { VehiclePanel } from "@renderer/components/dashboard/detail/VehiclePanel";
import { HailOverview } from "@renderer/components/dashboard/detail/HailSections";
import { DetectionImageryNote } from "@renderer/components/dashboard/DetectionImageryNote";
import { ChallengeSection } from "@renderer/components/dashboard/AiInsightSections";
import { WorkspacePage } from "@renderer/components/workspace/WorkspacePage";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { tileAttributions } from "@renderer/components/map/basemapTiles";
import type { AnalyzedDealership } from "@shared/types";

/**
 * The scenes of the website: each shows one part of the app, the real
 * components on the sample sites, and nothing else.
 *
 * - `map`: the locations list and the map, with each site's card;
 * - `boundary`: the lot outline of one site and its confidence;
 * - `vehicles`: the counted vehicles on the aerial image and the count;
 * - `hail`: the expected hail loss with its formula and weakest assumptions.
 */
export const SCENES = ["map", "boundary", "vehicles", "hail"] as const;
export type Scene = (typeof SCENES)[number];

const TEXT = {
  en: {
    site: "Sample site",
    bar: "Web demo · sample data · changes reset on reload",
    getApp: "Get the app",
  },
  de: {
    site: "Beispielstandort",
    bar: "Web-Demo · Beispieldaten · Änderungen gehen beim Neuladen verloren",
    getApp: "App holen",
  },
  fr: {
    site: "Site d’exemple",
    bar: "Démo web · données d’exemple · modifications perdues au rechargement",
    getApp: "Obtenir l’application",
  },
} as const;

type Language = keyof typeof TEXT;

/** Loads the sample portfolio into the store, as the app does at start. */
async function loadPortfolio(): Promise<void> {
  const [latest] = await window.api.listSessions();
  if (latest) await useAppStore.getState().switchSession(latest.id);
}

function SitePanel({
  scene,
  d,
}: {
  scene: Exclude<Scene, "map">;
  d: AnalyzedDealership;
}): React.JSX.Element {
  if (scene === "boundary") return <BoundaryScene d={d} />;
  if (scene === "vehicles") {
    return (
      <div className="space-y-4">
        <BoundaryPreview d={d} />
        <VehiclePanel d={d} />
        <DetectionImageryNote detection={d.detection} />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {/* The inputs' last line points to the image history, not shown here. */}
      <style>{"ul.list-disc > li:last-child { display: none; }"}</style>
      <HailOverview d={d} />
      <ChallengeSection d={d} />
    </div>
  );
}

/** The outline, and confirming it as in the detail dialog. */
function BoundaryScene({ d }: { d: AnalyzedDealership }): React.JSX.Element {
  const { t } = useTranslation();
  const confirmBoundary = useAppStore((s) => s.confirmBoundary);
  const open =
    d.boundary != null &&
    d.boundary.source !== "manual" &&
    d.boundary.confirmedAt == null;
  // Another suggestion would need the vehicles counted again inside it,
  // which only the installed app can do: the panel shows the outline alone.
  const shown = useMemo(
    () =>
      d.boundary ? { ...d, boundary: { ...d.boundary, candidates: [] } } : d,
    [d],
  );
  return (
    <div className="space-y-3">
      <BoundaryPanel d={shown} />
      {open && (
        <Button
          size="sm"
          onClick={() => void confirmBoundary(d.id).catch(notify.failed)}
        >
          <Check />
          {t("dashboard.detailDialog.boundaryConfirm")}
        </Button>
      )}
    </div>
  );
}

/** One site at a time, chosen above the panel. */
function SiteScene({
  scene,
  language,
}: {
  scene: Exclude<Scene, "map">;
  language: Language;
}): React.JSX.Element | null {
  const dealerships = useAppStore((s) => s.dealerships);
  const [id, setId] = useState<string | null>(null);
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  useSizeSignal(content);
  const d = dealerships.find((x) => x.id === id) ?? dealerships[0];
  if (!d) return null;
  return (
    <div className="h-full overflow-y-auto">
      <div
        ref={setContent}
        className="mx-auto flex max-w-3xl flex-col gap-4 p-4 sm:p-6"
      >
        <Tabs value={d.id} onValueChange={setId}>
          <TabsList aria-label={TEXT[language].site} className="w-full">
            {dealerships.map((x) => (
              <TabsTrigger
                key={x.id}
                value={x.id}
                className="max-[340px]:px-1 max-[340px]:text-xs"
              >
                {x.name}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <SitePanel scene={scene} d={d} />
      </div>
    </div>
  );
}

/** The overview map was recorded from this zoom level on; further out is grey. */
const MIN_RECORDED_ZOOM = 6;
/** The map on the page (React's strict mode creates it twice). */
let sceneMap: LeafletMap | null = null;
function rememberMap(map: LeafletMap): void {
  sceneMap = map;
}
LeafletMap.addInitHook(function (this: LeafletMap) {
  this.setMinZoom(MIN_RECORDED_ZOOM);
  rememberMap(this);
});

/**
 * The map scene opens on the first site, its lot filling the frame: the
 * outline and the counted vehicles are what the demo is about.
 */
function useOpenOnFirstSite(enabled: boolean): void {
  const first = useAppStore((s) => s.dealerships[0]);
  const id = enabled ? first?.id : undefined;
  const openOnSite = useEffectEvent((): void => {
    const polygon = first?.boundary?.polygon;
    if (!sceneMap || !polygon) return;
    sceneMap.fitBounds(geoJSON(polygon).getBounds(), {
      animate: false,
      padding: [12, 12],
      maxZoom: 19,
    });
  });
  useEffect(() => {
    if (!id) return;
    useAppStore.getState().select(id);
    // After the map moved to the selected site, and the panel beside it
    // took its width.
    const timer = setTimeout(openOnSite, 150);
    return () => clearTimeout(timer);
  }, [id]);
}

/** Below this width the map scene is the map alone, without the list. */
const LIST_MIN_WIDTH_PX = 640;

/**
 * What the map scene leaves out: everything but the list of sites, the map,
 * its zoom buttons and each site's card. A visitor should meet no control
 * that only the installed app can answer. Controls are matched by their own
 * id, label or place, so the app's components stay unchanged.
 */
function MapSceneStyle(): React.JSX.Element {
  const { t } = useTranslation();
  // A value inside a double-quoted CSS string: backslashes first, then quotes.
  const quote = (s: string): string =>
    s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const more = quote(t("ui.moreActions"));
  // "Details for {{name}}" without the name: the start of each row's label.
  const details = quote(
    t("map.locationsPanel.viewDetailsFor", { name: "" }).trim(),
  );
  const hidden = [
    "#locations-add-address",
    `button[aria-label="${more}"]`,
    ...(details.length > 3 ? [`button[aria-label^="${details}"]`] : []),
    // Legend, layers (with editing, hail scenarios and image export) and
    // the notices float over the map in one container next to it.
    ".leaflet-container ~ div",
    // Above the rows: the insured neighbours of the selected site.
    'div[tabindex="-1"] > p.border-b',
    // The handles between list, map and (closed) assistant.
    '[role="separator"]',
    // On a site's card: its buttons and the row with the website link.
    ".leaflet-popup-content button",
    ".leaflet-popup-content div:has(> a)",
  ];
  useEffect(() => {
    const store = useMapStore.getState();
    store.closeDetailDialog();
    useMapStore.setState({ openDetailDialog: () => undefined });
    const onContextMenu = (event: MouseEvent): void => {
      if ((event.target as Element).closest?.(".leaflet-container")) {
        event.stopPropagation();
      }
    };
    window.addEventListener("contextmenu", onContextMenu, true);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu, true);
      useMapStore.setState({ openDetailDialog: store.openDetailDialog });
    };
  }, []);
  return <style>{`${hidden.join(", ")} { display: none !important; }`}</style>;
}

/**
 * The demo draws basemap.de where the app would load Esri imagery or the
 * OpenStreetMap tiles (images.ts); the map's attribution then names
 * basemap.de, a licence condition, instead of the service it replaced.
 */
function useBasemapAttribution(): void {
  const { t } = useTranslation();
  useEffect(() => {
    const text = (html: string): string => html.replace(/&copy;/g, "©");
    const all = tileAttributions(t);
    const replaced = [all.satellite, all.streets, all.terrain].map(text);
    const official = text(all.official);
    const fix = (): void => {
      for (const box of document.querySelectorAll(
        ".leaflet-control-attribution",
      )) {
        // Leaflet's own link would open its homepage inside the frame.
        const leaflet = box.querySelector('a[href*="leafletjs.com"]');
        if (leaflet) {
          leaflet.nextElementSibling?.remove();
          leaflet.remove();
        }
        const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const value = n.nodeValue ?? "";
          const hit = replaced.find((r) => value.includes(r));
          if (hit) n.nodeValue = value.replace(hit, official);
        }
      }
    };
    const observer = new MutationObserver(fix);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    fix();
    return () => observer.disconnect();
  }, [t]);
}

const TOUCH_STYLE =
  ".leaflet-container { touch-action: pan-x pan-y !important; }";

/**
 * Embedded in the homepage, a scroll over the map scrolls the page, as on
 * any page with a map in it: the map zooms with the wheel once it was
 * clicked, or with Ctrl/⌘ (and a trackpad pinch) at once. On a touch screen
 * one finger scrolls the page and two fingers move and zoom the map: Leaflet
 * does not see the single touch, and `TOUCH_STYLE` leaves it to the browser.
 */
function useEmbeddedScroll(embedded: boolean): void {
  useEffect(() => {
    if (!embedded) return;
    let active = false;
    const onPointerDown = (event: PointerEvent): void => {
      active = (event.target as Element).closest(".leaflet-container") != null;
    };
    const onLeave = (): void => {
      active = false;
    };
    const onWheel = (event: WheelEvent): void => {
      if (active || event.ctrlKey || event.metaKey) return;
      if (!(event.target as Element).closest?.(".leaflet-container")) return;
      // Leaflet never sees it; the browser hands the scroll to the page.
      event.stopPropagation();
    };
    const onTouchStart = (event: TouchEvent): void => {
      if (event.touches.length > 1) return;
      if (!(event.target as Element).closest?.(".leaflet-container")) return;
      event.stopPropagation();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    document.documentElement.addEventListener("mouseleave", onLeave);
    window.addEventListener("wheel", onWheel, { capture: true });
    window.addEventListener("touchstart", onTouchStart, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("wheel", onWheel, { capture: true });
      window.removeEventListener("touchstart", onTouchStart, { capture: true });
    };
  }, [embedded]);
}

/**
 * Tells the homepage that the scene shows its sample sites, so the page
 * swaps its screenshot for the scene without an empty frame in between.
 */
function useReadySignal(embedded: boolean): void {
  const ready = useAppStore((s) => s.dealerships.length > 0);
  useEffect(() => {
    if (!embedded || !ready) return;
    // A frame for the map's first tiles to arrive.
    const timer = setTimeout(() => {
      window.parent.postMessage({ type: "drm-demo-ready" }, location.origin);
    }, 400);
    return () => clearTimeout(timer);
  }, [embedded, ready]);
}

/**
 * Tells the homepage how high the panel is, so its frame fits: no second
 * scrollbar and no empty space, also when a section is opened.
 */
function useSizeSignal(content: HTMLElement | null): void {
  useEffect(() => {
    if (!content || window.top === window.self) return;
    const observer = new ResizeObserver(() => {
      window.parent.postMessage(
        { type: "drm-demo-size", height: content.offsetHeight },
        location.origin,
      );
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [content]);
}

/** Above a scene opened on its own page: what it is, and the download. */
function DemoBar({ language }: { language: Language }): React.JSX.Element {
  return (
    <div
      role="note"
      className="text-muted-foreground flex shrink-0 items-center justify-center gap-3 border-b px-4 py-1.5 text-xs"
    >
      <span>{TEXT[language].bar}</span>
      {/* The demo lives in /demo/ of the project site. */}
      <a href="../#download" className="text-primary font-medium">
        {TEXT[language].getApp}
      </a>
    </div>
  );
}

function SceneRoot({
  scene,
  language,
  bar,
}: {
  scene: Scene;
  language: Language;
  bar: boolean;
}): React.JSX.Element {
  const { t } = useTranslation();
  const embedded = window.top !== window.self;
  useBasemapAttribution();
  useEmbeddedScroll(embedded);
  useReadySignal(embedded);
  useOpenOnFirstSite(scene === "map");
  useEffect(() => {
    void i18n.changeLanguage(language);
    void loadPortfolio();
  }, [language]);
  return (
    <HashRouter>
      {/* The app's shell provides this; the scenes leave the shell out. */}
      <TooltipProvider delayDuration={0}>
        {scene === "map" && <MapSceneStyle />}
        {embedded && <style>{TOUCH_STYLE}</style>}
        <div className="bg-background text-foreground flex h-screen flex-col">
          {bar && <DemoBar language={language} />}
          <div className="min-h-0 flex-1">
            {scene === "map" ? (
              <WorkspacePage />
            ) : (
              <SiteScene scene={scene} language={language} />
            )}
          </div>
        </div>
      </TooltipProvider>
      <Toaster
        position="bottom-left"
        offset={{ bottom: 16, left: 16 }}
        closeLabel={t("common.close")}
      />
    </HashRouter>
  );
}

export function renderScene(
  scene: Scene,
  language: Language,
  options: { bar: boolean },
): void {
  // The map scene is the workspace without the assistant. Set before the
  // first render: the map fits the sites once, to the width it has then.
  useMapStore.setState({
    chatPanelOpen: false,
    locationsPanelOpen: window.innerWidth >= LIST_MIN_WIDTH_PX,
  });
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ThemeProvider>
        <SceneRoot scene={scene} language={language} bar={options.bar} />
      </ThemeProvider>
    </StrictMode>,
  );
}
