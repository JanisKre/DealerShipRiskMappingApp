// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import {
  portfolioQueryNumbers,
  type PortfolioQuery,
  type PortfolioQueryResult as Result,
} from "@shared/portfolio-query";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { PortfolioQueryResult } from "./PortfolioQueryResult";

const QUESTION = "Wie hoch ist die Hagel-EAL im Neugeschäft ab Hagelzone 4?";

const query: PortfolioQuery = {
  filter: { minHailZone: 4, business: "new" },
  measure: "eal",
  groupBy: "hailZone",
};

const result: Result = {
  total: 12,
  matched: 5,
  measure: "eal",
  value: 12_345,
  withValue: 4,
  declined: 0,
  groups: [
    { key: "4", count: 3, value: 10_000 },
    { key: "5", count: 2, value: 2_345 },
  ],
  matchedIds: ["a", "b", "c", "d", "e"],
};

function show(
  answer: string | null,
  q: PortfolioQuery = query,
  r: Result = result,
): HTMLElement {
  const { container } = renderWithProviders(
    <PortfolioQueryResult
      computed={{
        query: q,
        result: r,
        allowed: portfolioQueryNumbers(QUESTION, q, r),
      }}
      answer={answer}
    />,
  );
  return container;
}

describe("PortfolioQueryResult", () => {
  it("shows the applied filter as chips and how many sites matched", () => {
    show(null);
    expect(screen.getByText("Hagelzone ab 4")).toBeTruthy();
    expect(screen.getByText("Neugeschäft")).toBeTruthy();
    expect(screen.getByText("5 von 12 Standorten")).toBeTruthy();
    // A site without a value is left out of the sum, and says so.
    expect(
      screen.getByText(/1 Standort ohne Wert, nicht mitgezählt/),
    ).toBeTruthy();
    expect(screen.getByText("Hagelzone 4")).toBeTruthy();
    expect(screen.getByText("Hagelzone 5")).toBeTruthy();
    expect(
      screen.getByText("Screening-Schätzung, keine Zeichnungsentscheidung."),
    ).toBeTruthy();
  });

  it("says how many declined sites the sum leaves out", () => {
    show(null, query, { ...result, withValue: 3, declined: 1 });
    expect(
      screen.getByText("davon 1 abgelehnt, nicht in den Summen"),
    ).toBeTruthy();
    // The declined site is not one "without a value".
    expect(screen.getByText(/1 Standort ohne Wert/)).toBeTruthy();
  });

  it("does not check the answer while it streams", () => {
    show(null);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/Alle Zahlen der Antwort/)).toBeNull();
  });

  it("confirms an answer whose numbers the result backs", () => {
    show("5 Standorte im Neugeschäft ab Zone 4 kommen auf 12.345 € Hagel-EAL.");
    expect(
      screen.getByText(
        "Alle Zahlen der Antwort sind durch das berechnete Ergebnis gedeckt.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("flags numbers in the answer that the result does not back", () => {
    show(
      "Die 5 Standorte kommen auf 12.345 € Hagel-EAL, davon 7.777 € in Zone 4.",
    );
    const flag = screen.getByRole("status");
    expect(flag.textContent).toContain(
      "Diese Zahlen der Antwort deckt das berechnete Ergebnis nicht",
    );
    expect(flag.textContent).toContain("7.777");
    expect(flag.textContent).not.toContain("12.345");
  });

  it("lists a top list and says 'all sites' without a filter", () => {
    const top: PortfolioQuery = { measure: "count", top: 2 };
    show(null, top, {
      total: 3,
      matched: 3,
      measure: "count",
      value: 3,
      withValue: 3,
      declined: 0,
      top: [
        { id: "a", name: "Autohaus Nord", value: 900 },
        { id: "b", name: "Autohaus Süd", value: 400 },
      ],
      matchedIds: ["a", "b", "c"],
    });
    expect(screen.getByText("Alle Standorte")).toBeTruthy();
    expect(screen.getByText("3 von 3 Standorten")).toBeTruthy();
    const rows = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(rows[0]).toContain("Autohaus Nord");
    expect(rows[1]).toContain("Autohaus Süd");
    // Counting is no estimate.
    expect(screen.queryByText(/Screening-Schätzung/)).toBeNull();
  });
});
