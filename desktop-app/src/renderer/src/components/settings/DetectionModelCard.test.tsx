// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import type { IpcResponse } from "@shared/ipc-schema";
import { click, renderApp, settle } from "@renderer/test/settingsFixtures";
import { DetectionModelCard } from "./DetectionModelCard";

type Status = IpcResponse["model:status"];
const active = (
  kind: NonNullable<Status["active"]>["kind"],
): Status["active"] => ({
  name: "test-model",
  version: "1",
  kind,
  id: kind === "recommended" ? "recommended" : null,
  defaultConfidence: 0.4,
});
const status = (current: Status["active"]): Status => ({
  available: current !== null,
  installDir: "models",
  downloadConfigured: true,
  active: current,
  recommended: { name: "test-model", version: "2" },
});
const TITLE = "Fahrzeugerkennung";
const isOpen = (): string | null =>
  screen
    .getByRole("button", { name: new RegExp(`^${TITLE}`) })
    .getAttribute("aria-expanded");

describe("DetectionModelCard", () => {
  it("opens by itself when no model is installed, and looks again after the wizard", async () => {
    const { api } = renderApp(<DetectionModelCard />, {
      api: { modelStatus: async () => status(null) },
    });
    await settle();
    expect(isOpen()).toBe("true");
    expect(screen.getByText("Nicht installiert")).toBeTruthy();
    click("button", "Erkennungsmodell installieren");
    await settle();
    expect(screen.getByRole("dialog")).toBeTruthy();
    api.modelStatus.mockResolvedValue(status(active("recommended")));
    click("button", "Schließen");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Installiert")).toBeTruthy();
  });

  it("stays folded and names the model when all is well", async () => {
    renderApp(<DetectionModelCard />, {
      api: { modelStatus: async () => status(active("recommended")) },
    });
    await settle();
    expect(isOpen()).toBe("false");
    expect(screen.getByText("test-model 1")).toBeTruthy();
  });

  it.each([
    ["previous", "Frühere Version", "Empfohlenes Modell installieren"],
    ["custom", "Eigenes Modell, nicht geprüft", "Modell verwalten"],
    ["alternative", "Alternative", "Modell verwalten"],
  ] as const)(
    "says what is special about the model in use (%s)",
    async (kind, badge, action) => {
      renderApp(<DetectionModelCard />, {
        api: { modelStatus: async () => status(active(kind)) },
      });
      await settle();
      if (isOpen() === "false") click("button", new RegExp(`^${TITLE}`));
      expect(screen.getByText(badge)).toBeTruthy();
      expect(screen.getByText(/^Aktiv ist ein/)).toBeTruthy();
      expect(screen.getByRole("button", { name: action })).toBeTruthy();
    },
  );

  it("counts as missing when the status cannot be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    renderApp(<DetectionModelCard />, {
      api: { modelStatus: () => Promise.reject(new Error("no answer")) },
    });
    await settle();
    expect(screen.getByText("Nicht installiert")).toBeTruthy();
  });
});
