// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";

const map = vi.hoisted(() => ({
  setView: vi.fn(),
  fitBounds: vi.fn(),
  getZoom: () => 6,
  getCenter: () => ({ lat: 51.16, lng: 10.45 }),
  getContainer: () => document.createElement("div"),
  on: vi.fn(),
  off: vi.fn(),
}));
vi.mock("./leaflet-react", () => ({ useMap: () => map }));

const site = (id: string, lat: number): AnalyzedDealership =>
  ({ id, name: id, lat, lon: 10 }) as AnalyzedDealership;
const sites = [site("a", 51), site("b", 53)];

/** The app start: the map is there first, the portfolio follows. */
async function start(viewOf?: string): Promise<void> {
  // A new module: which portfolio the view belongs to is not remembered.
  vi.resetModules();
  const { ViewPersistence } = await import("./ViewPersistence");
  const { useAppStore } = await import("@renderer/store/appStore");
  const { useMapStore } = await import("@renderer/store/mapStore");
  useMapStore.setState({
    view: { center: [51, 10], zoom: 18, sessionId: viewOf },
  });
  const view = (dealerships: AnalyzedDealership[]): React.JSX.Element => (
    <ViewPersistence
      dealerships={dealerships}
      selectedId={null}
      lastAddedIds={[]}
      onSelect={vi.fn()}
    />
  );
  const { rerender } = render(view([]));
  // The panels settle and resize the map before the portfolio is there.
  for (const [event, listener] of map.on.mock.calls)
    if (event === "moveend") listener();
  // Id and locations arrive in one step, as `setDealerships` sets them.
  act(() => {
    useAppStore.setState({ sessionId: "s1" });
    rerender(view(sites));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("the map view after a restart", () => {
  it("is restored", async () => {
    await start();
    expect(map.setView).toHaveBeenLastCalledWith([51, 10], 18, {
      animate: false,
    });
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it("is restored when it was saved for this portfolio", async () => {
    await start("s1");
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it("fits the portfolio when the stored view is another one's", async () => {
    await start("s2");
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });
});
