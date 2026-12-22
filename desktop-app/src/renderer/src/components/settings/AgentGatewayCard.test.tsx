// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { Settings } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { AgentGatewayCard } from "./AiIntegrationsCards";

// The policy is read once per page load (module cache): one policy for the
// file. AI off without `agentGateway: true` keeps the gateway off too.
const api = {
  getPolicy: async () => ({
    state: "active",
    path: "(test)",
    policy: { ai: { mode: "off" } },
  }),
  gatewayStatus: async () => ({
    running: false,
    port: 8765,
    hasToken: false,
    requests: 0,
  }),
};

describe("AgentGatewayCard", () => {
  it("is locked off with the reason when IT switched AI off", async () => {
    const settings = {
      language: "de",
      agentGateway: { enabled: true },
    } as unknown as Settings;
    renderWithProviders(
      <AgentGatewayCard settings={settings} onUpdate={async () => {}} />,
      { api: api as never },
    );
    // The card's fold button (the ⓘ next to it shares the title).
    fireEvent.click(
      screen.getAllByRole("button", {
        name: /Zugriff für andere KI-Werkzeuge/,
      })[0],
    );
    expect(
      await screen.findByText(/KI-Funktionen auf diesem Rechner abgeschaltet/),
    ).toBeTruthy();
    const toggle = screen.getAllByRole("switch")[0];
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(toggle.hasAttribute("disabled")).toBe(true);
  });
});
