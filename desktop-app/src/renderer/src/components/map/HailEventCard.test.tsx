// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { summarizeEvent, type HailEventCell } from "@shared/hail-events";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { HailEventCard } from "./HailEventCard";

vi.mock("@renderer/lib/savedPortfolio", () => ({
  savedPortfolioId: async () => "session-1",
}));

const T0 = Date.UTC(2026, 5, 12, 16);
const cells: HailEventCell[] = [
  {
    t: T0,
    track: 0,
    c: "hail",
    d: 50,
    p: [10, 51],
    b: [9.98, 50.98, 10.02, 51.02],
    r: [[9.98, 50.98, 10.02, 50.98, 10.02, 51.02, 9.98, 51.02]],
  },
];

function load(id: string, source: "radar" | "simulation"): void {
  const store = useHailReplayStore.getState();
  store.setDetail({
    summary: summarizeEvent(id, source, "Sturm", true, cells),
    cells,
    evidence: {
      source: "",
      retrievedAt: "",
      method: "",
      confidence: 0.4,
      fallbackUsed: false,
      limitations: [],
    },
  });
  store.setDetailsOpen(true);
}

const exportButton = (): HTMLElement =>
  screen.getByRole("button", { name: "Getroffene Standorte exportieren" });

async function exportAs(item: string): Promise<void> {
  fireEvent.keyDown(exportButton(), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

beforeEach(() => {
  useAppStore.setState({
    dealerships: [
      {
        id: "a",
        name: "Autohaus A",
        lat: 51,
        lon: 10,
        insured: true,
        risk: { exposureEur: 1000 },
      } as AnalyzedDealership,
    ],
  });
});

describe("export of the hit list", () => {
  it("names a radar event by id and sends the card's settings", async () => {
    load("radar-1", "radar");
    useHailReplayStore.getState().setIncludeNewBusiness(true);
    const { api } = renderWithProviders(<HailEventCard />, {
      api: { exportHailEvent: async () => ({ path: null }) },
    });
    await exportAs("Als Excel exportieren");
    await waitFor(() => expect(api.exportHailEvent).toHaveBeenCalled());
    expect(api.exportHailEvent).toHaveBeenCalledWith({
      sessionId: "session-1",
      format: "excel",
      locale: "de",
      event: { id: "radar-1" },
      shift: { eastKm: 0, northKm: 0 },
      radiusKm: useHailReplayStore.getState().radiusKm,
      includeNewBusiness: true,
    });
    useHailReplayStore.getState().setIncludeNewBusiness(false);
  });

  it("offers no message to dealerships once the storm is moved", () => {
    load("radar-1", "radar");
    renderWithProviders(<HailEventCard />);
    const notice = { name: "Nachverfolgung" };
    expect(screen.queryByRole("button", notice)).not.toBeNull();
    act(() =>
      useHailReplayStore.getState().setShift({ eastKm: 0.2, northKm: 0 }),
    );
    expect(screen.queryByRole("button", notice)).toBeNull();
    expect(exportButton()).toHaveProperty("disabled", false);
  });
});
