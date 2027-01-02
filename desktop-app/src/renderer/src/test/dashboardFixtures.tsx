import type { ReactElement } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { toast } from "sonner";
import type { ImageryCandidate } from "@shared/imagery-sources";
import type { StockSeriesScene } from "@shared/stock-series";
import type {
  AnalyzedDealership,
  BoundaryResult,
  DetectionResult,
  HailEalDetail,
  RiskAssessment,
} from "@shared/types";
import { Toaster } from "@renderer/components/ui/sonner";
import { useStockScanStore } from "@renderer/lib/useStockSeries";
import { useAppStore } from "@renderer/store/appStore";
import { useDashboardStore } from "@renderer/store/dashboardStore";
import { useDecisionStore } from "@renderer/store/decisionStore";
import { useFoldStore } from "@renderer/store/foldStore";
import { useGoalStore } from "@renderer/store/goalStore";
import { useHailModelStore } from "@renderer/store/hailModelStore";
import { useMapStore } from "@renderer/store/mapStore";
import { useWorkDialogStore } from "@renderer/store/workDialogStore";
import { renderWithProviders } from "./renderWithProviders";

/**
 * Shared helper for the dashboard's component tests: the real stores (reset
 * before every test), the app's toasts, a router, and made-up sites. Importing
 * it puts the clock under control (`NOW`) and gives every element a size, which
 * the charts need and jsdom does not have.
 */
export const NOW = "2027-01-02T10:00:00.000Z";

const STORES = [
  useAppStore,
  useDashboardStore,
  useDecisionStore,
  useFoldStore,
  useGoalStore,
  useHailModelStore,
  useMapStore,
  useStockScanStore,
  useWorkDialogStore,
] as const;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) });
  localStorage.clear();
  for (const store of STORES)
    (store.setState as (state: unknown, replace: true) => void)(
      store.getInitialState(),
      true,
    );
  const size = { width: 800, height: 400 };
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(size.width);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(
    size.height,
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: size.width,
    bottom: size.height,
    ...size,
    toJSON: () => ({}),
  });
});

afterEach(() => {
  toast.dismiss();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Api = Partial<Window["api"]>;

let path = "";
function Path(): null {
  path = useLocation().pathname;
  return null;
}
/** The page the router is on. */
export const currentPath = (): string => path;

/** Renders with a router (on `at`) and the app's toasts. */
export function renderDashboard(
  ui: ReactElement,
  api: Api = {},
  at = "/dashboard",
): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(
    <MemoryRouter initialEntries={[at]}>
      {ui}
      <Path />
      <Toaster closeLabel="Schließen" />
    </MemoryRouter>,
    { api },
  );
}

/** Lets `ms` pass in small steps; `settle()` only finishes what is under way. */
export async function settle(ms = 0): Promise<void> {
  for (let left = ms; left >= 0; left -= 250)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(250, left));
    });
}

/** Everything on the page as text, with plain spaces. */
export const pageText = (root: Element = document.body): string =>
  (root.textContent ?? "").replace(/[\u00a0\u202f]/g, " ");

/** Opens a menu, a select or a popover the way the keyboard does. */
export const openMenu = (trigger: Element): void => {
  fireEvent.keyDown(trigger, { key: "Enter" });
};

/** Picks an option of a select by its label. */
export function choose(trigger: Element, option: string | RegExp): void {
  openMenu(trigger);
  const item = screen.getByRole("option", { name: option });
  fireEvent.keyDown(item, { key: "Enter" });
}

/** A square outline with its south-west corner at (lon, lat). */
export const outline = (lon = 13, lat = 51): BoundaryResult["polygon"] => ({
  type: "Polygon",
  coordinates: [
    [
      [lon, lat],
      [lon + 0.001, lat],
      [lon + 0.001, lat + 0.001],
      [lon, lat + 0.001],
      [lon, lat],
    ],
  ],
});

export const makeBoundary = (
  more: Partial<BoundaryResult> = {},
): BoundaryResult => ({
  source: "alkis",
  provider: "alkis-parcel",
  polygon: outline(),
  areaSqm: 5_000,
  confidence: 0.8,
  ...more,
});

export const makeDetection = (
  more: Partial<DetectionResult> = {},
): DetectionResult => ({
  vehicleCount: 120,
  confidence: 0.8,
  model: "dealer_vehicles",
  ...more,
});

export const makeHailDetail = (
  more: Partial<HailEalDetail> = {},
): HailEalDetail => ({
  vehicles: 120,
  exposedVehicles: 120,
  vehicleSource: "detected",
  zone: 3,
  zoneSource: "postcode",
  frequency: 0.07,
  frequencySource: "postcode",
  meanSeverityEur: 480,
  ...more,
});

/** A result with this hail EAL. */
export const makeRisk = (
  eal = 4_032,
  more: Partial<RiskAssessment> = {},
): RiskAssessment => ({
  overallScore: 40,
  perils: [{ peril: "hail", score: 40, hazardValue: 3, unit: "zone" }],
  eal,
  ealBreakdown: { hail: eal, total: eal, hailDetail: makeHailDetail() },
  exposureEur: 3_000_000,
  computedAt: "2026-12-01T00:00:00.000Z",
  ...more,
});

/** An analysed site; tests change what they are about. */
export const makeSite = (
  id = "a",
  more: Partial<AnalyzedDealership> = {},
): AnalyzedDealership => ({
  id,
  name: `Autohaus ${id.toUpperCase()}`,
  address: "Musterweg 1, 01219 Dresden",
  lat: 51,
  lon: 13,
  hailZone: 3,
  hailPostalCode: "01219",
  boundary: makeBoundary(),
  detection: makeDetection(),
  risk: makeRisk(),
  ...more,
});

/** An archived Esri image of a day, sharp enough to compare. */
export const makeImage = (
  capturedAt: string | null,
  more: Partial<ImageryCandidate> = {},
): ImageryCandidate => ({
  id: `wayback:${capturedAt}`,
  kind: "esri-wayback",
  label: "Esri Wayback",
  capturedAt,
  dateSource: "esri-wayback-metadata",
  resolutionM: 0.2,
  zoom: 19,
  attribution: "Esri",
  wayback: { release: 1, publishedAt: "2026-01-01" },
  ...more,
});

/** A counted image of a site's series: comparable unless a test says else. */
export const makeScene = (
  capturedAt: string | null,
  count: number,
  more: Partial<StockSeriesScene> = {},
): StockSeriesScene => ({
  key: `${capturedAt}|maxar`,
  image: makeImage(capturedAt),
  status: "done",
  roofMask: "OSM",
  tileCoverage: 1,
  thresholds: [0.3, 0.4, 0.5],
  standard: 0.4,
  counts: [count + 5, count, Math.max(0, count - 5)],
  outline: { kind: "current" },
  ...more,
});
