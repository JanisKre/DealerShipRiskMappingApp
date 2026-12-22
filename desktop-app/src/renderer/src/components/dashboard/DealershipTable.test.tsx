// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { NO_IMAGE_METHOD } from "@shared/risk-math";
import type { AnalyzedDealership } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { DealershipTable } from "./DealershipTable";

function site(id: string, name: string, extra = {}): AnalyzedDealership {
  return { id, name, lat: 51, lon: 13, ...extra } as AnalyzedDealership;
}

const sites = [
  site("c", "Citroën Mitte", { address: "Weg 1, 80331 München" }),
  site("a", "Audi Nord", { address: "Weg 2, 01219 Dresden" }),
  site("b", "BMW Süd", { address: "Weg 3, 20095 Hamburg" }),
];

/** Names in the order the table shows them. */
function shownNames(): string[] {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("button")[0].textContent ?? "");
}

function openChooser(): void {
  const trigger = screen.getByRole("button", { name: "Spalten" });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
}

describe("DealershipTable", () => {
  it("shows every site and opens its details from the name", () => {
    const onSelect = vi.fn();
    renderWithProviders(
      <DealershipTable dealerships={sites} onSelect={onSelect} />,
    );
    expect(shownNames().sort()).toEqual([
      "Audi Nord",
      "BMW Süd",
      "Citroën Mitte",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Audi Nord/ }));
    expect(onSelect).toHaveBeenCalledWith(sites[1]);
  });

  it("marks a declined site and one without an image", () => {
    renderWithProviders(
      <DealershipTable
        dealerships={[
          site("d", "Declined", {
            review: { status: "decline", decidedAt: "2026-12-01T00:00:00Z" },
          }),
          site("n", "No image", {
            detection: {
              vehicleCount: 0,
              confidence: 0,
              model: "dealer_vehicles",
              evidence: { method: NO_IMAGE_METHOD, limitations: [] },
            },
            risk: { overallScore: 1, perils: [], eal: 0, exposureEur: 0 },
          }),
        ]}
        onSelect={vi.fn()}
      />,
    );
    const row = (name: string): string =>
      screen.getByRole("button", { name: new RegExp(name) }).closest("tr")
        ?.textContent ?? "";
    expect(row("Declined")).toContain("abgelehnt, nicht in den Summen");
    expect(row("No image")).toContain("Luftbild fehlt");
    expect(row("No image")).not.toContain("0 Fahrzeuge");
  });

  it("sorts by name and reverses on the second click", () => {
    renderWithProviders(
      <DealershipTable dealerships={sites} onSelect={vi.fn()} />,
    );
    const header = screen.getByRole("columnheader", { name: /Name/ });
    fireEvent.click(within(header).getByRole("button"));
    const first = shownNames();
    expect(header.getAttribute("aria-sort")).not.toBe("none");
    expect(first).toEqual(
      header.getAttribute("aria-sort") === "ascending"
        ? ["Audi Nord", "BMW Süd", "Citroën Mitte"]
        : ["Citroën Mitte", "BMW Süd", "Audi Nord"],
    );
    fireEvent.click(within(header).getByRole("button"));
    expect(shownNames()).toEqual([...first].reverse());
  });

  it("filters the rows with the search box", () => {
    renderWithProviders(
      <DealershipTable dealerships={sites} onSelect={vi.fn()} />,
    );
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "hamburg" },
    });
    expect(shownNames()).toEqual(["BMW Süd"]);
  });

  it("adds a column from the chooser and stores the choice", async () => {
    const { api } = renderWithProviders(
      <DealershipTable dealerships={sites} onSelect={vi.fn()} />,
      { api: { getSettings: async () => ({ tableColumns: [] }) as never } },
    );
    expect(
      screen.queryByRole("columnheader", { name: /PLZ/, hidden: true }),
    ).toBeNull();
    openChooser();
    fireEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: /PLZ/ }),
    );
    await waitFor(() =>
      expect(api.setSettings).toHaveBeenCalledWith({
        tableColumns: ["postcode"],
      }),
    );
    expect(
      screen.getByRole("columnheader", { name: /PLZ/, hidden: true }),
    ).toBeTruthy();
    expect(
      screen.getByText("01219", { ignore: "[role=menuitemcheckbox]" }),
    ).toBeTruthy();
  });

  it("restores the stored columns and removes one again", async () => {
    const { api } = renderWithProviders(
      <DealershipTable dealerships={sites} onSelect={vi.fn()} />,
      {
        api: {
          getSettings: async () =>
            ({ tableColumns: ["postcode", "limit", "bogus"] }) as never,
        },
      },
    );
    expect(
      await screen.findByRole("columnheader", { name: /PLZ/, hidden: true }),
    ).toBeTruthy();
    openChooser();
    const box = await screen.findByRole("menuitemcheckbox", { name: /PLZ/ });
    expect(box.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(box);
    await waitFor(() =>
      expect(api.setSettings).toHaveBeenCalledWith({ tableColumns: ["limit"] }),
    );
    expect(
      screen.queryByRole("columnheader", { name: /PLZ/, hidden: true }),
    ).toBeNull();
  });
});
