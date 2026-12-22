// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ModelThresholdNote } from "./ParametersPage";

function show(value: number): void {
  renderWithProviders(<ModelThresholdNote value={value} />, {
    api: {
      modelStatus: async () => ({
        available: true,
        installDir: "",
        downloadConfigured: true,
        active: {
          name: "Test model",
          version: "1",
          kind: "recommended",
          id: null,
          defaultConfidence: 0.55,
        },
        recommended: { name: "Test model", version: "1" },
      }),
    },
  });
}

describe("detection threshold in force (AI-6)", () => {
  it("names the model's own threshold while the field is at its default", async () => {
    show(0.22);
    expect(await screen.findByText(/Derzeit gilt 55\s?%/)).toBeTruthy();
  });

  it("says nothing when the value of the field applies", async () => {
    show(0.4);
    await Promise.resolve();
    expect(screen.queryByText(/Derzeit gilt/)).toBeNull();
  });
});
