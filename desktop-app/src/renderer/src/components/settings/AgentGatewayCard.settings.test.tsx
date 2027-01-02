// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { join } from "node:path";
import {
  DEFAULT_GATEWAY_SETTINGS,
  type AgentGatewaySettings,
  type AgentGatewayStatus,
} from "@shared/agent-gateway";
import {
  click,
  expectToast,
  renderCard,
  settle,
  toasts,
  type,
  unfold,
  type DrmApi,
} from "@renderer/test/settingsFixtures";
import { AgentGatewayCard } from "./AiIntegrationsCards";

const RUNNING: AgentGatewayStatus = {
  running: true,
  port: 47_821,
  hasToken: true,
  requests: 3,
};

beforeEach(() => unfold("settings.gateway"));

async function show(
  gateway: Partial<AgentGatewaySettings> = {},
  api: Partial<DrmApi> = {},
): Promise<ReturnType<typeof renderCard>> {
  const view = renderCard((props) => <AgentGatewayCard {...props} />, {
    settings: { agentGateway: { ...DEFAULT_GATEWAY_SETTINGS, ...gateway } },
    api: { gatewayStatus: async () => RUNNING, ...api },
  });
  await settle();
  return view;
}

const disabled = (name: string): boolean =>
  screen.getByRole("switch", { name }).hasAttribute("disabled");

describe("the switches", () => {
  it("unlock only what the switch above allows", async () => {
    const { onUpdate } = await show();
    expect(disabled("MCP-Server")).toBe(true);
    expect(screen.queryByText("Verbinden")).toBeNull();

    click("switch", "Zugriff einschalten");
    await settle();
    expect(onUpdate).toHaveBeenLastCalledWith({
      agentGateway: { ...DEFAULT_GATEWAY_SETTINGS, enabled: true },
    });
    expect(disabled("MCP-Server")).toBe(false);
    expect(disabled("Bedienung erlauben")).toBe(false);

    click("switch", "MCP-Server");
    await settle();
    expect(disabled("Bedienung erlauben")).toBe(true);
  });

  it.each([
    ["Bedienung erlauben", "control"],
    ["A2A-Agent", "a2a"],
    ["AG-UI", "agUi"],
  ] as const)("store the choice (%s)", async (name, key) => {
    const { onUpdate } = await show({ enabled: true });
    click("switch", name);
    await settle();
    expect(onUpdate.mock.lastCall?.[0].agentGateway).toMatchObject({
      enabled: true,
      [key]: true,
    });
  });

  it("show the addresses that are switched on", async () => {
    await show({ enabled: true, a2a: true });
    expect(screen.getByText("MCP: http://127.0.0.1:47821/mcp")).toBeTruthy();
    expect(
      screen.getByText(
        "A2A: http://127.0.0.1:47821/.well-known/agent-card.json",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/^AG-UI: /)).toBeNull();
    expect(screen.getByText("läuft auf Port 47821")).toBeTruthy();
  });
});

describe("the port", () => {
  const port = (): HTMLElement => screen.getByRole("textbox", { name: "Port" });

  it("is stored when the field is left", async () => {
    const { onUpdate } = await show({ enabled: true });
    type(port(), "50100");
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.blur(port());
    await settle();
    expect(onUpdate.mock.lastCall?.[0].agentGateway?.port).toBe(50_100);
  });

  it.each(["80", "70000", "12.5", "abc"])("refuses %s", async (value) => {
    const { onUpdate } = await show();
    type(port(), value);
    fireEvent.blur(port());
    await expectToast(
      "Der Port muss eine ganze Zahl zwischen 1024 und 65535 sein",
    );
    expect(port()).toHaveProperty(
      "value",
      String(DEFAULT_GATEWAY_SETTINGS.port),
    );
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("is not stored again when it stayed the same", async () => {
    const { onUpdate } = await show();
    fireEvent.blur(port());
    await settle();
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe("a service that does not run", () => {
  it("says why it could not start", async () => {
    await show(
      { enabled: true },
      {
        gatewayStatus: async () => ({
          ...RUNNING,
          running: false,
          error: "port in use",
        }),
      },
    );
    expect(screen.getByText("läuft nicht")).toBeTruthy();
    expect(
      screen.getByText("Der Dienst konnte nicht starten: port in use"),
    ).toBeTruthy();
    expect(screen.queryByText("Verbinden")).toBeNull();
  });

  it("is asked again a moment after a change", async () => {
    vi.useFakeTimers();
    const { api } = await show(
      { enabled: true },
      { gatewayStatus: () => Promise.reject(new Error("starting")) },
    );
    expect(screen.queryByText(/läuft/)).toBeNull();
    api.gatewayStatus.mockResolvedValue(RUNNING);
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(screen.getByText("läuft auf Port 47821")).toBeTruthy();
  });
});

describe("connecting another program", () => {
  it("copies the token through the main process only", async () => {
    const { api } = await show(
      { enabled: true },
      { copyGatewaySetup: async () => ({ ok: true }) },
    );
    click("button", "Token kopieren");
    await expectToast("In die Zwischenablage kopiert");
    expect(api.copyGatewaySetup).toHaveBeenCalledWith("{{gateway-token}}");
    expect(api.writeClipboardText).not.toHaveBeenCalled();
  });

  it.each([
    ["was refused", async () => ({ ok: false })],
    ["failed", () => Promise.reject(new Error("no clipboard"))],
  ])("says when copying %s", async (_, copyGatewaySetup) => {
    await show({ enabled: true }, { copyGatewaySetup });
    click("button", "Token kopieren");
    await expectToast("Kopieren fehlgeschlagen");
  });

  it("replaces the token", async () => {
    const { api } = await show(
      { enabled: true },
      { rotateGatewayToken: async () => RUNNING },
    );
    click("button", "Neues Token");
    await expectToast("Neues Token erzeugt", "Das alte gilt nicht mehr.");
    api.rotateGatewayToken.mockRejectedValue(new Error("no keychain"));
    click("button", "Neues Token");
    await expectToast("no keychain");
  });

  it("saves the extension for Claude Desktop", async () => {
    const { api } = await show(
      { enabled: true },
      { saveClaudeDesktopPackage: async () => ({ path: null }) },
    );
    click("button", "Erweiterung speichern");
    await settle();
    expect(toasts()).toBe("");
    api.saveClaudeDesktopPackage.mockResolvedValue({
      path: join("downloads", "risk.mcpb"),
    });
    click("button", "Erweiterung speichern");
    await expectToast("Erweiterung gespeichert: risk.mcpb");
    api.saveClaudeDesktopPackage.mockRejectedValue(new Error("disk full"));
    click("button", "Erweiterung speichern");
    await expectToast("Export fehlgeschlagen", "disk full");
  });
});
