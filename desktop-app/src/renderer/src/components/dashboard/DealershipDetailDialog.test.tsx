// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { AnalyzedDealership, BoundaryResult } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { DealershipDetailDialog } from "./DealershipDetailDialog";
import { isReviewCurrent } from "./reviewQueue";

// Leaflet and the tile servers are not part of what these tests check.
vi.mock("./detail/BoundaryPreview", () => ({
  BoundaryPreview: () => <div data-testid="boundary-preview" />,
}));
const notifyMock = vi.hoisted(() => ({
  success: vi.fn(),
  failed: vi.fn(),
}));
vi.mock("@renderer/lib/notify", () => ({ notify: notifyMock }));

function boundary(extra: Partial<BoundaryResult> = {}): BoundaryResult {
  return {
    source: "alkis",
    provider: "alkis-parcel",
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [13, 51],
          [13.001, 51],
          [13.001, 51.001],
          [13, 51],
        ],
      ],
    },
    areaSqm: 5000,
    confidence: 0.8,
    ...extra,
  } as BoundaryResult;
}

function site(extra: Partial<AnalyzedDealership> = {}): AnalyzedDealership {
  return {
    id: "a",
    name: "Autohaus Nord",
    lat: 51,
    lon: 13,
    ...extra,
  } as AnalyzedDealership;
}

function Live(): React.JSX.Element {
  const d = useAppStore((s) => s.dealerships.find((x) => x.id === "a")!);
  return (
    <MemoryRouter>
      <DealershipDetailDialog dealership={d} open onOpenChange={vi.fn()} />
    </MemoryRouter>
  );
}

function mount(d: AnalyzedDealership): ReturnType<typeof renderWithProviders> {
  useAppStore.setState({ dealerships: [d] });
  return renderWithProviders(<Live />, {
    api: {
      saveSession: async () => ({}) as never,
      saveSessionChanges: async () => ({ ok: false }) as never,
      scoreRisk: async () => ({ exposureEur: 1, eal: 1 }) as never,
    },
  });
}

beforeEach(() => {
  useAppStore.setState({ dealerships: [] });
  notifyMock.success.mockClear();
});

/** Presses "Undo" of the latest toast. */
function undoLatest(): void {
  notifyMock.success.mock.calls.at(-1)![1].action.onClick();
}

describe("DealershipDetailDialog review run", () => {
  const open = (id: string, name: string): AnalyzedDealership =>
    site({
      id,
      name,
      boundary: boundary({ reviewRequired: true }),
      risk: { eal: 1, perils: [], computedAt: "2026-12-01T00:00:00Z" } as never,
    });

  function Run(): React.JSX.Element {
    const [id, setId] = useState("a");
    const d = useAppStore((s) => s.dealerships.find((x) => x.id === id)!);
    return (
      <MemoryRouter>
        <DealershipDetailDialog
          dealership={d}
          open
          onOpenChange={vi.fn()}
          onNavigate={setId}
          review={{ ids: ["a", "b"], onFinish: vi.fn() }}
        />
      </MemoryRouter>
    );
  }

  it("shows the outline above the figures, says what ↵ confirmed and undoes it", async () => {
    useAppStore.setState({
      dealerships: [open("a", "Autohaus Nord"), open("b", "Autohaus Süd")],
    });
    renderWithProviders(<Run />, {
      api: {
        saveSession: async () => ({}) as never,
        saveSessionChanges: async () => ({ ok: false }) as never,
        scoreRisk: async () =>
          ({ exposureEur: 1, eal: 1, perils: [], overallScore: 1 }) as never,
      },
    });
    const title = await screen.findByText("Autohaus Nord");
    const previews = screen.getAllByTestId("boundary-preview");
    expect(previews).toHaveLength(1);
    expect(
      previews[0].compareDocumentPosition(screen.getByRole("tablist")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.keyDown(title, { key: "Enter" });
    expect(await screen.findByText("Autohaus Süd")).toBeTruthy();
    expect(notifyMock.success).toHaveBeenCalledWith(
      "Grenze von „Autohaus Nord“ bestätigt",
      expect.objectContaining({
        action: expect.objectContaining({ label: "Rückgängig" }),
      }),
    );

    undoLatest();
    // Back at the site, open again; the history keeps both steps.
    expect(await screen.findByText("Autohaus Nord")).toBeTruthy();
    const [a] = useAppStore.getState().dealerships;
    expect(a.boundary?.confirmedAt).toBeUndefined();
    expect(a.boundary?.reviewRequired).toBe(true);
    expect(isReviewCurrent(a)).toBe(false);
    expect(a.history?.map((h) => h.kind)).toEqual([
      "boundaryConfirmed",
      "reviewed",
      "reviewUndone",
    ]);
  });
});

describe("DealershipDetailDialog boundary confirmation", () => {
  it("confirms an open boundary from the header and records it", async () => {
    const { api } = mount(
      site({ boundary: boundary({ reviewRequired: true }) }),
    );
    expect(await screen.findByText("Autohaus Nord")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Grenze bestätigen" }));
    await waitFor(() =>
      expect(
        useAppStore.getState().dealerships[0].boundary?.confirmedAt,
      ).toBeTruthy(),
    );
    const [d] = useAppStore.getState().dealerships;
    expect(d.boundary?.reviewRequired).toBe(false);
    expect(d.history?.at(-1)).toMatchObject({ kind: "boundaryConfirmed" });
    expect(api.scoreRisk).toHaveBeenCalled();
    // Nothing left to confirm: the button leaves the header.
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Grenze bestätigen" }),
      ).toBeNull(),
    );
  });

  it("offers no confirmation for an outline the user already confirmed", async () => {
    mount(
      site({
        boundary: boundary({ confirmedAt: "2026-11-01T10:00:00.000Z" }),
      }),
    );
    await screen.findByText("Autohaus Nord");
    expect(
      screen.queryByRole("button", { name: "Grenze bestätigen" }),
    ).toBeNull();
  });
});
