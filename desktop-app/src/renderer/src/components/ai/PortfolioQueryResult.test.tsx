// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import {
  type PortfolioQuery,
  type PortfolioQueryResult as Result,
} from "@shared/portfolio-query";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { PortfolioQueryResult } from "./PortfolioQueryResult";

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

function show(q: PortfolioQuery = query, r: Result = result): HTMLElement {
  const { container } = renderWithProviders(
    <PortfolioQueryResult computed={{ query: q, result: r }} />,
  );
  return container;
}

describe("PortfolioQueryResult", () => {
  it("shows the applied filter as chips and how many sites matched", () => {
    show();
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
    show(query, { ...result, withValue: 3, declined: 1 });
    expect(
      screen.getByText("davon 1 abgelehnt, nicht in den Summen"),
    ).toBeTruthy();
    // The declined site is not one "without a value".
    expect(screen.getByText(/1 Standort ohne Wert/)).toBeTruthy();
  });

  it("lists a top list and says 'all sites' without a filter", () => {
    const top: PortfolioQuery = { measure: "count", top: 2 };
    show(top, {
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
