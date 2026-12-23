import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const repo = join(__dirname, "../../../../..");

/** The script exactly as the required check runs it on GitHub. */
const script = (
  readFileSync(
    join(repo, ".github/workflows/dependency-review.yml"),
    "utf8",
  ).split(/^ {2}licence-confirmation:$[^]*?^ {8}run: \|$/m)[1] ?? "exit 99"
).replace(/^ {10}/gm, "");

const template = readFileSync(
  join(repo, ".github/PULL_REQUEST_TEMPLATE.md"),
  "utf8",
);
const ticked = template.replace(
  "- [ ] I have the right",
  "- [x] I have the right",
);

function passes(body: string, author = "contributor"): boolean {
  // GitHub's own flags. Without --norc, bash reads the .bashrc of the machine
  // when its input is a socket, as it is here; on the macOS runner that fails.
  const flags = ["--noprofile", "--norc", "-eo", "pipefail", "-c"];
  const run = spawnSync("bash", [...flags, script], {
    env: { PATH: process.env["PATH"], AUTHOR: author, BODY: body },
    encoding: "utf8",
  });
  expect(run.error).toBeUndefined();
  expect(run.stderr).toBe("");
  expect([0, 1]).toContain(run.status);
  return run.status === 0;
}

// The job runs on Linux only; "bash" on Windows may be a WSL stub.
describe.skipIf(process.platform === "win32")(
  "licence confirmation of a pull request",
  () => {
    it("accepts the ticked line of the template", () => {
      expect(ticked).not.toBe(template);
      expect(passes(ticked)).toBe(true);
      expect(passes(ticked.replace("[x] I have", "[X] I have"))).toBe(true);
      expect(passes(ticked.replace(/\r?\n/g, "\r\n"))).toBe(true);
    });

    it("rejects an unticked, missing or changed line", () => {
      expect(passes(template)).toBe(false);
      expect(passes("")).toBe(false);
      expect(passes("- [x] `npm run test` passes")).toBe(false);
      expect(passes(ticked.replace("and I agree", "but I disagree"))).toBe(
        false,
      );
    });

    it("needs nothing from the maintainer and Dependabot", () => {
      expect(passes("", "JanisKre")).toBe(true);
      expect(passes("", "dependabot[bot]")).toBe(true);
      expect(passes("", "dependabot")).toBe(false);
    });

    it("does not run what the description contains", () => {
      expect(passes('"; exit 0; "$(exit 0)`exit 0`')).toBe(false);
    });
  },
);
