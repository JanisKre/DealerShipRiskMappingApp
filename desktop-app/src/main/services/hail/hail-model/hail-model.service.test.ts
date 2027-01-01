import { EventEmitter } from "node:events";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HAIL_MODEL_FILE_MAX_BYTES, loadHailModel } from "./load";

/**
 * The installed model's life cycle on the synthetic fixture model: install,
 * replace, remove, the results per site, and requests while the engine
 * process changes. The engine process is a stand-in that answers only when
 * the test says so; the real one runs in e2e/hail-engine.spec.ts.
 */

class FakeProcess extends EventEmitter {
  sent: { type: string; id?: string }[] = [];
  killed = false;
  constructor(private readonly exitsOnKill: boolean) {
    super();
  }
  postMessage(message: { type: string; id?: string }): void {
    this.sent.push(message);
  }
  kill(): boolean {
    this.killed = true;
    if (this.exitsOnKill) queueMicrotask(() => this.emit("exit", 0));
    return true;
  }
}

const electron = vi.hoisted(() => ({
  userData: "",
  folder: null as string | null,
  exitsOnKill: true,
  processes: [] as unknown[],
}));

vi.mock("electron", () => ({
  app: { getPath: () => electron.userData },
  dialog: {
    showOpenDialog: () =>
      Promise.resolve({
        canceled: electron.folder == null,
        filePaths: electron.folder == null ? [] : [electron.folder],
      }),
  },
  utilityProcess: {
    fork: () => {
      const proc = new FakeProcess(electron.exitsOnKill);
      electron.processes.push(proc);
      return proc;
    },
  },
}));

const FIXTURE = join(
  __dirname,
  "../../../../shared/hail-engine/__fixtures__/model",
);
const processes = (): FakeProcess[] => electron.processes as FakeProcess[];

let root = "";
let service: typeof import("./hail-model.service");

/** A copy of the fixture model under another version. */
function otherModel(version: string): string {
  const dir = join(root, version);
  cpSync(FIXTURE, dir, { recursive: true });
  const file = join(dir, "manifest.json");
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...manifest, modelVersion: version }));
  return dir;
}

function cachedResult(): string {
  const dir = join(electron.userData, "hail-model-cache", "model");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "site.bin"), "x");
  return join(dir, "site.bin");
}

/** The n-th engine process, once it was started. */
async function engineProcess(index: number): Promise<FakeProcess> {
  await vi.waitFor(() => expect(processes().length).toBeGreaterThan(index));
  return processes()[index];
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "drm-hail-model-"));
  electron.userData = join(root, "userData");
  mkdirSync(electron.userData);
  electron.folder = FIXTURE;
  electron.exitsOnKill = true;
  electron.processes = [];
  vi.resetModules();
  service = await import("./hail-model.service");
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

