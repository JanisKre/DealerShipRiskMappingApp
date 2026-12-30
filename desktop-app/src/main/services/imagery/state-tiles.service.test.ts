import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cache: new Map<string, Buffer>(),
  fetch: vi.fn(),
}));
vi.mock("../core/cache.service", () => ({
  TTL: { imageryMetadata: 1 },
  cacheKeyFragment: (v: string) => (v.includes("WMTS") ? "wmts" : "wms"),
  cached: vi.fn(),
  tileCacheGet: (key: string) => mocks.cache.get(key) ?? null,
  tileCacheSet: (key: string, bytes: Buffer) => mocks.cache.set(key, bytes),
  tileCacheDelete: (key: string) => mocks.cache.delete(key),
}));
vi.mock("../core/settings.service", () => ({ getSettings: () => ({}) }));
vi.mock("../core/http.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/http.service")>()),
  fetchWithResilience: mocks.fetch,
}));

import { resetStateTiles, serveStateTile } from "./state-tiles.service";
import { forgetBlankTiles } from "./tile-load";

const jpeg = (background: string): Promise<Buffer> =>
  sharp({ create: { width: 256, height: 256, channels: 3, background } })
    .jpeg()
    .toBuffer();
const [GREY, WHITE] = [await jpeg("#808080"), await jpeg("#ffffff")];

const X = 137_736;
const Y = 90_507;
const url = (variant: string, z = 18, x = X, y = Y): string =>
  `app://bundle/state-tile/${variant}/${z}/${x}/${y}`;
const ALTERNATE = "BW/alternate/0/0/0";
const COUNTED = "BW/alternate/0/0/20";

/** The level a request asks the service for; 0 for its WMS. */
const levelOf = (raw: string): number =>
  Number(/TILEMATRIX=GoogleMapsCompatible:(\d+)/.exec(raw)?.[1] ?? 0);
type Answer = "ok" | "blank" | "refused" | "down";
function service(answer: (level: number, raw: string) => Answer): void {
  mocks.fetch.mockImplementation(async (raw: string) => {
    const kind = answer(levelOf(raw), raw);
    if (kind === "down") throw new Error("offline");
    if (kind === "refused") return new Response("", { status: 400 });
    return new Response(new Uint8Array(kind === "ok" ? GREY : WHITE));
  });
}
const levels = (): number[] =>
  mocks.fetch.mock.calls.map(([raw]) => levelOf(String(raw)));

beforeEach(() => {
  mocks.cache.clear();
  mocks.fetch.mockReset();
  forgetBlankTiles();
  resetStateTiles();
});

