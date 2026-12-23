#!/usr/bin/env node
/**
 * Publishes the installers a release run built. Runs in the approved
 * `publish-release` job of .github/workflows/release.yml:
 *
 *   node scripts/publish-release.mjs check <dir>     # file list and checksums
 *   node scripts/publish-release.mjs publish <dir>   # the same, then publish
 *
 * `publish` creates the release itself and never takes over an existing one.
 * It uploads into a draft, compares name, size and SHA-256 of every asset
 * GitHub lists with the local files, and only then publishes: a published
 * release is immutable. If a step fails before that, the draft is removed and
 * the job can simply be run again. Once publishing was requested, nothing is
 * deleted any more.
 *
 * No dependencies: the job that may write releases installs no packages.
 */
import { createHash } from "node:crypto";
import { createReadStream, openAsBlob, realpathSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

/** What `electron-builder.json` produces, per build runner. */
const BUILDS = {
  "macos-latest": [
    "dealership-risk-desktop-mac-arm64.dmg",
    "dealership-risk-desktop-mac-arm64.dmg.blockmap",
    "dealership-risk-desktop-mac-arm64.pkg",
    "dealership-risk-desktop-mac-x64.dmg",
    "dealership-risk-desktop-mac-x64.dmg.blockmap",
    "dealership-risk-desktop-mac-x64.pkg",
    "latest-mac.yml",
  ],
  "windows-2022": [
    "dealership-risk-desktop-win-x64.exe",
    "dealership-risk-desktop-win-x64.exe.blockmap",
    "dealership-risk-desktop-win-x64.msi",
    "latest.yml",
  ],
};

const sumsName = (platform) => `SHA256SUMS-${platform}.txt`;
const sbomName = (platform) => `SBOM-${platform}.cdx.json`;

/** Every file of a release. A new installer target has to be added above. */
export const RELEASE_FILES = Object.entries(BUILDS)
  .flatMap(([platform, files]) => [
    ...files,
    sumsName(platform),
    sbomName(platform),
  ])
  .sort();

async function sha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

/**
 * Checks that `dir` holds exactly the expected files and that each installer
 * matches the checksum file its build wrote. Returns name, size and digest.
 */
export async function checkReleaseFiles(dir) {
  const present = (await readdir(dir)).sort();
  const missing = RELEASE_FILES.filter((name) => !present.includes(name));
  const extra = present.filter((name) => !RELEASE_FILES.includes(name));
  if (missing.length || extra.length) {
    throw new Error(
      `unexpected release files (missing: ${missing.join(", ") || "none"}; extra: ${extra.join(", ") || "none"})`,
    );
  }
  const files = [];
  for (const name of RELEASE_FILES) {
    const path = join(dir, name);
    const info = await stat(path);
    if (!info.isFile() || info.size === 0) {
      throw new Error(`${name}: not a file or empty`);
    }
    files.push({ name, path, size: info.size, sha256: await sha256(path) });
  }
  for (const [platform, names] of Object.entries(BUILDS)) {
    const text = await readFile(join(dir, sumsName(platform)), "utf8");
    const listed = new Map(
      text
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => [line.slice(66), line.slice(0, 64)]),
    );
    for (const name of names) {
      const actual = files.find((file) => file.name === name).sha256;
      if (listed.get(name) !== actual) {
        throw new Error(`${name}: does not match ${sumsName(platform)}`);
      }
    }
  }
  return files;
}

/** Throws unless the release holds exactly `files`, complete and unchanged. */
export function compareAssets(assets, files) {
  const problems = [];
  for (const file of files) {
    const found = assets.filter((asset) => asset.name === file.name);
    if (found.length !== 1) problems.push(`${file.name}: missing`);
    else if (
      found[0].state !== "uploaded" ||
      found[0].size !== file.size ||
      found[0].digest !== `sha256:${file.sha256}`
    ) {
      problems.push(`${file.name}: differs from the built file`);
    }
  }
  for (const asset of assets) {
    if (!files.some((file) => file.name === asset.name)) {
      problems.push(`${asset.name}: not built by this run`);
    }
  }
  if (problems.length) {
    throw new Error(`release assets do not match: ${problems.join("; ")}`);
  }
}

function github({ apiUrl, token }) {
  return async (method, target, { json, body, type, download } = {}) => {
    const url =
      target.startsWith("https://") || target.startsWith("http://")
        ? target
        : `${apiUrl}${target}`;
    const res = await fetch(url, {
      method,
      // Only a download leads elsewhere; fetch drops the token on the way.
      redirect: download ? "follow" : "error",
      headers: {
        Accept: download
          ? "application/octet-stream"
          : "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(json ? { "Content-Type": "application/json" } : {}),
        ...(type ? { "Content-Type": type } : {}),
      },
      body: json ? JSON.stringify(json) : body,
    });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 500);
      throw Object.assign(
        new Error(
          `${method} ${new URL(url).pathname}: HTTP ${res.status} ${detail}`,
        ),
        { status: res.status },
      );
    }
    if (download) return res;
    return res.status === 204 ? null : res.json();
  };
}

/** All pages of a list endpoint. */
async function listAll(call, path) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const batch = await call("GET", `${path}?per_page=100&page=${page}`);
    items.push(...batch);
    if (batch.length < 100) return items;
  }
}

/** The commit a tag points to, also for an annotated tag. */
async function tagCommit(call, repo, tag) {
  let { object } = await call(
    "GET",
    `/repos/${repo}/git/ref/tags/${encodeURIComponent(tag)}`,
  );
  while (object.type === "tag") {
    ({ object } = await call("GET", `/repos/${repo}/git/tags/${object.sha}`));
  }
  return object.sha;
}

