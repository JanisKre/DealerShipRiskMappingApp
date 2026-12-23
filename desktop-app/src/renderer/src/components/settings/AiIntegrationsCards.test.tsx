// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { Settings } from "@shared/types";
import type { McpRemoteTool, McpServerConfig } from "@shared/mcp-client";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { AgentGatewayCard, McpServersCard } from "./AiIntegrationsCards";

const DIGEST = "a".repeat(64);
const tool: McpRemoteTool = {
  name: "lookup",
  description: "Claims by postcode",
  readOnly: true,
  inputSchema: { type: "object", properties: { plz: {}, context: {} } },
  digest: DIGEST,
};

describe("McpServersCard", () => {
  const show = (
    server: Partial<McpServerConfig>,
  ): { onUpdate: ReturnType<typeof vi.fn> } => {
    const onUpdate = vi.fn(async () => {});
    renderWithProviders(
      <McpServersCard
        settings={
          {
            language: "de",
            mcpServers: [
              {
                id: "s",
                name: "Schäden",
                url: "https://mcp.example.com/mcp",
                enabled: true,
                ...server,
              },
            ],
          } as unknown as Settings
        }
        onUpdate={onUpdate}
      />,
      {
        api: {
          mcpServerTools: async () => ({
            serverName: "Schäden",
            protocolVersion: "2026-07-28",
            tools: [tool],
          }),
        } as never,
      },
    );
    return { onUpdate };
  };
  const test = (): void =>
    void fireEvent.click(
      screen.getByRole("button", { name: "Verbindung testen" }),
    );
  const tick = (): Promise<HTMLElement> =>
    screen.findByRole("checkbox", { name: "lookup im Chat erlauben" });

  it("opens and asks to confirm a tool an earlier version allowed", async () => {
    const { onUpdate } = show({ allowedTools: ["lookup"] });
    expect(screen.getByText("Bitte bestätigen")).toBeTruthy();
    expect(screen.getByText(/erst wieder genutzt.*lookup/)).toBeTruthy();
    test();
    const box = await tick();
    expect(box.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(/In einer früheren Version/)).toBeTruthy();
    expect(screen.getByText("Eingaben: plz, context")).toBeTruthy();
    fireEvent.click(box);
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    // The allowance is for the tool as shown.
    expect(onUpdate).toHaveBeenCalledWith({
      mcpServers: [
        expect.objectContaining({
          allowedTools: ["lookup"],
          toolDigests: { lookup: DIGEST },
        }),
      ],
    });
  });

  it("says that a tool changed since it was allowed", async () => {
    show({
      allowedTools: ["lookup", "other"],
      toolDigests: { lookup: "b".repeat(64) },
    });
    test();
    expect((await tick()).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("Geändert")).toBeTruthy();
    expect(screen.getByText(/nicht mehr die, die du freigegeben/)).toBeTruthy();
  });

  it("removes the allowance with the tick", async () => {
    const { onUpdate } = show({
      allowedTools: ["lookup"],
      toolDigests: { lookup: DIGEST },
    });
    fireEvent.click(
      screen.getAllByRole("button", { name: /Eigene Datenquellen/ })[0],
    );
    test();
    const box = await tick();
    expect(box.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText("Geändert")).toBeNull();
    fireEvent.click(box);
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate).toHaveBeenCalledWith({
      mcpServers: [
        expect.objectContaining({ allowedTools: [], toolDigests: {} }),
      ],
    });
  });
});

describe("AgentGatewayCard, texts to copy", () => {
  it("copies the prompt for an AI without the token, the command with it", async () => {
    const { api } = renderWithProviders(
      <AgentGatewayCard
        settings={
          {
            language: "de",
            agentGateway: { enabled: true, port: 47821 },
          } as unknown as Settings
        }
        onUpdate={async () => {}}
      />,
      {
        api: {
          getPolicy: async () => ({ state: "none", path: "", policy: null }),
          gatewayStatus: async () => ({
            running: true,
            port: 47821,
            hasToken: true,
            requests: 0,
          }),
          copyGatewaySetup: async () => ({ ok: true }),
          writeClipboardText: async () => ({ ok: true }),
        } as never,
      },
    );
    fireEvent.click(
      screen.getAllByRole("button", {
        name: /Zugriff für andere KI-Werkzeuge/,
      })[0],
    );
    const copies = await screen.findAllByRole("button", { name: "Kopieren" });
    expect(copies).toHaveLength(2);
    fireEvent.click(copies[0]);
    await waitFor(() => expect(api.writeClipboardText).toHaveBeenCalled());
    const [prompt] = api.writeClipboardText.mock.calls[0] as [string];
    expect(prompt).toContain("Bearer YOUR_TOKEN");
    expect(prompt).toContain("anstelle von YOUR_TOKEN");
    // The main process would replace this mark with the token.
    expect(prompt).not.toContain("{{");
    expect(api.copyGatewaySetup).not.toHaveBeenCalled();
    fireEvent.click(copies[1]);
    await waitFor(() => expect(api.copyGatewaySetup).toHaveBeenCalled());
    expect(api.copyGatewaySetup.mock.calls[0][0]).toContain(
      "Bearer {{gateway-token}}",
    );
  });
});