describe("serveStateTile", () => {
  it("answers the service's image, and keeps it for the captures", async () => {
    service(() => "ok");
    const answer = await serveStateTile(url("BW/primary/0/0/0"));
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("image/jpeg");
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
    expect(answer.headers.get("cache-control")).toBe("private, max-age=600");
    expect(Buffer.from(await answer.arrayBuffer()).equals(GREY)).toBe(true);
    expect([...mocks.cache.keys()]).toEqual([
      `tile:v2:dop:BW:wms:live:18/${Y}/${X}`,
    ]);
    await serveStateTile(url("BW/primary/0/0/0"));
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("answers 404 instead of a white tile, and keeps nothing", async () => {
    service(() => "blank");
    const answer = await serveStateTile(url("BW/primary/0/0/0"));
    expect(answer.status).toBe(404);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect((await answer.arrayBuffer()).byteLength).toBe(0);
    expect(mocks.cache.size).toBe(0);
  });

  it("asks no service for an address it does not know", async () => {
    expect((await serveStateTile(url("XX/primary/0/0/0"))).status).toBe(404);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("puts a blank tile together from the deeper level", async () => {
    service((level) => (level === 20 ? "ok" : "blank"));
    const answer = await serveStateTile(url(ALTERNATE));
    expect(answer.status).toBe(200);
    expect(levels()).toEqual([18, ...Array<number>(16).fill(20)]);
    const meta = await sharp(
      Buffer.from(await answer.arrayBuffer()),
    ).metadata();
    expect([meta.width, meta.height]).toEqual([256, 256]);
    // The children are shared with a capture; the result is kept as well.
    expect(mocks.cache.size).toBe(17);
    await serveStateTile(url(ALTERNATE));
    expect(mocks.fetch).toHaveBeenCalledTimes(17);
  });

  it("puts each child where it belongs", async () => {
    const red = await jpeg("#ff0000");
    mocks.fetch.mockImplementation(async (raw: string) =>
      levelOf(raw) === 19
        ? new Response("", { status: 400 })
        : new Response(
            // The child in the top right corner.
            new Uint8Array(
              raw.includes(`TILECOL=${X * 2 + 1}`) &&
                raw.includes(`TILEROW=${Y * 2}&`)
                ? red
                : GREY,
            ),
          ),
    );
    const answer = await serveStateTile(url(ALTERNATE, 19));
    const { data } = await sharp(Buffer.from(await answer.arrayBuffer()))
      .raw()
      .toBuffer({ resolveWithObject: true });
    const redAt = (x: number, y: number): boolean => {
      const i = (y * 256 + x) * 3;
      return data[i] > 200 && data[i + 1] < 60;
    };
    expect(redAt(200, 60)).toBe(true);
    expect([redAt(60, 60), redAt(60, 200), redAt(200, 200)]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("starts with the level the count used", async () => {
    service(() => "ok");
    await serveStateTile(url(COUNTED));
    expect(levels()).toEqual(Array<number>(16).fill(20));
    // Three levels are too many tiles: the level asked for.
    mocks.fetch.mockClear();
    await serveStateTile(url(COUNTED, 17, X >> 1, Y >> 1));
    expect(levels()).toEqual([17]);
    mocks.fetch.mockClear();
    await serveStateTile(url(COUNTED, 20));
    expect(levels()).toEqual([20]);
  });

  it("falls to the level asked for when a child is missing", async () => {
    let n = 0;
    service((level) => (level === 20 && ++n === 1 ? "refused" : "ok"));
    const answer = await serveStateTile(url(COUNTED));
    expect(answer.status).toBe(200);
    // Children still waiting were given up.
    expect(levels().filter((l) => l === 20).length).toBeLessThan(16);
    expect(levels()).toContain(18);
    // The refused child is remembered: nothing is asked for again.
    mocks.fetch.mockClear();
    await serveStateTile(url(COUNTED));
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("does not ask above or below the levels of a service", async () => {
    service(() => "ok");
    expect((await serveStateTile(url("BY/primary/0/0/0", 20))).status).toBe(
      404,
    );
    expect(
      (await serveStateTile(url("HE/primary/0/0/0", 15, 5, 5))).status,
    ).toBe(404);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});

describe("a tile cut by the state border", () => {
  /** Noisy ground with white rectangles, as [left, top, width, height]. */
  const tileWith = async (
    ...white: [number, number, number, number][]
  ): Promise<Buffer> => {
    const ground = Buffer.alloc(256 * 256 * 3);
    for (let i = 0; i < ground.length; i++) ground[i] = 60 + ((i * 37) % 90);
    for (const [left, top, width, height] of white)
      for (let y = top; y < top + height; y++)
        ground.fill(255, (y * 256 + left) * 3, (y * 256 + left + width) * 3);
    return sharp(ground, { raw: { width: 256, height: 256, channels: 3 } })
      .jpeg({ quality: 90 })
      .toBuffer();
  };
  const serve = async (bytes: Buffer): Promise<Response> => {
    mocks.fetch.mockImplementation(
      async () => new Response(new Uint8Array(bytes)),
    );
    return serveStateTile(url("BW/primary/0/0/0"));
  };

  it("shows the layer below where the service drew white", async () => {
    const answer = await serve(await tileWith([100, 0, 156, 256]));
    expect(answer.headers.get("content-type")).toBe("image/png");
    const { data } = await sharp(Buffer.from(await answer.arrayBuffer()))
      .raw()
      .toBuffer({ resolveWithObject: true });
    const alphaAt = (x: number, y: number): number =>
      data[(y * 256 + x) * 4 + 3];
    expect([alphaAt(20, 128), alphaAt(90, 5)]).toEqual([255, 255]);
    expect([alphaAt(110, 128), alphaAt(250, 250)]).toEqual([0, 0]);
  });

  it("keeps a white roof inside the tile and a small one at its edge", async () => {
    for (const roof of [
      [60, 60, 120, 120],
      [0, 0, 60, 60],
    ] as [number, number, number, number][]) {
      mocks.cache.clear();
      const bytes = await tileWith(roof);
      const answer = await serve(bytes);
      expect(Buffer.from(await answer.arrayBuffer()).equals(bytes)).toBe(true);
    }
  });
});

describe("many tiles at once", () => {
  /** Requests that stay open until they are let go. */
  function held(): { order: string[]; release: () => Promise<void> } {
    const order: string[] = [];
    const letGo: Array<() => void> = [];
    mocks.fetch.mockImplementation(async (raw: string) => {
      order.push(/BBOX=(-?[\d.]+)/.exec(raw)?.[1] ?? "");
      await new Promise<void>((resolve) => letGo.push(resolve));
      return new Response(new Uint8Array(GREY));
    });
    return {
      order,
      release: async () => {
        letGo.splice(0).forEach((go) => go());
        await new Promise((resolve) => setTimeout(resolve, 50));
      },
    };
  }

  it("asks for six at a time, the newest view first", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { order, release } = held();
      const view = (x0: number): Promise<Response>[] =>
        Array.from({ length: 10 }, (_v, i) =>
          serveStateTile(url("NW/primary/0/0/0", 18, x0 + i)),
        );
      const old = view(1_000);
      await vi.waitFor(() => expect(order).toHaveLength(6));
      vi.advanceTimersByTime(1_000);
      const next = view(200_000);
      await release();
      expect(order).toHaveLength(12);
      expect(order.slice(6).every((minX) => !minX.startsWith("-"))).toBe(true);
      for (let i = 0; i < 4; i++) await release();
      const all = await Promise.all([...old, ...next]);
      expect(all.every((r) => r.status === 200)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up the oldest beyond 250", async () => {
    const { order, release } = held();
    const tiles = Array.from({ length: 256 }, (_v, i) =>
      serveStateTile(url("NW/primary/0/0/0", 18, 1_000 + i)),
    );
    await vi.waitFor(() => expect(order).toHaveLength(6));
    let done = false;
    const all = Promise.all(tiles).then((r) => {
      done = true;
      return r;
    });
    while (!done) await release();
    const statuses = (await all).map((r) => r.status);
    // The first six were under way already and still arrive.
    expect(statuses.filter((s) => s === 404).length).toBeLessThanOrEqual(6);
    expect(statuses.slice(6 + 6).every((s) => s === 200)).toBe(true);
  });

  it("leaves a dead service alone for a moment, then asks again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      service(() => "down");
      const view = (): Promise<Response[]> =>
        Promise.all(
          Array.from({ length: 30 }, (_v, i) =>
            serveStateTile(url(ALTERNATE, 18, X + i)),
          ),
        );
      expect((await view()).every((r) => r.status === 404)).toBe(true);
      // Not one request per tile, and none for the deeper level.
      expect(mocks.fetch.mock.calls.length).toBeLessThanOrEqual(10);
      expect(levels()).not.toContain(20);
      vi.advanceTimersByTime(16_000);
      service(() => "ok");
      expect((await view()).every((r) => r.status === 200)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