/**
 * Creates the release for `tag`, uploads the files, compares and publishes.
 * `commit` is what the installers were built from.
 */
export async function publishRelease({
  dir,
  repo,
  tag,
  commit,
  token,
  apiUrl = "https://api.github.com",
  retryMs = 5_000,
  log = console.log,
}) {
  // No pre-releases: the app's update check reads plain versions only.
  if (!/^v\d+\.\d+\.\d+$/.test(tag ?? "")) {
    throw new Error(`not a release tag: ${tag}`);
  }
  const files = await checkReleaseFiles(dir);
  const call = github({ apiUrl, token });

  const tagged = await tagCommit(call, repo, tag);
  if (tagged !== commit) {
    throw new Error(`${tag} is ${tagged}, but this run built ${commit}`);
  }
  // Includes drafts: the token may write releases.
  const existing = (await listAll(call, `/repos/${repo}/releases`)).filter(
    (release) => release.tag_name === tag,
  );
  if (existing.length) {
    throw new Error(
      `a release or draft for ${tag} exists already: ${existing.map((r) => r.html_url).join(", ")}. This job only publishes a release it created itself. Check where it comes from; delete a draft and run this job again.`,
    );
  }

  const release = await call("POST", `/repos/${repo}/releases`, {
    json: {
      tag_name: tag,
      name: `Dealership Risk Mapping ${tag}`,
      draft: true,
      generate_release_notes: true,
    },
  });
  const path = `/repos/${repo}/releases/${release.id}`;
  /** Compares until it fits: GitHub may list fresh uploads with a delay. */
  const compare = async () => {
    for (let attempt = 1; ; attempt += 1) {
      const last = attempt === 12;
      try {
        let assets = await listAll(call, `${path}/assets`);
        if (last) assets = await withDigests(call, repo, assets);
        compareAssets(assets, files);
        return;
      } catch (error) {
        if (last) throw error;
        await sleep(retryMs);
      }
    }
  };
  try {
    const uploadUrl = release.upload_url.replace(/\{.*$/, "");
    for (const file of files) {
      await upload(call, path, uploadUrl, file, retryMs);
      log(`${file.name}: uploaded, sha256 ${file.sha256}`);
    }
    await compare();
  } catch (error) {
    await removeDraft(call, path, log);
    throw error;
  }

  // From here on nothing is deleted any more. A request that seems to have
  // failed may still go through, and the tag name of a deleted immutable
  // release can never be used again.
  try {
    // Everything goes along again: a draft can be edited by others.
    await call("PATCH", path, {
      json: {
        tag_name: tag,
        name: release.name,
        body: release.body ?? "",
        prerelease: false,
        make_latest: "true",
        draft: false,
      },
    });
  } catch (error) {
    log(
      `Publishing reported an error. Look at ${release.html_url} before running this job again: if it is still a draft, delete it first.`,
    );
    throw error;
  }
  // Published and locked. A difference could not be undone, but it must not
  // go unnoticed.
  await compare();
  const published = await call("GET", path);
  if (published.draft || published.tag_name !== tag) {
    throw new Error(`${published.html_url} is not the published ${tag}`);
  }
  log(`published ${published.html_url}`);
  return published;
}

/** Uploads one file; a server or network error is tried again twice. */
async function upload(call, path, uploadUrl, file, retryMs) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await call("POST", `${uploadUrl}?name=${encodeURIComponent(file.name)}`, {
        body: await openAsBlob(file.path),
        type: "application/octet-stream",
      });
      return;
    } catch (error) {
      if (attempt === 3 || (error.status && error.status < 500)) throw error;
      await sleep(retryMs);
      // A broken upload leaves an entry that blocks the name.
      for (const asset of await listAll(call, `${path}/assets`)) {
        if (asset.name !== file.name) continue;
        await call(
          "DELETE",
          `${path.replace(/\/\d+$/, "")}/assets/${asset.id}`,
        );
      }
    }
  }
}

/** Fills in digests GitHub does not list by hashing the uploaded file. */
async function withDigests(call, repo, assets) {
  return Promise.all(
    assets.map(async (asset) => {
      if (asset.digest) return asset;
      const res = await call(
        "GET",
        `/repos/${repo}/releases/assets/${asset.id}`,
        {
          download: true,
        },
      );
      const hash = createHash("sha256");
      for await (const chunk of res.body) hash.update(chunk);
      return { ...asset, digest: `sha256:${hash.digest("hex")}` };
    }),
  );
}

/** Removes the draft of a failed run, and only while it is a draft. */
async function removeDraft(call, path, log) {
  try {
    const { draft, html_url: url } = await call("GET", path);
    if (draft !== true) {
      log(`${url} is not a draft any more and stays.`);
      return;
    }
    await call("DELETE", path);
    log("Removed the unfinished draft.");
  } catch (error) {
    log(`The unfinished draft could not be removed: ${error.message}`);
  }
}

async function main() {
  const [command, dirArg] = process.argv.slice(2);
  if (!dirArg || (command !== "check" && command !== "publish")) {
    throw new Error("usage: publish-release.mjs check|publish <dir>");
  }
  const dir = resolve(dirArg);
  if (command === "check") {
    for (const file of await checkReleaseFiles(dir)) {
      console.log(`${file.sha256}  ${file.name}`);
    }
    return;
  }
  const env = (name) => {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  await publishRelease({
    dir,
    repo: env("GITHUB_REPOSITORY"),
    tag: env("GITHUB_REF_NAME"),
    commit: env("RELEASE_COMMIT"),
    token: env("GH_TOKEN"),
    apiUrl: process.env.GITHUB_API_URL,
  });
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}
