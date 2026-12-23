import { createHash } from "crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ALTERNATIVE_MODELS,
  installableModelId,
  modelKind,
} from "@shared/model-catalog";
import { parseVehicleModelManifest } from "@shared/model-manifest";
import {
  MODEL_RELEASE,
  modelReleaseFile,
  modelReleaseUrls,
  type ModelRelease,
} from "@shared/model-release";

const fetchMock = vi.fn();
const resetDetectorMock = vi.fn();

vi.mock("../core/http.service", () => ({
  fetchWithResilience: (...args: unknown[]) => fetchMock(...args),
}));
vi.mock("./detection.service", () => ({
  modelsDir: () => "/unused",
  bundledModelDirs: () => [],
  TRAINED_MODEL_FILENAME: "dealer_vehicles.onnx",
  resetDetector: () => resetDetectorMock(),
}));

const {
  downloadModel,
  importCustomModel,
  installAlternativeModel,
  installRecommendedModel,
  MODEL_DOWNLOAD_URL,
  MODEL_INSTALL_FILENAME,
} = await import("./model.service");

const sha = (data: Buffer | string): string =>
  createHash("sha256").update(data).digest("hex");

const onnxBytes = Buffer.from("fake onnx model bytes");
function manifestFor(onnxSha: string): string {
  return JSON.stringify({
    schemaVersion: 1,
    name: "dealer_vehicles",
    version: "test",
    task: "obb",
    imgsz: 640,
    gsdM: 0.1,
    classes: { "0": "car" },
    vehicleClasses: { "0": "car" },
    sha256: onnxSha,
  });
}

function releaseFor(manifest: string, onnx: Buffer): ModelRelease {
  return {
    label: "Test model",
    version: "test-1",
    previous: [],
    repository: "owner/repo",
    tag: "model-test-1",
    files: [
      { name: "dealer_vehicles.json", sha256: sha(manifest) },
      { name: "dealer_vehicles.onnx", sha256: sha(onnx) },
    ],
  };
}

function serve(files: Record<string, Buffer | string>): void {
  fetchMock.mockImplementation((url: string) => {
    const name = decodeURIComponent(url.split("/").pop() ?? "");
    const body = files[name];
    return Promise.resolve(
      body === undefined
        ? new Response("missing", { status: 404 })
        : new Response(typeof body === "string" ? body : new Uint8Array(body), {
            headers: { "content-length": String(Buffer.byteLength(body)) },
          }),
    );
  });
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "model-download-"));
  fetchMock.mockReset();
  resetDetectorMock.mockReset();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("model release pin", () => {
  it("downloads the fine-tuned model from a pinned, non-latest release", () => {
    expect(MODEL_INSTALL_FILENAME).toBe("dealer_vehicles.onnx");
    expect(MODEL_DOWNLOAD_URL).toBe(
      `https://github.com/JanisKre/DealerShipRiskMappingApp/releases/download/${MODEL_RELEASE.tag}/dealer_vehicles.onnx`,
    );
    expect(MODEL_DOWNLOAD_URL).not.toContain("/latest/");
  });

  it("tries the pinned Hugging Face commit first, then the GitHub release", () => {
    const hub = MODEL_RELEASE.huggingFace;
    expect(hub?.revision).toMatch(/^[0-9a-f]{40}$/);
    expect(modelReleaseUrls(MODEL_RELEASE, "dealer_vehicles.onnx")).toEqual([
      `https://huggingface.co/${hub?.repository}/resolve/${hub?.revision}/dealer_vehicles.onnx`,
      MODEL_DOWNLOAD_URL,
    ]);
  });

  it("tells the recommended model from an earlier one and an own one", () => {
    expect(modelKind(modelReleaseFile(MODEL_RELEASE, "onnx").sha256)).toBe(
      "recommended",
    );
    expect(MODEL_RELEASE.previous.length).toBeGreaterThan(0);
    for (const earlier of MODEL_RELEASE.previous) {
      expect(modelKind(earlier.sha256)).toBe("previous");
    }
    expect(modelKind("0".repeat(64))).toBe("custom");
    expect(modelKind(undefined)).toBe("custom");
  });
});

