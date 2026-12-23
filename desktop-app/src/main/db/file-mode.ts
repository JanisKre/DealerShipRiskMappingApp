import { chmodSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Owner-only permissions for the app's data files. The profile folder is
 * owner-only on macOS, but the databases themselves (portfolios, AI record
 * book, encrypted keys) and the logs were created readable for every local
 * user (0644 / 0755): one copy of the folder, a moved file or a looser
 * parent was enough to expose them. Windows uses ACLs; nothing to do there.
 */

const DATA_FILE =
  /^dealership-risk(?:-cache)?\.db(?:-wal|-shm|-journal|\.backup-.+)?$/;
const PRIVATE_DIRECTORIES = [
  "logs",
  "models",
  "hail-model",
  "hail-model-cache",
  "hail-zones",
];

export function restrictDataFiles(userDataDir: string): void {
  if (process.platform === "win32" || !existsSync(userDataDir)) return;
  const set = (path: string, mode: number): void => {
    try {
      if ((statSync(path).mode & 0o777) !== mode) chmodSync(path, mode);
    } catch {
      // A file that vanished or cannot be changed: nothing to protect.
    }
  };
  for (const name of readdirSync(userDataDir)) {
    if (DATA_FILE.test(name)) set(join(userDataDir, name), 0o600);
  }
  for (const name of PRIVATE_DIRECTORIES) {
    const dir = join(userDataDir, name);
    if (!existsSync(dir)) continue;
    set(dir, 0o700);
    if (name === "logs") {
      for (const file of readdirSync(dir)) set(join(dir, file), 0o600);
    }
  }
}
