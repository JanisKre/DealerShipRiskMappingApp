// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import {
  MCP_CLIENT_MAX_SERVERS,
  type McpServerConfig,
  type McpServerTools,
} from "@shared/mcp-client";
import {
  click,
  deferred,
  expectToast,
  renderCard,
  settle,
  type,
  unfold,
} from "@renderer/test/settingsFixtures";
import { McpServersCard } from "./AiIntegrationsCards";

const HALLS: McpServerConfig = {
  id: "halls",
  name: "Gebäudedaten",
  url: "https://mcp.example.com/mcp",
  enabled: true,
};

beforeEach(() => unfold("settings.mcp"));

function show(
  servers: McpServerConfig[] = [],
  options: Omit<Parameters<typeof renderCard>[1], "settings"> = {},
): ReturnType<typeof renderCard> {
  return renderCard((props) => <McpServersCard {...props} />, {
    settings: { mcpServers: servers },
    ...options,
  });
}

const button = (name: string): HTMLElement =>
  screen.getByRole("button", { name });
const address = (): HTMLElement =>
  screen.getByLabelText("Adresse des MCP-Servers");

describe("connecting a server", () => {
  it("adds it under its trimmed name and empties the fields", async () => {
    const { onUpdate } = show();
    expect(screen.getByText("Kein Server verbunden.")).toBeTruthy();
    expect(button("Hinzufügen")).toHaveProperty("disabled", true);
    type(screen.getByLabelText("Name"), " Schäden & Hallen ");
    type(address(), "https://mcp.example.com/mcp");
    click("button", "Hinzufügen");
    await settle();

    expect(onUpdate).toHaveBeenCalledWith({
      mcpServers: [
        {
          id: expect.stringMatching(/^sch-den-hallen-[0-9a-f]{6}$/),
          name: "Schäden & Hallen",
          url: "https://mcp.example.com/mcp",
          enabled: true,
        },
      ],
    });
    expect(
      screen.getByRole("switch", {
        name: "Schäden & Hallen im Chat verwenden",
      }),
    ).toBeTruthy();
    expect(screen.getByLabelText("Name")).toHaveProperty("value", "");
    expect(address()).toHaveProperty("value", "");
  });

  it.each([
    ["nur Text", "Das ist keine gültige Adresse."],
    ["ftp://mcp.example.com", "Die Adresse muss mit https:// beginnen."],
    [
      "https://user:test-key@mcp.example.com",
      "Zugangsdaten gehören nicht in die Adresse; nutze das Token-Feld.",
    ],
    [
      "http://mcp.example.com",
      "Unverschlüsseltes http:// ist nur für Server auf diesem Computer erlaubt.",
    ],
  ])("refuses the address %s", (url, problem) => {
    show();
    type(screen.getByLabelText("Name"), "Schäden");
    type(address(), url);
    expect(screen.getByText(problem)).toBeTruthy();
    expect(button("Hinzufügen")).toHaveProperty("disabled", true);
  });

  it("offers no further one once the limit is reached", () => {
    show(
      Array.from({ length: MCP_CLIENT_MAX_SERVERS }, (_, i) => ({
        ...HALLS,
        id: `s${i}`,
      })),
    );
    expect(screen.queryByRole("button", { name: "Hinzufügen" })).toBeNull();
  });
});

