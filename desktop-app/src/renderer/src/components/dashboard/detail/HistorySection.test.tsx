// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { HistorySection } from "./HistorySection";

function open(history: AnalyzedDealership["history"]): void {
  renderWithProviders(
    <HistorySection
      d={{ id: "a", name: "Autohaus", lat: 51, lon: 13, history }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Änderungsverlauf/ }));
}

describe("HistorySection", () => {
  it("shows a changed value per vehicle old → new (UW-3)", () => {
    open([
      {
        at: "2026-12-21T10:00:00.000Z",
        kind: "contractChanged",
        field: "vehicleValueEur",
        before: 25_000,
        after: 45_000,
      },
    ]);
    expect(screen.getByText(/Wert je Fahrzeug \(€\)/)).toBeTruthy();
    expect(screen.getByText(/25\.000\s€.*45\.000\s€/)).toBeTruthy();
  });

  it("shows a recount on another image with its date (UW-5)", () => {
    open([
      {
        at: "2026-11-24T18:06:00.000Z",
        kind: "vehicleCountChanged",
        value: "imagery",
        from: 101,
        to: 0,
        imageDate: "2022-04-10",
      },
      {
        at: "2026-11-24T18:07:00.000Z",
        kind: "vehicleCountChanged",
        value: "imagery",
        from: 0,
        to: 101,
      },
    ]);
    expect(
      screen.getByText(/Fahrzeuge neu gezählt auf Bild vom .*2022: 101 → 0/),
    ).toBeTruthy();
    expect(
      screen.getByText("Fahrzeuge neu gezählt auf Bild ohne Datum: 0 → 101"),
    ).toBeTruthy();
  });
});
