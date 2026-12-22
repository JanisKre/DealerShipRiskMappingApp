// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type {
  AnalyzedDealership,
  BoundaryCandidate,
  BoundaryResult,
} from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { BoundaryPanel } from "./BoundaryPanel";

// The map preview needs Leaflet and tile servers; the panel is tested without.
vi.mock("./BoundaryPreview", () => ({ BoundaryPreview: () => null }));

const ring = (size: number): [number, number][] => [
  [13, 51],
  [13 + size, 51],
  [13 + size, 51 + size],
  [13, 51 + size],
  [13, 51],
];

function boundary(extra: Partial<BoundaryResult> = {}): BoundaryResult {
  return {
    source: "alkis",
    provider: "alkis-parcel",
    polygon: { type: "Polygon", coordinates: [ring(0.001)] },
    areaSqm: 5000,
    confidence: 0.8,
    ...extra,
  } as BoundaryResult;
}

function candidate(extra: Partial<BoundaryCandidate> = {}): BoundaryCandidate {
  return {
    source: "alkis",
    provider: "alkis-site-core",
    polygon: { type: "Polygon", coordinates: [ring(0.002)] },
    areaSqm: 8000,
    confidence: 0.6,
    ...extra,
  } as BoundaryCandidate;
}

function site(extra: Partial<AnalyzedDealership> = {}): AnalyzedDealership {
  return {
    id: "a",
    name: "Autohaus",
    lat: 51,
    lon: 13,
    ...extra,
  } as AnalyzedDealership;
}

function Live({ onEditOnMap }: { onEditOnMap: () => void }): React.JSX.Element {
  const d = useAppStore((s) => s.dealerships.find((x) => x.id === "a")!);
  return <BoundaryPanel d={d} onEditOnMap={onEditOnMap} />;
}

function mount(
  d: AnalyzedDealership,
  onEditOnMap = vi.fn(),
): ReturnType<typeof renderWithProviders> {
  useAppStore.setState({
    dealerships: [d],
    boundaryEditIds: [],
    boundaryHistory: {},
  });
  return renderWithProviders(<Live onEditOnMap={onEditOnMap} />, {
    api: {
      saveSession: async () => ({}) as never,
      saveSessionChanges: async () => ({ ok: false }) as never,
      scoreRisk: async () => ({ exposureEur: 1, eal: 1 }) as never,
      detectVehicles: async () => undefined as never,
    },
  });
}

beforeEach(() => {
  useAppStore.setState({ dealerships: [] });
});

describe("BoundaryPanel", () => {
  it("says so when the site has no boundary", () => {
    mount(site());
    expect(screen.getByText(/Keine Grenze|keine Grenze/i)).toBeTruthy();
  });

  it("shows the outline's area and confidence, and a review badge", () => {
    mount(site({ boundary: boundary({ reviewRequired: true }) }));
    expect(screen.getByText(/5\.000 m²/)).toBeTruthy();
    expect(screen.getByText(/80 ?%/)).toBeTruthy();
    expect(screen.getByText("Grenze prüfen")).toBeTruthy();
  });

  it("shows a confirmed badge for a confirmed outline", () => {
    mount(
      site({
        boundary: boundary({ confirmedAt: "2026-11-01T10:00:00.000Z" }),
      }),
    );
    expect(screen.getByText("Bestätigt")).toBeTruthy();
  });

  it("opens the map editor from the button", () => {
    const onEditOnMap = vi.fn();
    mount(site({ boundary: boundary() }), onEditOnMap);
    fireEvent.click(
      screen.getByRole("button", { name: /Auf Karte bearbeiten/ }),
    );
    expect(onEditOnMap).toHaveBeenCalledTimes(1);
  });

  it("leaves the button out where there is no map to edit on", () => {
    renderWithProviders(<BoundaryPanel d={site({ boundary: boundary() })} />);
    expect(
      screen.queryByRole("button", { name: /Auf Karte bearbeiten/ }),
    ).toBeNull();
    expect(screen.getByText("Grundstücksgrenze")).toBeTruthy();
  });

  it("offers no restore before an edit", () => {
    mount(site({ boundary: boundary() }));
    expect(
      screen.queryByRole("button", { name: /Ursprüngliche Grenze/ }),
    ).toBeNull();
  });

  it("restores the original outline, saves and recounts", async () => {
    const original = boundary({ areaSqm: 4000, confidence: 0.7 });
    const edited = boundary({
      source: "manual",
      areaSqm: 6500,
      polygon: { type: "Polygon", coordinates: [ring(0.003)] },
    });
    const { api } = mount(
      site({ boundary: edited, boundaryBeforeManualEdit: original }),
    );
    expect(screen.getByText(/6\.500 m²/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /Ursprüngliche Grenze/ }),
    );
    await waitFor(() =>
      expect(useAppStore.getState().dealerships[0].boundary?.areaSqm).toBe(
        4000,
      ),
    );
    expect(useAppStore.getState().dealerships[0].boundaryBeforeManualEdit).toBe(
      undefined,
    );
    expect(api.scoreRisk).toHaveBeenCalled();
    expect(api.saveSession).toHaveBeenCalled();
    // The restore button is gone with the edit.
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /Ursprüngliche Grenze/ }),
      ).toBeNull(),
    );
  });

  it("adopts another suggestion only after the comparison dialog", async () => {
    mount(
      site({
        boundary: boundary({
          reviewRequired: true,
          candidates: [candidate()],
        }),
      }),
    );
    const updateBoundary = vi.fn(async () => undefined);
    const saveBoundaryEdit = vi.fn(async () => undefined);
    useAppStore.setState({
      updateBoundaryAndRescore: updateBoundary,
      saveBoundaryEdit,
    });
    // Open because the outline is still to be checked.
    fireEvent.click(await screen.findByRole("button", { name: "Übernehmen" }));
    const dialog = await screen.findByRole("dialog");
    expect(updateBoundary).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/8\.000 m²/)).toBeTruthy();
    // A weaker confidence is named before the choice.
    expect(within(dialog).getByText(/weniger sicher/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Übernehmen" }));
    await waitFor(() => expect(updateBoundary).toHaveBeenCalledTimes(1));
    const calls = updateBoundary.mock.calls as unknown as [
      string,
      BoundaryResult,
    ][];
    expect(calls[0][0]).toBe("a");
    expect(calls[0][1]).toMatchObject({
      areaSqm: 8000,
      provider: "alkis-site-core",
      reviewRequired: false,
    });
    expect(calls[0][1].confirmedAt).toBeTruthy();
    expect(saveBoundaryEdit).toHaveBeenCalledWith("a");
  });

  it("leaves the outline alone when the comparison is cancelled", async () => {
    mount(
      site({
        boundary: boundary({ reviewRequired: true, candidates: [candidate()] }),
      }),
    );
    const updateBoundary = vi.fn(async () => undefined);
    useAppStore.setState({ updateBoundaryAndRescore: updateBoundary });
    fireEvent.click(await screen.findByRole("button", { name: "Übernehmen" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(updateBoundary).not.toHaveBeenCalled();
  });
});
