import { join, resolve, sep } from "node:path";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ handle: vi.fn() }));
vi.mock("electron", () => ({ protocol: { handle: mocks.handle } }));

import {
  APP_ENTRY_URL,
  contentTypeFor,
  isAppRendererUrl,
  RENDERER_CSP,
  resolveAppPath,
  serveRenderer,
} from "./app-protocol";

const root = resolve("/opt/app/out/renderer");

describe("app renderer origin (IPC sender check)", () => {
  it("accepts the bundle and, in dev, the dev server only", () => {
    expect(isAppRendererUrl("app://bundle/index.html#/settings")).toBe(true);
    expect(
      isAppRendererUrl("http://localhost:5173/", "http://localhost:5173"),
    ).toBe(true);
    expect(isAppRendererUrl("http://localhost:5173/")).toBe(false);
    expect(isAppRendererUrl("https://evil.example/")).toBe(false);
    expect(isAppRendererUrl("app://other/index.html")).toBe(false);
    expect(isAppRendererUrl("file:///etc/passwd")).toBe(false);
    expect(isAppRendererUrl("not a url")).toBe(false);
  });
});

describe("state tiles", () => {
  const TILE = "app://bundle/state-tile/BW/primary/0/0/0/18/1/1";
  const serveStateTile = vi.fn(async () => new Response("tile"));
  /** What the scheme answers a request, from a page of `referrer`. */
  const ask = async (
    url: string,
    { method = "GET", referrer = "" } = {},
  ): Promise<number> => {
    mocks.handle.mockClear();
    serveStateTile.mockClear();
    serveRenderer(root, {
      serveStateTile,
      devRendererUrl: "http://localhost:5173",
    });
    const handler = mocks.handle.mock.calls[0][1] as (
      request: object,
    ) => Promise<Response>;
    return (await handler({ url, method, referrer })).status;
  };

  it("go to their handler, everything else to the files", async () => {
    expect(await ask(TILE)).toBe(200);
    expect(serveStateTile).toHaveBeenCalledWith(TILE);
    await ask("app://bundle/assets/missing.js");
    expect(serveStateTile).not.toHaveBeenCalled();
  });

  it("are for the app's own page, in dev runs as well", async () => {
    expect(await ask(TILE, { referrer: "app://bundle/index.html" })).toBe(200);
    expect(await ask(TILE, { referrer: "http://localhost:5173/" })).toBe(200);
    expect(await ask(TILE, { referrer: "https://evil.example/" })).toBe(404);
    expect(serveStateTile).not.toHaveBeenCalled();
    expect(await ask(TILE, { method: "POST" })).toBe(405);
    expect(await ask(TILE, { method: "HEAD" })).toBe(404);
  });

  it("are allowed by name, since a dev page is not of this origin", () => {
    expect(RENDERER_CSP).toMatch(/img-src [^;]*app:\/\/bundle/);
  });
});

describe("app:// paths", () => {
  it("maps the entry page and assets below the renderer folder", () => {
    expect(resolveAppPath(root, APP_ENTRY_URL)).toBe(join(root, "index.html"));
    expect(resolveAppPath(root, "app://bundle/")).toBe(
      join(root, "index.html"),
    );
    expect(resolveAppPath(root, "app://bundle/assets/index-1.js?x#y")).toBe(
      join(root, "assets", "index-1.js"),
    );
    expect(resolveAppPath(root, "app://bundle/assets/a%20b.png")).toBe(
      join(root, "assets", "a b.png"),
    );
  });

  it("never leaves the folder and refuses other hosts", () => {
    expect(resolveAppPath(root, "app://other/index.html")).toBeNull();
    expect(resolveAppPath(root, "file:///etc/passwd")).toBeNull();
    expect(resolveAppPath(root, "app://bundle/index.html%00.js")).toBeNull();
    expect(resolveAppPath(root, "app://bundle/%E0%A4%A")).toBeNull();
    for (const url of [
      "app://bundle/../main/index.cjs",
      "app://bundle/%2e%2e/main/index.cjs",
      "app://bundle/assets/%2e%2e%2f%2e%2e%2fmain%2findex.cjs",
      "app://bundle/..%5c..%5cmain%5cindex.cjs",
      "app://other/index.html",
      "file:///opt/app/out/renderer/index.html",
      "app://bundle/%E0%A4%A",
      "app://bundle/index.html%00.js",
      "not a url",
    ]) {
      const path = resolveAppPath(root, url);
      // `..` is folded by the URL parser; what is left stays inside.
      expect(
        path === null || path.startsWith(root + sep),
        `${url} → ${String(path)}`,
      ).toBe(true);
    }
  });

  it("names the types the renderer bundle uses", () => {
    expect(contentTypeFor("index.html")).toMatch(/^text\/html/);
    expect(contentTypeFor("a.JS")).toMatch(/^text\/javascript/);
    expect(contentTypeFor("a.css")).toMatch(/^text\/css/);
    expect(contentTypeFor("a.woff2")).toBe("font/woff2");
    expect(contentTypeFor("a.unknown")).toBe("application/octet-stream");
  });

  it("keeps the header policy in step with the page's meta tag", () => {
    const html = readFileSync(resolve("src/renderer/index.html"), "utf8");
    const meta = /Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1];
    const directives = (policy: string): string[] =>
      policy
        .split(";")
        .map((d) => d.trim())
        .filter(Boolean)
        .sort();
    // The header adds form-action; everything else is the same.
    expect(directives(RENDERER_CSP)).toEqual(
      directives(`${meta}; form-action 'none'`),
    );
  });
});