describe("installing, replacing and removing the hail model", () => {
  it("installs a model and replaces it with another one", async () => {
    expect((await service.hailModelStatus()).installed).toBe(false);
    expect(await service.installHailModel(null)).toMatchObject({
      installed: true,
      modelVersion: "synthetic-fixture-3",
    });
    electron.folder = otherModel("other-1");
    expect(await service.installHailModel(null)).toMatchObject({
      installed: true,
      modelVersion: "other-1",
    });
    for (const leftover of ["hail-model.staging", "hail-model.previous"])
      expect(existsSync(join(electron.userData, leftover))).toBe(false);
  });

  it("keeps the results per site for the same model only", async () => {
    await service.installHailModel(null);
    const cached = cachedResult();
    await service.installHailModel(null);
    expect(existsSync(cached)).toBe(true);
    electron.folder = otherModel("other-1");
    await service.installHailModel(null);
    expect(existsSync(cached)).toBe(false);
  });

  it("keeps the installed model when the new folder is not valid", async () => {
    await service.installHailModel(null);
    const cached = cachedResult();
    electron.folder = otherModel("damaged");
    writeFileSync(join(electron.folder, "storm_Z.f64"), "x");
    await expect(service.installHailModel(null)).rejects.toThrow(
      "HAIL_MODEL_INVALID",
    );
    expect((await service.hailModelStatus()).modelVersion).toBe(
      "synthetic-fixture-3",
    );
    expect(existsSync(cached)).toBe(true);
  });

  it("rejects an oversized manifest", async () => {
    electron.folder = otherModel("large");
    writeFileSync(
      join(electron.folder, "manifest.json"),
      " ".repeat(1_000_001),
    );
    await expect(service.installHailModel(null)).rejects.toThrow(
      "manifest.json is too large",
    );
  });

  it("rejects a model file beyond any real size before reading it", async () => {
    electron.folder = otherModel("large-file");
    // A sparse file: the size is there, the blocks are not.
    truncateSync(
      join(electron.folder, "cells.f32"),
      HAIL_MODEL_FILE_MAX_BYTES + 1,
    );
    await expect(service.installHailModel(null)).rejects.toThrow(
      "cells.f32 is too large",
    );
  });

  it("does not let the manifest set the limit for the templates", async () => {
    electron.folder = otherModel("many-templates");
    const file = join(electron.folder, "manifest.json");
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    manifest.counts.templates = 65_535;
    Object.assign(manifest.grid, { nx: 5_000, ny: 5_000 });
    writeFileSync(file, JSON.stringify(manifest));
    await expect(loadHailModel(electron.folder)).rejects.toThrow(
      "declares too many templates",
    );
  });

  it("removes the model with its results; lookups then find none", async () => {
    await service.installHailModel(null);
    const cached = cachedResult();
    expect(await service.hailModelLookup(50, 9, 20, true)).not.toBeNull();
    expect(await service.removeHailModel()).toMatchObject({
      installed: false,
      modelVersion: null,
      error: null,
    });
    expect(existsSync(join(electron.userData, "hail-model"))).toBe(false);
    expect(existsSync(cached)).toBe(false);
    expect(await service.hailModelLookup(50, 9, 20, true)).toBeNull();
    await expect(service.hailPortfolio([])).rejects.toThrow(
      "HAIL_MODEL_MISSING",
    );
  });
});

/** The fixture as a model of format 2: no scatter, no storm weights. */
function formatTwoModel(): string {
  const dir = otherModel("format-2");
  const file = join(dir, "manifest.json");
  const {
    loss_scatter: _scatter,
    outside_storms: _outside,
    ...rest
  } = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...rest, formatVersion: 2 }));
  rmSync(join(dir, "storm_weight.f32"));
  return dir;
}

describe("the files of a model", () => {
  const weights = (): string =>
    join(electron.userData, "hail-model", "storm_weight.f32");

  it("copies the storm weights only for a model that has them", async () => {
    await service.installHailModel(null);
    expect(existsSync(weights())).toBe(true);
    electron.folder = formatTwoModel();
    expect(await service.installHailModel(null)).toMatchObject({
      installed: true,
      modelVersion: "format-2",
    });
    expect(existsSync(weights())).toBe(false);
  });

  it("refuses a model whose storm weights are missing", async () => {
    electron.folder = otherModel("no-weights");
    rmSync(join(electron.folder, "storm_weight.f32"));
    await expect(service.installHailModel(null)).rejects.toThrow(
      "HAIL_MODEL_INVALID",
    );
  });
});

