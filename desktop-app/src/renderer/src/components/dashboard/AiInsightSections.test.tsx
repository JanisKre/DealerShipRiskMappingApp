// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";
import { reportCommentary } from "@shared/report-commentary";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { EvidenceMemoSection } from "./AiInsightSections";

const notifyMock = vi.hoisted(() => ({
  success: vi.fn(),
  failed: vi.fn(),
  copy: vi.fn(),
}));
vi.mock("@renderer/lib/notify", () => ({ notify: notifyMock }));

/**
 * The report commentary flow (docs/ai-features.md, "Report commentary"):
 * a checked memo is taken into the site report with model, prompt and
 * dates; after a re-analysis it is shown as outdated and left out of the
 * report; "Aus Bericht entfernen" deletes it. No real AI: the memo comes
 * from a fake preload.
 */

const COMPUTED_AT = "2026-11-13T00:00:00Z";
const SENTENCES = [
  "Die Hagel-EAL von 4032 EUR ist eine Screening-Schätzung.",
  "Sie beruht auf 120 erkannten Fahrzeugen.",
];

function site(computedAt = COMPUTED_AT): AnalyzedDealership {
  return {
    id: "a",
    name: "Autohaus Test",
    lat: 51,
    lon: 13,
    hailZone: 3,
    detection: { vehicleCount: 120, confidence: 0.8, model: "yolo" },
    risk: {
      overallScore: 40,
      perils: [],
      eal: 4_032,
      ealBreakdown: {
        hail: 4_032,
        total: 4_032,
        hailDetail: {
          vehicles: 120,
          exposedVehicles: 120,
          vehicleSource: "detected",
          zone: 3,
          zoneSource: "postcode",
          frequency: 0.07,
          meanSeverityEur: 480,
        },
      },
      computedAt,
    },
  } as unknown as AnalyzedDealership;
}

/** Reads the site from the store, like the detail dialog does. */
function Live(): React.JSX.Element {
  const d = useAppStore((s) => s.dealerships.find((x) => x.id === "a")!);
  return <EvidenceMemoSection d={d} />;
}

const stored = (): AnalyzedDealership => useAppStore.getState().dealerships[0];

function mount(withAi = true): ReturnType<typeof renderWithProviders> {
  const result = renderWithProviders(<Live />, {
    api: {
      getSettings: async () =>
        (withAi
          ? { llm: { provider: "local", model: "test-model" } }
          : {}) as never,
      writeEvidenceMemo: async () =>
        ({
          sentences: SENTENCES.map((text) => ({ text, facts: [] })),
          removed: [],
          model: "test-model",
          promptId: "evidenceMemo@1",
        }) as never,
      saveSession: async () => ({}) as never,
      saveSessionChanges: async () => ({ ok: false }) as never,
    },
  });
  return result;
}

async function openSection(): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name: /KI-Memo/ }));
}

beforeEach(() => {
  notifyMock.success.mockClear();
  useAppStore.setState({ dealerships: [site()] });
});

describe("report commentary in the memo section", () => {
  it("stores the approved sentences with model, prompt and dates", async () => {
    const { api } = mount();
    await openSection();
    fireEvent.click(
      screen.getByRole("button", { name: /Memo mit Zahlenprüfung schreiben/ }),
    );
    await screen.findByText(SENTENCES[0]);
    expect(api.writeEvidenceMemo).toHaveBeenCalledTimes(1);

    const before = Date.now();
    fireEvent.click(
      screen.getByRole("button", { name: /In Bericht übernehmen/ }),
    );
    await waitFor(() => expect(stored().aiCommentary).toBeDefined());
    const commentary = stored().aiCommentary!;
    expect(commentary).toMatchObject({
      sentences: SENTENCES,
      model: "test-model",
      promptId: "evidenceMemo@1",
      basedOn: COMPUTED_AT,
    });
    expect(Date.parse(commentary.createdAt)).toBeLessThanOrEqual(
      Date.parse(commentary.approvedAt),
    );
    expect(Date.parse(commentary.approvedAt)).toBeGreaterThanOrEqual(
      before - 1,
    );
    expect(api.saveSession).toHaveBeenCalled();
    expect(notifyMock.success).toHaveBeenCalledWith(
      "KI-Kommentar in den Standortbericht übernommen",
    );

    // The section shows what is in the report, with its origin.
    expect(screen.getByText("KI-Kommentar im Standortbericht")).toBeTruthy();
    expect(
      screen.getByText(/Geschrieben von test-model \(evidenceMemo@1\)/),
    ).toBeTruthy();
    expect(screen.queryByText("veraltet")).toBeNull();
    // And the report would print it.
    expect(reportCommentary(stored())?.sentences).toEqual(SENTENCES);
  });

  it("marks the commentary outdated after a re-analysis and leaves it out of the report", async () => {
    useAppStore.setState({
      dealerships: [
        {
          ...site(),
          aiCommentary: {
            sentences: SENTENCES,
            model: "test-model",
            promptId: "evidenceMemo@1",
            createdAt: "2026-12-01T09:00:00.000Z",
            basedOn: COMPUTED_AT,
            approvedAt: "2026-12-01T10:00:00.000Z",
          },
        },
      ],
    });
    mount();
    await openSection();
    expect(screen.queryByText("veraltet")).toBeNull();

    // A re-analysis gives the location a new result.
    useAppStore.setState({
      dealerships: [
        {
          ...site("2026-12-05T00:00:00Z"),
          aiCommentary: stored().aiCommentary,
        },
      ],
    });
    await screen.findByText("veraltet");
    expect(
      screen.getByText(/Der Bericht lässt den Kommentar weg/),
    ).toBeTruthy();
    expect(reportCommentary(stored())).toBeNull();
  });

  it("stays visible and removable without AI; remove deletes it", async () => {
    useAppStore.setState({
      dealerships: [
        {
          ...site(),
          aiCommentary: {
            sentences: SENTENCES,
            model: "test-model",
            promptId: "evidenceMemo@1",
            createdAt: "2026-12-01T09:00:00.000Z",
            basedOn: COMPUTED_AT,
            approvedAt: "2026-12-01T10:00:00.000Z",
          },
        },
      ],
    });
    const { api } = mount(false);
    await openSection();
    // No AI set up: nothing to write a memo with.
    expect(
      screen.queryByRole("button", { name: /Memo mit Zahlenprüfung/ }),
    ).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: /Aus Bericht entfernen/ }),
    );
    await waitFor(() => expect(stored().aiCommentary).toBeUndefined());
    expect(api.saveSession).toHaveBeenCalled();
    expect(notifyMock.success).toHaveBeenCalledWith(
      "KI-Kommentar aus dem Standortbericht entfernt",
    );
    expect(screen.queryByText("KI-Kommentar im Standortbericht")).toBeNull();
    expect(api.writeEvidenceMemo).not.toHaveBeenCalled();
  });

  it("shows nothing without AI and without a commentary", async () => {
    const { container } = mount(false);
    // Let the settings load.
    await waitFor(() => expect(window.api.getSettings).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });
});
