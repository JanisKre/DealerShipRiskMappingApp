// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { DealerCase } from "@shared/dealer-case";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { QuestionnaireSection } from "@renderer/components/dashboard/QuestionnaireSection";
import { DealerCasesDialog } from "./DealerCasesDialog";

const sent: DealerCase = {
  id: "c",
  topic: "questionnaire",
  status: "sent",
  createdAt: "2026-01-01T08:00:00Z",
  createdBy: "person",
  contact: "info@autohaus.example",
  sentAt: "2026-01-01T09:00:00Z",
  dueAt: "2026-01-15",
};
const site = (
  id: string,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership =>
  ({
    id,
    name: `Autohaus ${id}`,
    lat: 48,
    lon: 11,
    risk: { eal: 1 },
    ...extra,
  }) as AnalyzedDealership;
const stored = (id: string): DealerCase[] | undefined =>
  useAppStore.getState().dealerships.find((d) => d.id === id)?.dealerCases;

beforeEach(() => {
  useAppStore.setState({
    saveSession: async () => undefined,
    proposals: [],
    dealerships: [],
  });
});

/** The section on the stored location, as the detail dialog renders it. */
function Section({ id }: Readonly<{ id: string }>): React.JSX.Element {
  const d = useAppStore((s) => s.dealerships.find((x) => x.id === id)!);
  return <QuestionnaireSection d={d} />;
}

describe("QuestionnaireSection", () => {
  it("goes from the draft to the stored reply without AI", async () => {
    useAppStore.setState({ dealerships: [site("a")] });
    renderWithProviders(<Section id="a" />);
    // Looking at it stores nothing, and without an address there is no mail.
    expect(stored("a")).toBeUndefined();
    expect(
      screen.queryByRole("link", { name: "Als E-Mail öffnen" }),
    ).toBeNull();
    fireEvent.change(screen.getByLabelText("E-Mail-Adresse des Händlers"), {
      target: { value: "info@autohaus.example" },
    });
    const href = screen
      .getByRole("link", { name: "Als E-Mail öffnen" })
      .getAttribute("href");
    expect(href).toMatch(/^mailto:info@autohaus\.example\?subject=/);
    fireEvent.click(
      screen.getByRole("button", { name: "Als gesendet markieren" }),
    );
    await waitFor(() =>
      expect(stored("a")).toMatchObject([
        { status: "sent", contact: "info@autohaus.example" },
      ]),
    );
    fireEvent.change(screen.getByLabelText("Antwort des Händlers"), {
      target: { value: "Ja, Netze über der Hauptfläche." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Antwort speichern" }));
    await waitFor(() => expect(stored("a")![0].status).toBe("answered"));
    fireEvent.click(screen.getByRole("button", { name: "Erledigt" }));
    await waitFor(() => expect(stored("a")![0].status).toBe("closed"));
    // Ready for a new one, with the address kept.
    expect(
      screen.getByLabelText<HTMLInputElement>("E-Mail-Adresse des Händlers")
        .value,
    ).toBe("info@autohaus.example");
    expect(
      screen.getByLabelText<HTMLTextAreaElement>("Antwort des Händlers").value,
    ).toBe("");
  });
});

describe("DealerCasesDialog", () => {
  const dialog = (
    <DealerCasesDialog onClose={() => undefined} onOpenSite={() => undefined} />
  );

  it("puts an overdue message first and opens it as a reminder", () => {
    useAppStore.setState({
      dealerships: [
        site("draft", {
          dealerCases: [
            {
              id: "h",
              topic: "hail",
              status: "draft",
              createdAt: "2026-07-20T00:00:00Z",
              createdBy: "rule",
              event: {
                id: "radar-1",
                date: "2026-07-19",
                hailClass: "large",
                distanceKm: 0,
              },
            },
          ],
        }),
        site("late", { dealerCases: [sent] }),
      ],
    });
    renderWithProviders(dialog);
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
    ).toEqual(["1 überfällig", "1 Entwurf"]);
    fireEvent.click(screen.getByText("Autohaus late"));
    const href = decodeURIComponent(
      screen
        .getByRole("link", { name: "Erinnerung öffnen" })
        .getAttribute("href")!,
    );
    expect(href).toContain("subject=Erinnerung: Rückfragen zum Standort");
    expect(href).toContain("noch keine Antwort");
  });

  it("drafts questionnaires only where a rule has a question of its own", async () => {
    useAppStore.setState({
      dealerships: [
        site("plain"),
        site("doubt", {
          boundary: {
            reviewRequired: true,
          } as AnalyzedDealership["boundary"],
        }),
      ],
    });
    renderWithProviders(dialog);
    fireEvent.click(
      screen.getByRole("button", { name: /Rückfragen? anlegen/ }),
    );
    await waitFor(() => expect(stored("doubt")).toHaveLength(1));
  });
});
