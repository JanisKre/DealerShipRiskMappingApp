import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "@shared/types";

const mocks = vi.hoisted(() => ({
  settings: { language: "en" } as Settings,
}));

vi.mock("../core/settings.service", () => ({
  getSettings: () => mocks.settings,
  getMcpServerToken: () => null,
}));
vi.mock("./llm-agents.service", () => ({ completeJson: vi.fn() }));

import { setPolicyForTests } from "../core/policy.service";
import { listMcpServerTools } from "./mcp-client.service";

const fetchMock = vi.fn<typeof fetch>();

function withServer(url: string): void {
  mocks.settings = {
    language: "en",
    mcpServers: [{ id: "srv", name: "Server", url, enabled: true }],
  } as Settings;
}

/** Answers every JSON-RPC request with the id it carried. */
function answerRequests(): void {
  fetchMock.mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as {
      id?: number;
      method: string;
    };
    if (body.id == null) return new Response(null, { status: 202 });
    const result =
      body.method === "initialize"
        ? { protocolVersion: "2025-06-18", serverInfo: { name: "Remote" } }
        : { tools: [] };
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: body.id, result }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
}

describe("MCP client and the machine-wide AI policy", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    setPolicyForTests(null);
    answerRequests();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setPolicyForTests(null);
  });

  it("connects without a policy", async () => {
    withServer("https://tools.example.com/mcp");
    const tools = await listMcpServerTools("srv");
    expect(tools.serverName).toBe("Remote");
    expect(fetchMock).toHaveBeenCalled();
  });

  it("refuses the connection test when AI is off", async () => {
    setPolicyForTests({ ai: { mode: "off" } });
    withServer("http://127.0.0.1:9000/mcp");
    await expect(listMcpServerTools("srv")).rejects.toThrow(
      /AI_BLOCKED_BY_POLICY/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows only this computer under local-only", async () => {
    setPolicyForTests({ ai: { mode: "local-only" } });
    withServer("https://tools.example.com/mcp");
    await expect(listMcpServerTools("srv")).rejects.toThrow(
      /AI_BLOCKED_BY_POLICY/,
    );
    expect(fetchMock).not.toHaveBeenCalled();

    withServer("http://127.0.0.1:9000/mcp");
    await expect(listMcpServerTools("srv")).resolves.toMatchObject({
      serverName: "Remote",
    });
  });

  it("allows listed hosts under allowed-hosts", async () => {
    setPolicyForTests({
      ai: { mode: "allowed-hosts", allowedHosts: ["*.corp.example"] },
    });
    withServer("https://mcp.corp.example/mcp");
    await expect(listMcpServerTools("srv")).resolves.toBeTruthy();
    withServer("https://tools.example.com/mcp");
    await expect(listMcpServerTools("srv")).rejects.toThrow(
      /AI_BLOCKED_BY_POLICY/,
    );
  });
});
