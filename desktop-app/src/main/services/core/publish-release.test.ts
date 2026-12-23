import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  RELEASE_FILES,
  checkReleaseFiles,
  publishRelease,
  type ReleaseAsset,
} from "../../../../scripts/publish-release.mjs";

const root = join(__dirname, "../../../..");
const COMMIT = "a".repeat(40);
const sha256 = (data: Buffer | string): string =>
  createHash("sha256").update(data).digest("hex");

interface FakeRelease {
  id: number;
  tag_name: string;
  name: string;
  body: string;
  draft: boolean;
  html_url: string;
  assets: Array<ReleaseAsset & { id: number }>;
}

/** The part of GitHub's API the script uses, with one hook to interfere. */
class FakeGitHub {
  releases: FakeRelease[] = [];
  requests: string[] = [];
  tagObject = { type: "commit", sha: COMMIT };
  listDigests = true;
  private files = new Map<number, Buffer>();
  /** Runs before a request is answered; may change state or force a status. */
  before: (key: string) => number | void = () => {};
  url = "";
  private server: Server | null = null;

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const url = new URL(req.url ?? "/", this.url);
        const key = `${req.method} ${url.pathname}`;
        this.requests.push(key);
        const forced = this.before(key);
        const [status, body] = forced
          ? [forced, { message: "forced" }]
          : this.answer(req.method ?? "", url, Buffer.concat(chunks));
        res.writeHead(status);
        if (Buffer.isBuffer(body)) res.end(body);
        else res.end(status === 204 ? undefined : JSON.stringify(body));
      });
    });
    await new Promise<void>((done) =>
      this.server?.listen(0, "127.0.0.1", done),
    );
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop(): void {
    this.server?.closeAllConnections();
    this.server?.close();
  }

  private answer(method: string, url: URL, body: Buffer): [number, unknown] {
    const path = url.pathname.replace("/repos/o/r", "");
    if (path.startsWith("/git/ref/tags/"))
      return [200, { object: this.tagObject }];
    if (path.startsWith("/git/tags/")) {
      return [200, { object: { type: "commit", sha: COMMIT } }];
    }
    if (path === "/releases" && method === "GET") return [200, this.releases];
    if (path === "/releases") {
      const release = {
        ...(JSON.parse(body.toString()) as FakeRelease),
        id: 7,
        body: "generated notes",
        html_url: "https://github.com/o/r/releases/tag/x",
        assets: [],
      };
      this.releases.push(release);
      return [
        201,
        { ...release, upload_url: `${this.url}/upload/7{?name,label}` },
      ];
    }
    const release = this.releases.find((r) => r.id === 7);
    if (!release) return [404, {}];
    if (path === "/upload/7") {
      const id = this.files.size + 1;
      this.files.set(id, body);
      release.assets.push({
        id,
        name: url.searchParams.get("name") ?? "",
        state: "uploaded",
        size: body.length,
        digest: this.listDigests ? `sha256:${sha256(body)}` : null,
      });
      return [201, {}];
    }
    const assetId = Number(/^\/releases\/assets\/(\d+)$/.exec(path)?.[1]);
    if (assetId && method === "GET") return [200, this.files.get(assetId)];
    if (path === "/releases/7/assets") return [200, release.assets];
    if (method === "PATCH") Object.assign(release, JSON.parse(body.toString()));
    if (method === "DELETE") {
      this.releases = this.releases.filter((r) => r !== release);
      return [204, null];
    }
    return [200, release];
  }
}

let dir: string;
let github: FakeGitHub;

function writeSums(): void {
  for (const platform of ["macos-latest", "windows-2022"]) {
    const lines = RELEASE_FILES.filter((name) => !/^(SHA|SBOM)/.test(name)).map(
      (name) => `${sha256(readFileSync(join(dir, name)))}  ${name}`,
    );
    writeFileSync(
      join(dir, `SHA256SUMS-${platform}.txt`),
      `${lines.join("\n")}\n`,
    );
  }
}

const publish = (
  options: { tag?: string; commit?: string } = {},
): Promise<{ html_url: string }> =>
  publishRelease({
    dir,
    repo: "o/r",
    tag: "v1.2.3",
    commit: COMMIT,
    token: "t",
    apiUrl: github.url,
    retryMs: 1,
    log: () => {},
    ...options,
  });

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "publish-release-"));
  for (const name of RELEASE_FILES) writeFileSync(join(dir, name), name);
  writeSums();
  github = new FakeGitHub();
  await github.start();
});

