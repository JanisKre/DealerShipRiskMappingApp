import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  DEFAULT_GATEWAY_SETTINGS,
  GATEWAY_TOKEN_PLACEHOLDER,
} from "@shared/agent-gateway";
import { readZipEntries } from "../../io/zip";
import { claudeDesktopPackage } from "./claude-desktop-package";
import { AgentGatewayServer } from "./server";

const TOKEN = "t".repeat(64);
const entries = (): Map<string, string> =>
  new Map(
    readZipEntries(claudeDesktopPackage(47821, "0.9.0")).map((e) => [
      e.name,
      e.read().toString("utf8"),
    ]),
  );

describe("the extension file for Claude Desktop", () => {
  it("holds a manifest and the bridge, and no token", () => {
    const files = entries();
    expect([...files.keys()]).toEqual(["manifest.json", "server/index.js"]);
    const manifest = JSON.parse(files.get("manifest.json")!) as {
      server: { entry_point: string; mcp_config: object };
      user_config: { token: object; port: object };
    };
    expect(manifest).toMatchObject({
      manifest_version: "0.3",
      name: "dealership-risk",
      version: "0.9.0",
    });
    expect(files.has(manifest.server.entry_point)).toBe(true);
    expect(manifest.user_config.token).toMatchObject({
      sensitive: true,
      required: true,
    });
    expect(manifest.user_config.port).toMatchObject({ default: 47821 });
    expect([...files.values()].join()).not.toContain(GATEWAY_TOKEN_PLACEHOLDER);
  });
});

describe("the bridge program", () => {
  let dir: string;
  let script: string;
  const running: Array<{ stop: () => void | Promise<void> }> = [];

  beforeAll(() => {
    // As Claude Desktop runs it: unpacked, away from the project.
    dir = mkdtempSync(join(tmpdir(), "drm-bridge-"));
    script = join(dir, "index.js");
    writeFileSync(script, entries().get("server/index.js")!);
  });
  afterEach(async () => {
    for (const { stop } of running.splice(0)) await stop();
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  async function gateway(port = 0): Promise<AgentGatewayServer> {
    const server = new AgentGatewayServer(
      { ...DEFAULT_GATEWAY_SETTINGS, enabled: true },
      {
        data: { listPortfolios: () => [], loadPortfolio: () => null },
        token: TOKEN,
        appVersion: "0.9.0",
        chat: () => {
          throw new Error("not used");
        },
      },
    );
    await server.start(port);
    running.push({ stop: () => server.stop() });
    return server;
  }

  function bridge(
    port: number,
    token = TOKEN,
  ): {
    child: ChildProcessWithoutNullStreams;
    send: (message: object) => void;
    next: () => Promise<Record<string, unknown>>;
  } {
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, DRM_PORT: String(port), DRM_TOKEN: token },
    });
    running.push({ stop: () => void child.kill() });
    const lines = createInterface({ input: child.stdout })[
      Symbol.asyncIterator
    ]();
    return {
      child,
      send: (message) => child.stdin.write(`${JSON.stringify(message)}\n`),
      next: async () =>
        JSON.parse((await lines.next()).value as string) as Record<
          string,
          unknown
        >,
    };
  }

  const initialize = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-11-25", capabilities: {} },
  };
  const list = { jsonrpc: "2.0", id: 2, method: "tools/list" };
  const call = {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "list_portfolios", arguments: {} },
  };

  it("passes requests to the app and answers back", async () => {
    const server = await gateway();
    const b = bridge(server.boundPort);
    b.send(initialize);
    expect(await b.next()).toMatchObject({
      id: 1,
      result: { serverInfo: { version: "0.9.0" } },
    });
    // A notification gets no line; the next answer belongs to the list.
    b.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    b.send(list);
    const tools = (await b.next()) as {
      id: number;
      result: { tools: object[] };
    };
    expect(tools.id).toBe(2);
    expect(tools.result.tools.length).toBeGreaterThan(5);
  });

  it("starts before the app and announces its tools once it is open", async () => {
    // A port that was free a moment ago.
    const first = await gateway();
    const port = first.boundPort;
    await first.stop();

    const b = bridge(port);
    b.send(initialize);
    expect(await b.next()).toMatchObject({
      result: { capabilities: { tools: { listChanged: true } } },
    });
    b.send(call);
    const refused = await b.next();
    expect(refused).toMatchObject({ id: 3, result: { isError: true } });
    expect(JSON.stringify(refused)).toContain("open the app");

    await gateway(port);
    expect(await b.next()).toEqual({
      jsonrpc: "2.0",
      method: "notifications/tools/list_changed",
    });
  }, 15_000);

  it("names a wrong token and ends with its input", async () => {
    const server = await gateway();
    const b = bridge(server.boundPort, "wrong");
    b.send(call);
    expect(JSON.stringify(await b.next())).toContain(
      "did not accept the token",
    );
    const ended = new Promise((resolve) => b.child.once("exit", resolve));
    b.child.stdin.end();
    expect(await ended).toBe(0);
  });
});
