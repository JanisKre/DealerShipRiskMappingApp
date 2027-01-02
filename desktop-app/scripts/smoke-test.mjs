import { access, mkdtemp, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import electronPath from "electron";

await access("out/main/index.cjs");
await access("out/preload/index.cjs");
await access("out/renderer/index.html");

// The local Codex sandbox has no macOS display server. Linux CI runs the
// process under Xvfb, while macOS developers can run the app normally via
// `npm run dev`.
if (process.platform === "darwin" && !process.env.DISPLAY) {
  console.log(
    "Electron smoke test skipped: no macOS display server available.",
  );
  process.exit(0);
}

const electronArgs = ["out/main/index.cjs", "--disable-gpu"];
// GitHub-hosted Linux runners do not provide the root-owned 4755
// chrome-sandbox helper. Limit the workaround to this short-lived CI smoke
// process; packaged application runs keep Electron's normal sandbox.
if (process.platform === "linux" && process.env.CI) {
  electronArgs.push("--no-sandbox");
}

// Without a visible window, and on a throw-away profile: on the real one a
// running app would end this start at once, and the test would pass unseen.
const userData = await mkdtemp(join(tmpdir(), "drm-smoke-"));
const child = spawn(electronPath, electronArgs, {
  cwd: process.cwd(),
  env: {
    ...process.env,
    ELECTRON_ENABLE_SECURITY_WARNINGS: "1",
    DRM_E2E_USER_DATA: userData,
    DRM_E2E_HIDDEN: "1",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

let output = "";
child.stderr.on("data", (chunk) => {
  output += chunk.toString();
});

const exited = new Promise((resolve, reject) => {
  child.once("error", reject);
  child.once("exit", (code) => resolve(code ?? 1));
});
const running = Symbol("still running");
const exitCode = await Promise.race([
  exited,
  new Promise((resolve) => setTimeout(resolve, 2500, running)),
]);
if (exitCode === running) {
  child.kill("SIGTERM");
  const force = setTimeout(() => child.kill("SIGKILL"), 5000);
  await exited;
  clearTimeout(force);
}
await rm(userData, { recursive: true, force: true, maxRetries: 5 });

if (exitCode !== running) {
  throw new Error(`The app ended by itself (${exitCode}): ${output}`);
}

console.log("Electron smoke test passed: main, preload, and renderer started.");
