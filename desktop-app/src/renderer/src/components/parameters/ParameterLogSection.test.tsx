// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ParameterLogSection } from "./ParameterLogSection";

beforeEach(() => {
  useAppStore.setState({
    parameterLog: [
      {
        at: "2026-12-14T12:37:00.000Z",
        editor: "UC",
        calibrationStatus: "own",
        changes: [
          { key: "hailFrequencyZone2", before: 0.02, after: 0.03 },
          {
            key: "hailCalibrationStatus",
            before: "placeholder",
            after: "own",
          },
          {
            key: "hailCalibrationSource",
            before: undefined,
            after: "Testquelle",
          },
          {
            key: "hailCalibrationDate",
            before: "",
            after: "2026-12-01",
          },
        ],
      },
    ],
  });
});

describe("ParameterLogSection", () => {
  it("shows every logged field by its name, never the internal key", () => {
    renderWithProviders(<ParameterLogSection />);
    fireEvent.click(
      screen.getByRole("button", { name: /Änderungsverlauf der Parameter/ }),
    );
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("hailCalibration");
    expect(text).toContain("Kalibrierungsstatus: Standardwerte → Eigene Werte");
    expect(text).toContain("Quelle der Kalibrierung: – → Testquelle");
    expect(text).toContain("Stand der Kalibrierung: – → 01.12.2026");
    expect(text).toContain("0,02 → 0,03");
  });
});
