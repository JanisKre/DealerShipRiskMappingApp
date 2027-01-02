import type { ReactElement } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { vi } from "vitest";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type {
  AnalyzedDealership,
  BoundaryResult,
  DetectionResult,
  RiskAssessment,
  Session,
} from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";

/**
 * Made-up portfolio data and small observers shared by the tests of the
 * import, parameters, work, store and lib folders.
 */

export const AT = "2026-12-01T10:00:00.000Z";

export const LOT: BoundaryResult["polygon"] = {
  type: "Polygon",
  coordinates: [
    [
      [11, 48],
      [11.001, 48],
      [11.001, 48.001],
      [11, 48.001],
      [11, 48],
    ],
  ],
};

export function boundary(extra: Partial<BoundaryResult> = {}): BoundaryResult {
  return {
    source: "osm",
    areaSqm: 5000,
    confidence: 0.9,
    polygon: LOT,
    ...extra,
  };
}

export function detection(
  vehicleCount = 10,
  extra: Partial<DetectionResult> = {},
): DetectionResult {
  return { vehicleCount, confidence: 0.9, model: "test-model", ...extra };
}

export function risk(
  eal = 1000,
  extra: Partial<RiskAssessment> = {},
): RiskAssessment {
  return {
    overallScore: 40,
    perils: [],
    eal,
    exposureEur: 250_000,
    computedAt: AT,
    ...extra,
  };
}

/** An invented dealership with its place, but without any result. */
export function bareSite(
  id: string,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return { id, name: `Autohaus ${id}`, lat: 48, lon: 11, ...extra };
}

/** The same dealership analysed: outline, count and hail EAL. */
export function analysedSite(
  id: string,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return bareSite(id, {
    boundary: boundary(),
    detection: detection(),
    risk: risk(),
    hailZone: 3,
    ...extra,
  });
}

export function session(extra: Partial<Session> = {}): Session {
  return {
    id: "p1",
    name: "Testportfolio",
    createdAt: AT,
    updatedAt: AT,
    dealerships: [],
    parameters: DEFAULT_RISK_PARAMETERS,
    ...extra,
  };
}

/** The app store as at start-up, with `state` on top. */
export function resetAppStore(
  state: Partial<ReturnType<typeof useAppStore.getState>> = {},
): void {
  useAppStore.setState(
    { ...useAppStore.getInitialState(), sessionId: "p1", ...state },
    true,
  );
}

export interface ShownToast {
  kind: "success" | "info" | "warning" | "error" | "loading";
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
}

/**
 * Records the toasts the app shows, newest last. Call it per test and undo
 * it with `vi.restoreAllMocks()`.
 */
export function watchToasts(): ShownToast[] {
  const shown: ShownToast[] = [];
  for (const kind of [
    "success",
    "info",
    "warning",
    "error",
    "loading",
  ] as const) {
    vi.spyOn(toast, kind).mockImplementation((title, options) => {
      const { description, action } = (options ?? {}) as Pick<
        ShownToast,
        "description" | "action"
      >;
      shown.push({
        kind,
        title: String(title),
        ...(description ? { description } : {}),
        ...(action ? { action } : {}),
      });
      return options?.id ?? shown.length;
    });
  }
  return shown;
}

/** Shows the current route, so a test can see where a click led. */
function RouteProbe(): ReactElement {
  const { pathname, search } = useLocation();
  return <span data-testid="route">{`${pathname}${search}`}</span>;
}

/** `ui` inside a router that starts at `route`, with a visible route. */
export function routed(ui: ReactElement, route = "/"): ReactElement {
  return (
    <MemoryRouter initialEntries={[route]}>
      {ui}
      <RouteProbe />
    </MemoryRouter>
  );
}

/** A promise settled by the test: an api call that is still running. */
export function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