afterEach(() => {
  github.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("file list and checksums", () => {
  it("accepts exactly the built files", async () => {
    const files = await checkReleaseFiles(dir);
    expect(files.map((file) => file.name)).toEqual(RELEASE_FILES);
  });

  it("refuses a missing, an extra and a changed file", async () => {
    writeFileSync(join(dir, "extra.exe"), "x");
    await expect(checkReleaseFiles(dir)).rejects.toThrow("extra: extra.exe");
    unlinkSync(join(dir, "extra.exe"));
    writeFileSync(join(dir, "latest.yml"), "changed");
    await expect(checkReleaseFiles(dir)).rejects.toThrow(
      "latest.yml: does not match",
    );
    unlinkSync(join(dir, "latest.yml"));
    await expect(checkReleaseFiles(dir)).rejects.toThrow("missing: latest.yml");
  });

  // A target added or removed there would otherwise only fail on release
  // day, when the tag is pushed and can no longer be moved.
  it("lists every installer electron-builder.json produces", () => {
    type Target = string | { target: string; arch?: string[] };
    const config = JSON.parse(
      readFileSync(join(root, "electron-builder.json"), "utf8"),
    ) as Record<"mac" | "win", { target: Target[] }>;
    const extension: Record<string, string> = { nsis: "exe" };
    const expected = (["mac", "win"] as const).flatMap((os) =>
      config[os].target.flatMap((entry) => {
        const { target, arch = ["x64"] } =
          typeof entry === "string" ? { target: entry } : entry;
        return arch.map(
          (a) =>
            `dealership-risk-desktop-${os}-${a}.${extension[target] ?? target}`,
        );
      }),
    );
    expect(
      RELEASE_FILES.filter((name) => /\.(dmg|pkg|exe|msi)$/.test(name)),
    ).toEqual(expected.sort());
  });
});

describe("publishing", () => {
  it("uploads into its own draft and publishes it", async () => {
    await publish();
    expect(github.releases).toHaveLength(1);
    const [release] = github.releases;
    expect(release).toMatchObject({
      tag_name: "v1.2.3",
      draft: false,
      body: "generated notes",
    });
    expect(release.assets.map((asset) => asset.name).sort()).toEqual(
      RELEASE_FILES,
    );
  });

  it("follows an annotated tag to its commit", async () => {
    github.tagObject = { type: "tag", sha: "b".repeat(40) };
    await publish();
    expect(github.releases[0].draft).toBe(false);
  });

  it("refuses another commit, another tag format and an existing release", async () => {
    await expect(publish({ commit: "c".repeat(40) })).rejects.toThrow(
      "but this run built",
    );
    await expect(publish({ tag: "1.2.3" })).rejects.toThrow(
      "not a release tag",
    );
    await expect(publish({ tag: "v1.2.3-rc.1" })).rejects.toThrow(
      "not a release tag",
    );
    const foreign: FakeRelease = {
      id: 3,
      tag_name: "v1.2.3",
      name: "",
      body: "",
      draft: true,
      html_url: "https://github.com/o/r/releases/3",
      assets: [],
    };
    github.releases = [foreign];
    await expect(publish()).rejects.toThrow("exists already");
    expect(github.releases).toEqual([foreign]);
    expect(github.requests.every((key) => key.startsWith("GET "))).toBe(true);
  });

  it.each([
    [
      "a replaced file",
      (r: FakeRelease) => void (r.assets[0].digest = `sha256:${sha256("x")}`),
    ],
    [
      "an added file",
      (r: FakeRelease) =>
        void r.assets.push({ ...r.assets[0], name: "setup.exe" }),
    ],
    ["a removed file", (r: FakeRelease) => void r.assets.pop()],
  ])("does not publish a draft with %s", async (_, change) => {
    let changed = false;
    github.before = (key) => {
      if (!changed && key === "GET /repos/o/r/releases/7/assets") {
        changed = true;
        change(github.releases[0]);
      }
    };
    await expect(publish()).rejects.toThrow("release assets do not match");
    expect(github.requests.some((key) => key.startsWith("PATCH"))).toBe(false);
    expect(github.releases).toEqual([]);
  });

  it("tries a failed upload again and removes the draft in the end", async () => {
    let failures = 1;
    github.before = (key) =>
      key === "POST /upload/7" && failures-- > 0 ? 502 : undefined;
    await publish();
    expect(github.releases[0].assets).toHaveLength(RELEASE_FILES.length);

    github.releases = [];
    failures = Infinity;
    await expect(publish()).rejects.toThrow("HTTP 502");
    expect(github.releases).toEqual([]);
  });

  it("hashes the uploaded file when GitHub lists no digest", async () => {
    github.listDigests = false;
    await publish();
    expect(github.releases[0].draft).toBe(false);
  });

  it.each(["still a draft", "published already"])(
    "deletes nothing once publishing was requested (%s)",
    async (state) => {
      github.before = (key) => {
        if (!key.startsWith("PATCH")) return undefined;
        github.releases[0].draft = state === "still a draft";
        return 500;
      };
      await expect(publish()).rejects.toThrow("HTTP 500");
      expect(github.releases).toHaveLength(1);
      expect(github.requests.some((key) => key.startsWith("DELETE"))).toBe(
        false,
      );
    },
  );

  it("keeps a release someone else published before it was complete", async () => {
    github.before = (key) => {
      if (key !== "POST /upload/7") return undefined;
      github.releases[0].draft = false;
      return 422;
    };
    await expect(publish()).rejects.toThrow("HTTP 422");
    expect(github.releases).toHaveLength(1);
  });
});

describe("release workflow", () => {
  const workflow = readFileSync(
    join(root, "../.github/workflows/release.yml"),
    "utf8",
  ).replace(/\r\n/g, "\n");

  it("builds the commit that started the run, in every job", () => {
    expect(workflow).not.toMatch(/^\s+ref:/m);
    const checkouts = workflow.match(/uses: actions\/checkout@/g) ?? [];
    const checks = workflow.match(/git rev-parse "\$GITHUB_SHA/g) ?? [];
    expect(checkouts.length).toBeGreaterThan(0);
    expect(checks).toHaveLength(checkouts.length);
  });

  it("gives write access to the approved job only", () => {
    const [before, publishJob] = workflow.split("\n  publish-release:\n");
    expect(before).toContain("\n  check-files:\n");
    expect(before).not.toContain(": write");
    expect(publishJob).toContain("environment: release");
    expect(publishJob).not.toMatch(/npm (ci|install)|npx /);
  });
});
