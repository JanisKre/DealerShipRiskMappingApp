import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cache: new Map<string, Buffer>(),
  fetch: vi.fn(),
}));
vi.mock("../core/cache.service", () => ({
  tileCacheGet: (key: string) => mocks.cache.get(key) ?? null,
  tileCacheSet: (key: string, bytes: Buffer) => mocks.cache.set(key, bytes),
  tileCacheDelete: (key: string) => mocks.cache.delete(key),
}));
vi.mock("../core/http.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/http.service")>()),
  fetchWithResilience: mocks.fetch,
}));

import { withAbortSignal } from "../analysis/job-signal";
import { fetchTile, forgetBlankTiles, loadTile, readTile } from "./tile-load";

const flat = (
  background: string,
  format: "jpeg" | "png" = "jpeg",
): Promise<Buffer<ArrayBuffer>> =>
  sharp({ create: { width: 256, height: 256, channels: 3, background } })
    .toFormat(format)
    .toBuffer()
    .then((bytes) => Buffer.from(bytes));

/** Pixels around `level` with a spread of `spread`, the same on every run. */
function noisy(level: number, spread: number): Promise<Buffer> {
  const data = Buffer.alloc(256 * 256 * 3);
  for (let i = 0; i < data.length; i++)
    data[i] = Math.min(255, level + (((i * 7919) % 13) / 12 - 0.5) * spread);
  return sharp(data, { raw: { width: 256, height: 256, channels: 3 } })
    .png()
    .toBuffer();
}

const source = { cacheId: "dop:BW:x", url: () => "https://example.test/tile" };
const gapOf = async (bytes: Buffer): Promise<string> => {
  const answer = await readTile(bytes);
  return answer.ok ? "ok" : answer.gap;
};

beforeEach(() => {
  mocks.cache.clear();
  mocks.fetch.mockReset();
  forgetBlankTiles();
});

describe("readTile", () => {
  it("takes flat white and black tiles for blank", async () => {
    expect(await gapOf(await flat("#ffffff"))).toBe("blank");
    expect(await gapOf(await flat("#fefefe", "png"))).toBe("blank");
    expect(await gapOf(await flat("#000000"))).toBe("blank");
  });

  it("takes a fully transparent tile for blank, whatever its colour", async () => {
    const clear = await sharp({
      create: {
        width: 256,
        height: 256,
        channels: 4,
        background: { r: 90, g: 120, b: 60, alpha: 0 },
      },
    })
      .png()
      .toBuffer();
    expect(await gapOf(clear)).toBe("blank");
  });

  it("keeps bright roofs, snow, dark water and flat grey", async () => {
    expect(await gapOf(await noisy(252, 6))).toBe("ok");
    expect(await gapOf(await noisy(6, 10))).toBe("ok");
    expect(await gapOf(await flat("#f0f0f0"))).toBe("ok");
    expect(await gapOf(await flat("#808080"))).toBe("ok");
    // One extreme colour, but not white or black.
    expect(await gapOf(await flat("#ffff00", "png"))).toBe("ok");
  });

  it("tells an answer that is no image", async () => {
    expect(await gapOf(Buffer.from("<ServiceException/>"))).toBe(
      "not-an-image",
    );
  });
});

describe("fetchTile", () => {
  it("tells a missing tile from a failing service", async () => {
    const answers = async (status: number): Promise<unknown> => {
      mocks.fetch.mockResolvedValueOnce(new Response("", { status }));
      return fetchTile(source, 20, 1, 1);
    };
    expect(await answers(404)).toMatchObject({ gap: "blank", down: false });
    expect(await answers(400)).toMatchObject({
      gap: "http-error",
      down: false,
    });
    expect(await answers(503)).toMatchObject({ gap: "http-error", down: true });
    mocks.fetch.mockRejectedValueOnce(new Error("offline"));
    expect(await fetchTile(source, 20, 1, 1)).toMatchObject({
      gap: "unreachable",
      down: true,
    });
  });

  it("does not repeat a request that ran out of time", async () => {
    mocks.fetch.mockResolvedValue(new Response(await flat("#808080")));
    await fetchTile(source, 20, 1, 1, { timeoutMs: 5000, retries: 0 });
    expect(mocks.fetch.mock.calls[0][2]).toEqual({
      retryTimeouts: false,
      timeoutMs: 5000,
      retries: 0,
    });
  });

  it("ends with the job instead of reporting a gap", async () => {
    const controller = new AbortController();
    mocks.fetch.mockImplementation(async () => {
      controller.abort();
      throw new DOMException("aborted", "AbortError");
    });
    await expect(
      withAbortSignal(controller.signal, () => fetchTile(source, 20, 1, 1)),
    ).rejects.toThrow(/abort/);
  });

  it("takes a tile with a blank WMTS part for blank", async () => {
    const parts = [
      { url: "https://example.test/a", dx: 0, dy: 0 },
      { url: "https://example.test/b", dx: 200, dy: 0 },
    ];
    const composed = { ...source, parts: () => parts };
    const [grey, white] = [await flat("#808080"), await flat("#ffffff")];
    mocks.fetch.mockImplementation(
      async (url: string) => new Response(url.endsWith("b") ? white : grey),
    );
    expect(await fetchTile(composed, 18, 1, 1)).toMatchObject({ gap: "blank" });
    mocks.fetch.mockImplementation(async () => new Response(grey));
    expect(await fetchTile(composed, 18, 1, 1)).toMatchObject({ ok: true });
  });
});

describe("loadTile", () => {
  it("never keeps a blank tile, and asks for it once in ten minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const white = await flat("#ffffff");
      mocks.fetch.mockImplementation(async () => new Response(white));
      for (let i = 0; i < 3; i++)
        expect((await loadTile(source, 20, 1, 1)).ok).toBe(false);
      expect(mocks.fetch).toHaveBeenCalledTimes(1);
      expect(mocks.cache.size).toBe(0);
      vi.advanceTimersByTime(11 * 60 * 1000);
      await loadTile(source, 20, 1, 1);
      expect(mocks.fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("remembers a refused tile, but not a service that failed", async () => {
    mocks.fetch.mockImplementation(
      async () => new Response("", { status: 400 }),
    );
    await loadTile(source, 20, 1, 1);
    expect(await loadTile(source, 20, 1, 1)).toMatchObject({
      gap: "http-error",
      remembered: true,
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    mocks.fetch.mockImplementation(
      async () => new Response("", { status: 503 }),
    );
    await loadTile(source, 20, 2, 2);
    await loadTile(source, 20, 2, 2);
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
  });

  it("replaces a white tile an earlier version cached", async () => {
    const key = "tile:v2:dop:BW:x:live:20/1/1";
    mocks.cache.set(key, await flat("#ffffff"));
    const grey = await flat("#808080");
    mocks.fetch.mockImplementation(async () => new Response(grey));
    expect((await loadTile(source, 20, 1, 1)).ok).toBe(true);
    expect(mocks.cache.get(key)?.equals(grey)).toBe(true);
    // From now on it comes from the cache.
    expect(await loadTile(source, 20, 1, 1)).toMatchObject({
      ok: true,
      remembered: true,
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });
});
