import { mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { restrictDataFiles } from "./file-mode";

const mode = (path: string): number => statSync(path).mode & 0o777;

describe.skipIf(process.platform === "win32")("restrictDataFiles", () => {
  it("makes databases, backups and logs owner-only and leaves the rest", () => {
    const dir = mkdtempSync(join(tmpdir(), "drm-mode-"));
    for (const name of [
      "dealership-risk.db",
      "dealership-risk.db-wal",
      "dealership-risk.db.backup-2026-11-14T11-36-34-603Z",
      "dealership-risk-cache.db",
      "Preferences",
    ]) {
      writeFileSync(join(dir, name), "x", { mode: 0o644 });
    }
    mkdirSync(join(dir, "logs"), { mode: 0o755 });
    mkdirSync(join(dir, "hail-model"), { mode: 0o755 });
    writeFileSync(join(dir, "logs", "main.log"), "x", { mode: 0o644 });

    restrictDataFiles(dir);

    expect(mode(join(dir, "dealership-risk.db"))).toBe(0o600);
    expect(mode(join(dir, "dealership-risk.db-wal"))).toBe(0o600);
    expect(
      mode(join(dir, "dealership-risk.db.backup-2026-11-14T11-36-34-603Z")),
    ).toBe(0o600);
    expect(mode(join(dir, "dealership-risk-cache.db"))).toBe(0o600);
    expect(mode(join(dir, "logs"))).toBe(0o700);
    expect(mode(join(dir, "hail-model"))).toBe(0o700);
    expect(mode(join(dir, "logs", "main.log"))).toBe(0o600);
    expect(mode(join(dir, "Preferences"))).toBe(0o644);
  });
});
