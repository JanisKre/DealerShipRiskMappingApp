import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The IPC registry as a whole: every invoke channel has a constant, a request
 * and a response schema, a main handler registered through the validating
 * wrapper, and a preload method that invokes it. Then the wrapper itself:
 * sender check, request validation and the response check. The main process
 * and the preload are loaded against a stand-in `electron`; no window, no
 * network (the one service called is mocked).
 */

type Listener = (...args: unknown[]) => unknown;

const electron = vi.hoisted(() => {
  const mainWindow = { id: 1 };
  return {
    mainWindow,
    handlers: new Map<string, Listener>(),
    listeners: new Map<string, Listener>(),
    invoked: [] as string[],
    sent: [] as string[],
    subscribed: [] as string[],
    exposed: {} as Record<string, unknown>,
    packaged: { value: false },
  };
});

vi.mock("electron", () => {
  const noop = (): void => undefined;
  return {
    app: {
      get isPackaged() {
        return electron.packaged.value;
      },
      getPath: () => "/tmp/dealership-risk-ipc-test",
      getAppPath: () => "/tmp/dealership-risk-ipc-test",
      getVersion: () => "0.0.0-test",
      getLocale: () => "de",
      on: noop,
      once: noop,
      whenReady: () => Promise.resolve(),
    },
    BrowserWindow: {
      fromWebContents: (sender: { window?: unknown }) => sender.window ?? null,
      getAllWindows: () => [],
    },
    clipboard: { writeText: noop },
    dialog: {},
    session: { defaultSession: {} },
    shell: { openExternal: noop, showItemInFolder: noop },
    safeStorage: {
      isEncryptionAvailable: () => false,
      encryptString: (s: string) => Buffer.from(s),
      decryptString: (b: Buffer) => b.toString(),
    },
    utilityProcess: { fork: vi.fn() },
    net: { fetch: vi.fn() },
    nativeImage: { createFromBuffer: vi.fn() },
    ipcMain: {
      handle: (channel: string, fn: Listener) => {
        electron.handlers.set(channel, fn);
      },
      on: (channel: string, fn: Listener) => {
        electron.listeners.set(channel, fn);
      },
      removeHandler: noop,
    },
    ipcRenderer: {
      invoke: (channel: string) => {
        electron.invoked.push(channel);
        return Promise.resolve(undefined);
      },
      send: (channel: string) => {
        electron.sent.push(channel);
      },
      on: (channel: string) => {
        electron.subscribed.push(channel);
      },
      removeListener: noop,
    },
    contextBridge: {
      exposeInMainWorld: (key: string, api: unknown) => {
        electron.exposed[key] = api;
      },
    },
  };
});

const geocode = vi.hoisted(() => vi.fn());
vi.mock("../services/search/geocoding.service", () => ({ geocode }));

import { IPC } from "@shared/ipc-channels";
import { ipcRequest, ipcResponse } from "@shared/ipc-schema";
import { APP_ENTRY_URL } from "../app-protocol";
import { checkIpcResponse, registerIpcHandlers } from "./index";

/**
 * Channels that are not invoke calls: streams started with `send` (answered
 * on `<channel>:<streamId>`), their cancels, and pushes from main to the
 * renderer. Each is checked for its own direction below.
 */
const RENDERER_TO_MAIN = [
  IPC.llmStream,
  `${IPC.llmStream}:cancel`,
  IPC.modelDownload,
  `${IPC.modelDownload}:cancel`,
  IPC.ollamaPull,
  IPC.ollamaPullCancel,
  IPC.dealerDirectoryRefresh,
  IPC.dealerDirectoryRefreshCancel,
];
const MAIN_TO_RENDERER = [
  IPC.hailModelProgress,
  IPC.stockSeriesProgress,
  IPC.analysisJobEvent,
  IPC.updateChanged,
  IPC.appFlushRequest,
  IPC.agentCommand,
  IPC.proxyAuthRequest,
];

const invokeChannels = Object.keys(ipcRequest).sort();

/**
 * An argument that survives whatever a preload method does with it before
 * it invokes: any property, call, iteration or conversion.
 */
function anything(): unknown {
  // A function target, so the proxy can also be called.
  const target = (): undefined => undefined;
  const proxy: unknown = new Proxy(target, {
    get: (_t, key) => {
      if (key === Symbol.toPrimitive) return () => "";
      if (key === Symbol.iterator) return [][Symbol.iterator].bind([]);
      if (key === "then") return undefined;
      return proxy;
    },
    apply: () => proxy,
  });
  return proxy;
}

