import { createHash } from "crypto";
import { createReadStream, createWriteStream } from "fs";
import { mkdir, readdir, rename, rm, stat } from "fs/promises";
import { join } from "path";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";
import { fetchWithResilience } from "./http.service";
import type { ReleaseInstaller } from "./update-release";

/**
 * Downloads a release installer and checks it, for builds that cannot
 * update themselves (unsigned macOS). Kept free of Electron so it can be
 * unit-tested.
 *
 * The file only gets its final name once its size and SHA-256 match what
 * GitHub's release API listed; until then it is `<name>.download`. Whoever
 * opens the returned path therefore opens a checked file. The check proves
 * that the file is the one in the release, not who built it: the builds are
 * not code-signed (SECURITY.md).
 */

const HEADER_TIMEOUT_MS = 30_000;

async function sha256Of(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

async function isVerifiedCopy(
  path: string,
  installer: ReleaseInstaller,
): Promise<boolean> {
  try {
    if ((await stat(path)).size !== installer.size) return false;
    return (await sha256Of(path)) === installer.sha256;
  } catch {
    return false;
  }
}

/** The local file name: one per version, so an old download is never reused. */
export function installerFileName(installer: ReleaseInstaller): string {
  const dot = installer.name.lastIndexOf(".");
  const stem = dot > 0 ? installer.name.slice(0, dot) : installer.name;
  const extension = dot > 0 ? installer.name.slice(dot) : "";
  return `${stem}-${installer.version}${extension}`;
}

/**
 * Downloads `installer` into `directory` and returns the path of the
 * checked file. `directory` belongs to this function alone: everything else
 * in it (older versions, interrupted downloads) is removed first.
 * `onProgress` gets the received share, 0..1.
 */
export async function downloadInstaller(
  installer: ReleaseInstaller,
  directory: string,
  onProgress: (share: number) => void = () => {},
  signal?: AbortSignal,
): Promise<string> {
  const fileName = installerFileName(installer);
  const target = join(directory, fileName);
  const partial = `${target}.download`;

  await mkdir(directory, { recursive: true, mode: 0o700 });
  for (const entry of await readdir(directory)) {
    if (entry !== fileName)
      await rm(join(directory, entry), { recursive: true, force: true });
  }
  // Downloaded before (the user closed the disk image and asks again).
  if (await isVerifiedCopy(target, installer)) {
    onProgress(1);
    return target;
  }

  const response = await fetchWithResilience(
    installer.url,
    { signal },
    { timeoutMs: HEADER_TIMEOUT_MS },
  );
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Download failed: HTTP ${response.status}`);
  }

  const hash = createHash("sha256");
  let received = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length;
      // More than the release lists: stop instead of filling the disk.
      if (received > installer.size) {
        done(new Error("The download is larger than the release lists"));
        return;
      }
      hash.update(chunk);
      onProgress(received / installer.size);
      done(null, chunk);
    },
  });
  try {
    await pipeline(
      Readable.fromWeb(
        response.body as unknown as import("stream/web").ReadableStream,
      ),
      meter,
      createWriteStream(partial, { mode: 0o600 }),
      { signal },
    );
    if (received !== installer.size)
      throw new Error("The download is incomplete");
    if (hash.digest("hex") !== installer.sha256)
      throw new Error("The download does not match the release's checksum");
    await rename(partial, target);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
  return target;
}