describe("the model's values for a location", () => {
  it("limit the loss to the contract in a model with loss scatter", async () => {
    await service.installHailModel(null);
    const [{ lat, lon }] = JSON.parse(
      readFileSync(join(FIXTURE, "../expected.json"), "utf8"),
    ).book;
    const usual = await service.hailModelLookup(lat, lon, 80, true);
    expect(usual?.site?.terms).toEqual({
      deductibleEur: 0,
      limitEur: 400_000,
      ownLimit: false,
    });
    expect(usual?.site?.severityNetEur).toEqual(usual?.site?.severityEur);
    const own = await service.hailModelLookup(lat, lon, 80, true, {
      deductibleEur: 1_000,
      maxPayoutEur: 100_000,
    });
    expect(own?.site?.terms).toEqual({
      deductibleEur: 1_000,
      limitEur: 100_000,
      ownLimit: true,
    });
    expect(own!.site!.lambda).toBe(usual!.site!.lambda);
    expect(own!.site!.severityEur.L).toBeLessThan(usual!.site!.severityEur.L);
    expect(own!.site!.severityNetEur!.L).toBeLessThan(own!.site!.severityEur.L);
    // Without scatter the severities need no limit and carry no terms.
    electron.folder = formatTwoModel();
    await service.installHailModel(null);
    const plain = await service.hailModelLookup(lat, lon, 80, true, {
      maxPayoutEur: 100_000,
    });
    expect(plain?.site?.terms).toBeUndefined();
    expect(plain?.site?.severityNetEur).toBeUndefined();
    expect(plain?.site?.severityEur).toEqual({ S: 300, M: 2_500, L: 6_000 });
  });

  it("are given in Germany only, also where the grid reaches further", async () => {
    await service.installHailModel(null);
    const [{ lat, lon }] = JSON.parse(
      readFileSync(join(FIXTURE, "../expected.json"), "utf8"),
    ).book;
    const modelVersion = "synthetic-fixture-3";
    const inside = await service.hailModelLookup(lat, lon, 20, true);
    expect(inside?.site?.lambda).toBeGreaterThan(0);
    // A larger lot is hit more often, but loses less per vehicle.
    const larger = inside?.forVehicles?.(200);
    expect(larger?.lambda).toBeGreaterThan(inside!.site!.lambda);
    expect(larger?.severityEur.L).toBeLessThan(inside!.site!.severityEur.L);
    // The version stays: the result was computed with this model installed.
    expect(await service.hailModelLookup(lat, lon, 20, false)).toEqual({
      modelVersion,
      site: null,
    });
  });
});

describe("requests while the engine process changes", () => {
  it("fails an open request at once when the model is removed", async () => {
    await service.installHailModel(null);
    const open = service.hailPortfolio([]);
    const outcome = expect(open).rejects.toThrow("HAIL_ENGINE_STOPPED");
    const engine = await engineProcess(0);
    engine.emit("message", { type: "ready" });
    await vi.waitFor(() =>
      expect(engine.sent.some((m) => m.type === "portfolio")).toBe(true),
    );
    await service.removeHailModel();
    await outcome;
    expect(engine.killed).toBe(true);
  });

  it.each([
    ["was running", true],
    ["was still starting", false],
  ])(
    "a process that %s and ends late does not touch the next one",
    async (_name, wasReady) => {
      await service.installHailModel(null);
      electron.exitsOnKill = false;
      const first = service.hailPortfolio([]);
      const firstOutcome = expect(first).rejects.toThrow("HAIL_ENGINE_STOPPED");
      const old = await engineProcess(0);
      if (wasReady) old.emit("message", { type: "ready" });

      // The old process does not end: the app goes on after the time limit.
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const replaced = service.installHailModel(null);
      while (!old.killed) await new Promise((r) => setImmediate(r));
      await vi.advanceTimersByTimeAsync(5_000);
      vi.useRealTimers();
      await replaced;
      await firstOutcome;

      let settled = false;
      const second = service.hailPortfolio([]);
      const secondOutcome = expect(second).rejects.toThrow("answered");
      void second.catch(() => (settled = true));
      const next = await engineProcess(1);
      next.emit("message", { type: "ready" });
      await vi.waitFor(() =>
        expect(next.sent.some((m) => m.type === "portfolio")).toBe(true),
      );
      old.emit("exit", 0);
      await new Promise((r) => setImmediate(r));
      expect(next.killed).toBe(false);
      expect(settled).toBe(false);

      // The next process still answers its own request.
      const id = next.sent.find((m) => m.type === "portfolio")!.id;
      next.emit("message", { type: "result", id, error: "answered" });
      await secondOutcome;
    },
  );

  it("starts a new process after a failed start", async () => {
    await service.installHailModel(null);
    const failed = expect(service.hailPortfolio([])).rejects.toThrow(
      "HAIL_MODEL_INVALID",
    );
    (await engineProcess(0)).emit("message", { type: "error", error: "bad" });
    await failed;
    void service.hailPortfolio([]).catch(() => undefined);
    await engineProcess(1);
  });
});