beforeAll(async () => {
  registerIpcHandlers(() => electron.mainWindow as never);
  await import("../../preload/index");
  const api = electron.exposed["api"] as Record<string, unknown>;
  for (const method of Object.values(api)) {
    if (typeof method !== "function") continue;
    try {
      const result: unknown = method(anything(), anything(), anything());
      // Calls return a promise; streams and subscriptions a function that
      // cancels or unsubscribes (streams send their cancel channel then).
      if (result instanceof Promise) await result.catch(() => undefined);
      if (typeof result === "function") (result as () => void)();
    } catch {
      // A method that throws before invoking shows up as a missing channel.
    }
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  electron.packaged.value = false;
});

describe("IPC registry", () => {
  it("has a request and a response schema for every invoke channel", () => {
    expect(Object.keys(ipcResponse).sort()).toEqual(invokeChannels);
  });

  it("gives every IPC constant a schema or a known stream/push direction", () => {
    const known = new Set([
      ...invokeChannels,
      ...RENDERER_TO_MAIN,
      ...MAIN_TO_RENDERER,
    ]);
    const unknown = Object.values(IPC).filter(
      (channel: string) => !known.has(channel),
    );
    expect(unknown).toEqual([]);
    // And every schema has its constant.
    const constants = new Set<string>(Object.values(IPC));
    expect(invokeChannels.filter((c) => !constants.has(c))).toEqual([]);
  });

  it("registers a main handler for every invoke channel, and nothing else", () => {
    expect([...electron.handlers.keys()].sort()).toEqual(invokeChannels);
  });

  it("listens in main for every stream the renderer starts or cancels", () => {
    expect([...electron.listeners.keys()].sort()).toEqual(
      [...RENDERER_TO_MAIN].sort(),
    );
  });

  it("has a preload method that invokes every invoke channel", () => {
    const invoked = new Set(electron.invoked);
    expect(invokeChannels.filter((c) => !invoked.has(c))).toEqual([]);
    expect([...invoked].filter((c) => !(c in ipcRequest))).toEqual([]);
  });

  it("lets the preload start every stream and hear every push", () => {
    const sent = new Set(electron.sent);
    expect(RENDERER_TO_MAIN.filter((c) => !sent.has(c))).toEqual([]);
    const heard = new Set(electron.subscribed);
    expect(MAIN_TO_RENDERER.filter((c) => !heard.has(c))).toEqual([]);
  });
});

describe("IPC handler wrapper", () => {
  const trusted = {
    sender: {
      window: electron.mainWindow,
      mainFrame: { url: APP_ENTRY_URL },
    },
  };
  const event = {
    ...trusted,
    senderFrame: trusted.sender.mainFrame,
  };
  const call = (channel: string, input: unknown, e: unknown = event): unknown =>
    electron.handlers.get(channel)!(e, input);

  it("rejects a sender that is not the app's main frame", async () => {
    const frame = { url: "https://example.com/" };
    await expect(
      call(
        IPC.geocode,
        { query: "Berlin" },
        {
          sender: { window: electron.mainWindow, mainFrame: frame },
          senderFrame: frame,
        },
      ),
    ).rejects.toThrow("Rejected IPC sender");
    await expect(
      call(
        IPC.geocode,
        { query: "Berlin" },
        {
          sender: { window: { id: 2 }, mainFrame: event.senderFrame },
          senderFrame: event.senderFrame,
        },
      ),
    ).rejects.toThrow("Rejected IPC sender");
    expect(geocode).not.toHaveBeenCalled();
  });

  it("rejects a payload that does not match the request schema", async () => {
    await expect(call(IPC.geocode, { query: 42 })).rejects.toThrow();
    expect(geocode).not.toHaveBeenCalled();
  });

  it("passes the parsed request on and returns a valid response unchanged", async () => {
    const hits = [{ label: "Berlin", lat: 52.5, lon: 13.4 }];
    geocode.mockResolvedValueOnce(hits);
    const error = vi.spyOn(console, "error");
    await expect(call(IPC.geocode, { query: "Berlin" })).resolves.toBe(hits);
    expect(geocode).toHaveBeenCalledWith("Berlin", undefined);
    expect(error).not.toHaveBeenCalled();
  });

  it("logs a response that does not match its schema, without failing the call", async () => {
    const wrong = [{ label: "Berlin", lat: 952, lon: 13.4 }];
    geocode.mockResolvedValueOnce(wrong);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(call(IPC.geocode, { query: "Berlin" })).resolves.toBe(wrong);
    expect(error).toHaveBeenCalledWith(
      "IPC response does not match its schema",
      expect.objectContaining({
        event: "ipc-response-mismatch",
        channel: IPC.geocode,
        issues: [expect.objectContaining({ path: "0.lat" })],
      }),
    );
  });

  it("does not check responses in a packaged build", async () => {
    electron.packaged.value = true;
    geocode.mockResolvedValueOnce([{ label: "Berlin", lat: 952, lon: 0 }]);
    const error = vi.spyOn(console, "error");
    await call(IPC.geocode, { query: "Berlin" });
    expect(error).not.toHaveBeenCalled();
  });

  it("checks a response against the schema of its channel", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(checkIpcResponse(IPC.decisionsSetKey, { ok: true })).toBe(true);
    expect(checkIpcResponse(IPC.decisionsSetKey, { ok: "yes" })).toBe(false);
  });
});