describe("a connected server", () => {
  it("can be left out of the chat", async () => {
    const other = { ...HALLS, id: "other", name: "Wetterarchiv" };
    const { onUpdate } = show([HALLS, other]);
    click("switch", "Gebäudedaten im Chat verwenden");
    await settle();
    expect(onUpdate).toHaveBeenCalledWith({
      mcpServers: [{ ...HALLS, enabled: false }, other],
    });
  });

  it("stores its token and never shows it again", async () => {
    const { api, onUpdate } = show([HALLS]);
    const field = screen.getByLabelText("Zugriffstoken (optional)");
    expect(field.getAttribute("type")).toBe("password");
    expect(button("Token speichern")).toHaveProperty("disabled", true);
    type(field, "test-key");
    click("button", "Token speichern");
    await settle();
    expect(api.setMcpServerToken).toHaveBeenCalledWith("halls", "test-key");
    expect(field).toHaveProperty("value", "");
    // The list itself carries no token.
    expect(JSON.stringify(onUpdate.mock.calls)).not.toContain("test-key");
  });

  it("removes a stored token", async () => {
    const { api } = show([{ ...HALLS, hasToken: true }]);
    expect(screen.getByPlaceholderText("Token gespeichert")).toBeTruthy();
    click("button", "Token löschen");
    await settle();
    expect(api.setMcpServerToken).toHaveBeenCalledWith("halls", "");
  });

  it("keeps the typed token when it could not be stored", async () => {
    show([HALLS], {
      api: {
        setMcpServerToken: () => Promise.reject(new Error("no keychain")),
      },
    });
    const field = screen.getByLabelText("Zugriffstoken (optional)");
    type(field, "test-key");
    click("button", "Token speichern");
    await expectToast("Speichern fehlgeschlagen", "no keychain");
    expect(field).toHaveProperty("value", "test-key");
  });

  it("lists its tools and offers only those that read", async () => {
    const answer = deferred<McpServerTools>();
    show([{ ...HALLS, allowedTools: ["roofs"], toolDigests: { roofs: "a" } }], {
      api: { mcpServerTools: () => answer.promise },
    });
    expect(screen.getByText("Im Chat freigegeben: roofs")).toBeTruthy();
    click("button", "Verbindung testen");
    await settle();
    expect(button("Verbindung testen")).toHaveProperty("disabled", true);
    await answer.resolve({
      serverName: "Hallen",
      protocolVersion: "2026-07-28",
      tools: [
        { name: "roofs", description: "", readOnly: true, digest: "a" },
        { name: "demolish", description: "", readOnly: false, digest: "b" },
      ],
    });
    expect(screen.getByText(/^Hallen: 2 Werkzeuge, davon 1/)).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: "roofs im Chat erlauben" }),
    ).toBeTruthy();
    expect(screen.queryByText("demolish")).toBeNull();
  });

  it("says why the connection failed", async () => {
    show([HALLS], {
      api: {
        mcpServerTools: () => Promise.reject(new Error("401 unauthorized")),
      },
    });
    expect(screen.getByText(/Noch kein Werkzeug freigegeben/)).toBeTruthy();
    click("button", "Verbindung testen");
    await expectToast("Verbindung fehlgeschlagen", "401 unauthorized");
    expect(button("Verbindung testen")).toHaveProperty("disabled", false);
  });

  it("says when an allowance could not be stored", async () => {
    show([HALLS], {
      failing: new Error("disk full"),
      api: {
        mcpServerTools: async () => ({
          serverName: "Hallen",
          protocolVersion: "2026-07-28",
          tools: [
            { name: "roofs", description: "", readOnly: true, digest: "a" },
          ],
        }),
      },
    });
    click("button", "Verbindung testen");
    await settle();
    click("checkbox", "roofs im Chat erlauben");
    await expectToast("Speichern fehlgeschlagen", "disk full");
  });

  it("is removed with its token, only after confirmation", async () => {
    const { api, onUpdate } = show([HALLS], {
      // Also on a computer without a keychain.
      api: {
        setMcpServerToken: () => Promise.reject(new Error("no keychain")),
      },
    });
    click("button", "Gebäudedaten entfernen");
    expect(
      screen.getByRole("dialog", { name: "„Gebäudedaten“ entfernen?" }),
    ).toBeTruthy();
    click("button", "Abbrechen");
    await settle();
    expect(onUpdate).not.toHaveBeenCalled();

    click("button", "Gebäudedaten entfernen");
    click("button", "Entfernen");
    await settle();
    expect(api.setMcpServerToken).toHaveBeenCalledWith("halls", "");
    expect(onUpdate).toHaveBeenCalledWith({ mcpServers: [] });
    expect(screen.getByText("Kein Server verbunden.")).toBeTruthy();
  });
});
