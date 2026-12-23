import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const GOOD = new TextEncoder().encode("the model");

vi.mock("@shared/model-release.json", async (original) => {
  const { default: release } = await original<{
    default: { files: { name: string; sha256: string }[] };
  }>();
  const sha256 = createHash("sha256").update("the model").digest("hex");
  return {
    default: {
      ...release,
      files: [{ name: "dealer_vehicles.onnx", sha256 }],
    },
  };
});

const { loadModel, MODEL_URL } = await import("./model");

let stored: Map<string, Response>;
const fetched = vi.fn<(url: string) => Promise<Response>>();

beforeEach(() => {
  stored = new Map();
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal("caches", {
    open: async () => ({
      match: async (url: string) => stored.get(url)?.clone(),
      put: async (url: string, response: Response) => stored.set(url, response),
      delete: async (url: string) => stored.delete(url),
    }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetched.mockReset();
});

const text = (bytes: ArrayBuffer): string => new TextDecoder().decode(bytes);

describe("model download (browser demo)", () => {
  it("downloads the pinned file once and reports the progress", async () => {
    fetched.mockResolvedValue(
      new Response(GOOD, { headers: { "content-length": "9" } }),
    );
    const progress = vi.fn();
    expect(text(await loadModel(progress))).toBe("the model");
    expect(progress).toHaveBeenLastCalledWith(9, 9);
    expect(text(await loadModel(progress))).toBe("the model");
    expect(fetched.mock.calls).toEqual([[MODEL_URL]]);
  });

  it("refuses a file with another checksum and does not keep it", async () => {
    fetched.mockResolvedValue(new Response("something else"));
    await expect(loadModel(vi.fn())).rejects.toThrow("not the expected model");
    expect(stored.size).toBe(0);
  });

  it("replaces a damaged copy in the cache", async () => {
    stored.set(MODEL_URL, new Response("damaged"));
    fetched.mockResolvedValue(new Response(GOOD));
    expect(text(await loadModel(vi.fn()))).toBe("the model");
    expect(await stored.get(MODEL_URL)?.clone().text()).toBe("the model");
  });

  it("works without a cache and names a failed download", async () => {
    vi.stubGlobal("caches", undefined);
    fetched.mockResolvedValueOnce(new Response(GOOD));
    expect(text(await loadModel(vi.fn()))).toBe("the model");
    fetched.mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(loadModel(vi.fn())).rejects.toThrow("answered 503");
  });
});
