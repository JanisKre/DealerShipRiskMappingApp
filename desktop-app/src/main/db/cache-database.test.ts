import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const dir = vi.hoisted(() => ({ userData: "" }));
vi.mock("electron", () => ({ app: { getPath: () => dir.userData } }));

import { closeCacheDb, getCacheDb } from "./cache-database";

describe.skipIf(process.platform === "win32")("the cache database", () => {
  afterEach(() => rmSync(dir.userData, { recursive: true, force: true }));

  it("is readable by its owner only from the first run on", () => {
    dir.userData = mkdtempSync(join(tmpdir(), "drm-cache-mode-"));
    getCacheDb();
    const files = readdirSync(dir.userData);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files)
      expect(statSync(join(dir.userData, file)).mode & 0o777, file).toBe(0o600);
    closeCacheDb();
  });
});