describe("downloadModel", () => {
  it("installs model and manifest after both checksums match", async () => {
    const manifest = manifestFor(sha(onnxBytes));
    serve({
      "dealer_vehicles.json": manifest,
      "dealer_vehicles.onnx": onnxBytes,
    });
    const progress = vi.fn();

    await downloadModel(
      progress,
      new AbortController().signal,
      releaseFor(manifest, onnxBytes),
      dir,
    );

    expect(readFileSync(join(dir, "dealer_vehicles.onnx"))).toEqual(onnxBytes);
    expect(readFileSync(join(dir, "dealer_vehicles.json"), "utf8")).toBe(
      manifest,
    );
    expect(progress).toHaveBeenLastCalledWith(
      onnxBytes.length,
      onnxBytes.length,
    );
    expect(resetDetectorMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://github.com/owner/repo/releases/download/model-test-1/dealer_vehicles.json",
    );
  });

  it("rejects a model whose bytes differ from the pinned hash and leaves nothing behind", async () => {
    const manifest = manifestFor(sha(onnxBytes));
    serve({
      "dealer_vehicles.json": manifest,
      "dealer_vehicles.onnx": Buffer.from("tampered"),
    });

    await expect(
      downloadModel(
        vi.fn(),
        new AbortController().signal,
        releaseFor(manifest, onnxBytes),
        dir,
      ),
    ).rejects.toThrow(/pinned checksum/);
    expect(readdirSync(dir)).toEqual([]);
    expect(resetDetectorMock).not.toHaveBeenCalled();
  });

  it("rejects a manifest that describes a different model", async () => {
    const manifest = manifestFor(sha("another model"));
    serve({
      "dealer_vehicles.json": manifest,
      "dealer_vehicles.onnx": onnxBytes,
    });

    await expect(
      downloadModel(
        vi.fn(),
        new AbortController().signal,
        releaseFor(manifest, onnxBytes),
        dir,
      ),
    ).rejects.toThrow(/does not describe the pinned model/);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("reports a missing release asset as a failed download", async () => {
    const manifest = manifestFor(sha(onnxBytes));
    serve({ "dealer_vehicles.json": manifest });

    await expect(
      downloadModel(
        vi.fn(),
        new AbortController().signal,
        releaseFor(manifest, onnxBytes),
        dir,
      ),
    ).rejects.toThrow(/HTTP 404/);
    expect(existsSync(join(dir, "dealer_vehicles.onnx"))).toBe(false);
    expect(existsSync(join(dir, "dealer_vehicles.json"))).toBe(false);
  });
});

describe("download sources", () => {
  const hub = { repository: "owner/model", revision: "a".repeat(40) };

  it("falls back to the GitHub release when Hugging Face fails or serves other bytes", async () => {
    const manifest = manifestFor(sha(onnxBytes));
    const release = { ...releaseFor(manifest, onnxBytes), huggingFace: hub };
    fetchMock.mockImplementation((url: string) => {
      const name = url.split("/").pop() ?? "";
      if (url.startsWith("https://huggingface.co/")) {
        // The manifest is missing there, the model is a different file.
        return Promise.resolve(
          name.endsWith(".json")
            ? new Response("gone", { status: 503 })
            : new Response("other bytes"),
        );
      }
      return Promise.resolve(
        new Response(
          name.endsWith(".json") ? manifest : new Uint8Array(onnxBytes),
        ),
      );
    });

    await downloadModel(vi.fn(), new AbortController().signal, release, dir);

    expect(readFileSync(join(dir, "dealer_vehicles.onnx"))).toEqual(onnxBytes);
    expect(
      fetchMock.mock.calls.map((c) => new URL(c[0] as string).host),
    ).toEqual(["huggingface.co", "github.com", "huggingface.co", "github.com"]);
  });

  it("does not try the next source after an abort", async () => {
    const manifest = manifestFor(sha(onnxBytes));
    const release = { ...releaseFor(manifest, onnxBytes), huggingFace: hub };
    const controller = new AbortController();
    fetchMock.mockImplementation(() => {
      controller.abort();
      return Promise.reject(new Error("aborted"));
    });

    await expect(
      downloadModel(vi.fn(), controller.signal, release, dir),
    ).rejects.toThrow(/aborted/);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe("installRecommendedModel", () => {
  it("removes an own model instead of downloading when the app came with the recommended one", async () => {
    const manifest = manifestFor(sha(onnxBytes));
    const bundled = join(dir, "bundled");
    const user = join(dir, "user");
    mkdirSync(bundled);
    mkdirSync(user);
    writeFileSync(join(bundled, "dealer_vehicles.onnx"), onnxBytes);
    writeFileSync(join(bundled, "dealer_vehicles.json"), manifest);
    writeFileSync(join(user, "dealer_vehicles.onnx"), "own model");
    writeFileSync(join(user, "dealer_vehicles.json"), "{}");

    await installRecommendedModel(
      vi.fn(),
      new AbortController().signal,
      releaseFor(manifest, onnxBytes),
      user,
      [join(dir, "missing"), bundled],
    );

    expect(readdirSync(user)).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(resetDetectorMock).toHaveBeenCalledOnce();
  });

  it("downloads when the bundled copy is not the recommended model", async () => {
    const manifest = manifestFor(sha(onnxBytes));
    const bundled = join(dir, "bundled");
    mkdirSync(bundled);
    writeFileSync(join(bundled, "dealer_vehicles.onnx"), "an earlier model");
    writeFileSync(join(bundled, "dealer_vehicles.json"), manifest);
    serve({
      "dealer_vehicles.json": manifest,
      "dealer_vehicles.onnx": onnxBytes,
    });

    await installRecommendedModel(
      vi.fn(),
      new AbortController().signal,
      releaseFor(manifest, onnxBytes),
      join(dir, "user"),
      [bundled],
    );

    expect(readFileSync(join(dir, "user", "dealer_vehicles.onnx"))).toEqual(
      onnxBytes,
    );
  });
});

describe("alternative models", () => {
  it("are pinned by commit and hash and described by a valid manifest", () => {
    for (const model of ALTERNATIVE_MODELS) {
      expect(model.url).toMatch(
        /^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\/.+\.onnx$/,
      );
      expect(parseVehicleModelManifest(model.manifest)).not.toBeNull();
      expect(model.manifest.sha256).toBe(model.sha256);
      expect(modelKind(model.sha256)).toBe("alternative");
      expect(installableModelId(model.sha256)).toBe(model.id);
    }
    expect(installableModelId("0".repeat(64))).toBeNull();
  });

  it("counts worse than the recommended model on the same test sites", () => {
    // The wizard recommends the model that counts best.
    for (const model of ALTERNATIVE_MODELS) {
      expect(model.test.sites).toBe(MODEL_RELEASE.test?.sites);
      expect(model.test.countMae).toBeGreaterThan(
        MODEL_RELEASE.test?.countMae ?? Infinity,
      );
    }
  });

  const fake = {
    ...ALTERNATIVE_MODELS[0],
    sha256: sha(onnxBytes),
    manifest: { ...ALTERNATIVE_MODELS[0].manifest, sha256: sha(onnxBytes) },
  };

  it("installs the file with the manifest from the app", async () => {
    serve({ "model.onnx": onnxBytes });
    await installAlternativeModel(
      fake,
      vi.fn(),
      new AbortController().signal,
      dir,
    );
    expect(readFileSync(join(dir, "dealer_vehicles.onnx"))).toEqual(onnxBytes);
    expect(
      parseVehicleModelManifest(
        JSON.parse(readFileSync(join(dir, "dealer_vehicles.json"), "utf8")),
      ),
    ).toEqual(fake.manifest);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe(fake.url);
    expect(resetDetectorMock).toHaveBeenCalledOnce();
  });

  it("keeps the active model when the download has other bytes", async () => {
    writeFileSync(join(dir, "dealer_vehicles.onnx"), "active");
    writeFileSync(join(dir, "dealer_vehicles.json"), "{}");
    serve({ "model.onnx": Buffer.from("tampered") });
    await expect(
      installAlternativeModel(fake, vi.fn(), new AbortController().signal, dir),
    ).rejects.toThrow(/pinned checksum/);
    expect(readdirSync(dir).sort()).toEqual([
      "dealer_vehicles.json",
      "dealer_vehicles.onnx",
    ]);
    expect(readFileSync(join(dir, "dealer_vehicles.onnx"), "utf8")).toBe(
      "active",
    );
    expect(resetDetectorMock).not.toHaveBeenCalled();
  });
});

describe("importCustomModel", () => {
  function source(manifest: string | null, name = "my_model"): string {
    const folder = join(dir, "source");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${name}.onnx`), onnxBytes);
    if (manifest !== null)
      writeFileSync(join(folder, `${name}.json`), manifest);
    return join(folder, `${name}.onnx`);
  }
  const target = (): string => join(dir, "user");

  it("installs an own model under the name the detector looks for", async () => {
    const manifest = manifestFor(sha(onnxBytes));

    await expect(
      importCustomModel(source(manifest), target()),
    ).resolves.toEqual({ ok: true, name: "dealer_vehicles", version: "test" });

    expect(readdirSync(target()).sort()).toEqual([
      "dealer_vehicles.json",
      "dealer_vehicles.onnx",
    ]);
    expect(readFileSync(join(target(), "dealer_vehicles.onnx"))).toEqual(
      onnxBytes,
    );
    expect(resetDetectorMock).toHaveBeenCalledOnce();
  });

  it.each([
    ["noManifest", null],
    ["invalidManifest", "not json"],
    ["invalidManifest", JSON.stringify({ name: "x" })],
    ["invalidManifest", manifestFor(sha(onnxBytes)) + " ".repeat(1024 ** 2)],
    [
      "noChecksum",
      manifestFor(sha(onnxBytes)).replace(/,"sha256":"[0-9a-f]+"/, ""),
    ],
    ["checksumMismatch", manifestFor(sha("another file"))],
  ])(
    "refuses a model with %s and keeps the installed one",
    async (reason, manifest) => {
      mkdirSync(target());
      writeFileSync(join(target(), "dealer_vehicles.onnx"), "installed");

      await expect(
        importCustomModel(source(manifest), target()),
      ).resolves.toEqual({ ok: false, reason });

      expect(readdirSync(target())).toEqual(["dealer_vehicles.onnx"]);
      expect(readFileSync(join(target(), "dealer_vehicles.onnx"), "utf8")).toBe(
        "installed",
      );
      expect(resetDetectorMock).not.toHaveBeenCalled();
    },
  );
});
