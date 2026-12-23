// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { VehiclePanel } from "./VehiclePanel";

describe("VehiclePanel", () => {
  it("does not save an empty count and says why", () => {
    renderWithProviders(
      <VehiclePanel
        d={
          {
            id: "a",
            name: "A",
            lat: 51,
            lon: 13,
            detection: { vehicleCount: 40, confidence: 0.8, model: "yolo" },
          } as AnalyzedDealership
        }
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Zahl korrigieren/i }));
    const input = screen.getByRole("spinbutton");
    const save = screen.getByRole<HTMLButtonElement>("button", {
      name: "Fahrzeugzahl speichern",
    });
    fireEvent.change(input, { target: { value: "" } });
    expect(save.disabled).toBe(true);
    expect(screen.getByText("Zum Speichern eine Zahl eingeben.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "12" } });
    expect(save.disabled).toBe(false);
  });
});
