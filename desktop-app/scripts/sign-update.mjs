#!/usr/bin/env node
/**
 * Signs a published release, so that installed apps offer it as an update.
 * Runs on the maintainer's computer, never in a workflow: the private key
 * must not be on GitHub. Call it inside the repository:
 *
 *   node desktop-app/scripts/sign-update.mjs create-key     # once
 *   node ~/.dealership-risk/sign-update.mjs sign v1.2.3     # after a release
 *   node ~/.dealership-risk/sign-update.mjs create-key FILE # a reserve key
 *   node desktop-app/scripts/sign-update.mjs check-key      # used by release.yml
 *
 * `create-key` leaves three files in ~/.dealership-risk, outside the
 * repository: the private key, encrypted with a passphrase that is stored
 * nowhere, the list of public keys, and a copy of this script. Signing uses
 * these copies, because whoever can write to the repository could otherwise
 * read the passphrase or slip in a key of their own.
 *
 * `sign` downloads the installers the app updates with, and signs them only
 * if GitHub's build provenance says that release.yml built them from this
 * tag, the tag is a commit of `main`, and the tagged app trusts exactly the
 * keys in that list. What the commits contain is for the maintainer to judge:
 * it shows what changed since the release before.
 */
import { execFileSync } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  scryptSync,
  sign,
} from "node:crypto";
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = "JanisKre/DealerShipRiskMappingApp";
const HOME = join(homedir(), ".dealership-risk");
const KEY_FILE = join(HOME, "update-key.json");
const TRUSTED_FILE = join(HOME, "update-keys.json");
const OWN_COPY = join(HOME, "sign-update.mjs");
/** The public keys built into the app, relative to the repository. */
const APP_KEYS = "desktop-app/src/main/services/core/update-keys.json";
/** Changes here decide what is built, trusted and signed. */
const SENSITIVE = [
  ".github",
  APP_KEYS,
  "desktop-app/scripts",
  "desktop-app/package.json",
  "desktop-app/package-lock.json",
  "desktop-app/electron-builder.json",
  "desktop-app/src/main/services/core/update*",
];
const MIN_PASSPHRASE = 12;

/** The files the app installs by itself; the others are not in the manifest. */
export const UPDATE_FILES = [
  "dealership-risk-desktop-mac-arm64.dmg",
  "dealership-risk-desktop-win-x64.exe",
];

/** See update-signature.ts, which checks the signature. */
const SIGNATURE_CONTEXT = "dealership-risk-update-v1\n";

const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 ** 2 };

/** A new key pair: the public key and the encrypted private key. */
export function createKey(passphrase) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    scryptSync(passphrase, salt, 32, SCRYPT),
    iv,
  );
  const data = Buffer.concat([
    cipher.update(privateKey.export({ format: "der", type: "pkcs8" })),
    cipher.final(),
  ]);
  return {
    publicKey: publicKey
      .export({ format: "der", type: "spki" })
      .toString("base64"),
    encrypted: {
      salt: salt.toString("base64"),
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      data: data.toString("base64"),
    },
  };
}

/** The private key of an encrypted key file. Throws on a wrong passphrase. */
export function openKey(encrypted, passphrase) {
  const bytes = (name) => Buffer.from(encrypted[name], "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    scryptSync(passphrase, bytes("salt"), 32, SCRYPT),
    bytes("iv"),
    { authTagLength: 16 },
  );
  decipher.setAuthTag(bytes("tag"));
  try {
    return createPrivateKey({
      key: Buffer.concat([decipher.update(bytes("data")), decipher.final()]),
      format: "der",
      type: "pkcs8",
    });
  } catch {
    throw new Error("wrong passphrase, or a damaged key file");
  }
}

/** The signature file for `files` (name, size, sha256) of `version`. */
export function signManifest(privateKey, version, files) {
  const manifest = JSON.stringify({ version, files });
  return {
    manifest,
    signature: sign(
      null,
      Buffer.from(SIGNATURE_CONTEXT + manifest, "utf8"),
      privateKey,
    ).toString("base64"),
  };
}

/** Text of committers may hold terminal control characters. */
export const printable = (text) =>
  // eslint-disable-next-line no-control-regex
  text.replace(
    /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    "?",
  );

/** Throws unless both lists hold the same keys. */
export function requireSameKeys(appKeys, trustedKeys) {
  const list = (keys) => keys.map((key) => key.publicKey).sort();
  if (JSON.stringify(list(appKeys)) !== JSON.stringify(list(trustedKeys))) {
    throw new Error(
      `the app trusts other keys than ${TRUSTED_FILE} lists. Do not sign this: find out which commit changed ${APP_KEYS}.`,
    );
  }
}

const readKeys = (file) =>
  existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).keys : [];
const writeKeys = (file, keys) =>
  writeFileSync(file, `${JSON.stringify({ keys }, null, 2)}\n`);

function run(command, args, cwd) {
  return execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}

const repositoryRoot = () =>
  realpathSync(run("git", ["rev-parse", "--show-toplevel"]));

/** Asks on the terminal without showing what is typed. */
async function askPassphrase(question) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Error("run this in a terminal");
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  let typed = "";
  try {
    for await (const chunk of stdin.iterator({ destroyOnReturn: false })) {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") return typed;
        if (char === "\u0003" || char === "\u0004")
          throw new Error("cancelled");
        if (char === "\u007f" || char === "\b") typed = typed.slice(0, -1);
        else typed += char;
      }
    }
    throw new Error("cancelled");
  } finally {
    stdin.setRawMode(false);
    stdin.pause();
    stdout.write("\n");
  }
}

async function createKeyCommand(file) {
  const root = repositoryRoot();
  if (`${file}${sep}`.startsWith(root + sep)) {
    throw new Error("the private key must not be inside the repository");
  }
  const appKeysFile = join(root, APP_KEYS);
  const trusted = readKeys(TRUSTED_FILE);
  requireSameKeys(readKeys(appKeysFile), trusted);
  const passphrase = await askPassphrase("New passphrase: ");
  if (passphrase.length < MIN_PASSPHRASE) {
    throw new Error(`use at least ${MIN_PASSPHRASE} characters`);
  }
  if ((await askPassphrase("Again: ")) !== passphrase) {
    throw new Error("the two entries differ");
  }
  const { publicKey, encrypted } = createKey(passphrase);
  const id = createHash("sha256").update(publicKey).digest("hex").slice(0, 12);
  for (const dir of [HOME, dirname(file)]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  // "wx": never overwrite a key, the installed apps trust it.
  writeFileSync(
    file,
    `${JSON.stringify({ id, publicKey, ...encrypted }, null, 2)}\n`,
    { flag: "wx", mode: 0o600 },
  );
  writeKeys(TRUSTED_FILE, [...trusted, { id, publicKey }]);
  writeKeys(appKeysFile, [...trusted, { id, publicKey }]);
  if (!existsSync(OWN_COPY)) {
    copyFileSync(fileURLToPath(import.meta.url), OWN_COPY);
  }
  console.log(`Private key ${id}: ${file}
Keep a copy of this file off this computer. Without it and the passphrase no
installed app accepts another update.
Public key added to ${appKeysFile}: commit that file.
Sign releases with the copy outside the repository:
  node ${OWN_COPY} sign v1.2.3`);
}

async function sha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

/** What changed since the release before, for the maintainer to look at. */
function showChanges(root, tag, commit) {
  const git = (...args) => printable(run("git", args, root));
  let previous = "";
  try {
    previous = git(
      "describe",
      "--tags",
      "--abbrev=0",
      "--match=v*",
      `${commit}^`,
    );
  } catch {
    // The first release.
  }
  const range = previous ? `${previous}..${commit}` : commit;
  console.log(`\n${tag} was built by release.yml from ${commit} on main.`);
  console.log(`\nCommits since ${previous || "the beginning"}:`);
  console.log(git("log", "--format=%h %an: %s", range) || "none");
  if (!previous) return;
  console.log("\nChanged files that decide what is built, trusted and signed:");
  console.log(git("diff", "--stat", range, "--", ...SENSITIVE) || "none");
  console.log(`\nLook at anything you do not expect: git diff ${range}\n`);
}

/** The private key, after up to three tries: the downloads took a while. */
async function unlock(key) {
  for (let attempt = 1; ; attempt += 1) {
    const passphrase = await askPassphrase(
      "Passphrase to sign it (Ctrl+C to stop): ",
    );
    try {
      return openKey(key, passphrase);
    } catch (error) {
      if (attempt === 3) throw error;
      console.log(error.message);
    }
  }
}

async function signCommand(tag, keyFile) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag ?? "")) {
    throw new Error("usage: sign-update.mjs sign v1.2.3 [key file]");
  }
  const root = repositoryRoot();
  if (realpathSync(fileURLToPath(import.meta.url)).startsWith(root + sep)) {
    throw new Error(
      `use the copy outside the repository: node ${OWN_COPY} sign ${tag}`,
    );
  }
  const version = tag.slice(1);
  const key = JSON.parse(readFileSync(keyFile, "utf8"));
  const trusted = readKeys(TRUSTED_FILE);
  const known = trusted.find((entry) => entry.id === key.id);
  if (!known) throw new Error(`key ${key.id} is not in ${TRUSTED_FILE}`);

  // Fails when the tag here and the one on GitHub differ.
  const git = (...args) => run("git", args, root);
  git("fetch", "--quiet", "origin", `refs/tags/${tag}:refs/tags/${tag}`);
  git("fetch", "--quiet", "origin", "main");
  const commit = git("rev-parse", `refs/tags/${tag}^{commit}`);
  try {
    git("merge-base", "--is-ancestor", commit, "FETCH_HEAD");
  } catch {
    throw new Error(`${tag} is not a commit of main`);
  }
  requireSameKeys(
    JSON.parse(git("show", `${commit}:${APP_KEYS}`)).keys,
    trusted,
  );

  // Ctrl+C stops the running download; the folder is still removed below.
  process.on("SIGINT", () => {});
  const dir = mkdtempSync(join(tmpdir(), "sign-update-"));
  try {
    const files = [];
    for (const name of UPDATE_FILES) {
      console.log(`Checking ${name} ...`);
      run("gh", [
        "release",
        "download",
        tag,
        "--repo",
        REPO,
        "--pattern",
        name,
        "--dir",
        dir,
      ]);
      const path = join(dir, name);
      run("gh", [
        "attestation",
        "verify",
        path,
        "--repo",
        REPO,
        "--signer-workflow",
        `${REPO}/.github/workflows/release.yml`,
        "--source-ref",
        `refs/tags/${tag}`,
        "--source-digest",
        commit,
        "--deny-self-hosted-runners",
      ]);
      files.push({
        name,
        size: statSync(path).size,
        sha256: await sha256(path),
      });
    }
    showChanges(root, tag, commit);
    const privateKey = await unlock(key);
    const publicKey = createPublicKey(privateKey)
      .export({ format: "der", type: "spki" })
      .toString("base64");
    if (publicKey !== known.publicKey) {
      throw new Error(`the key file does not fit the public key ${key.id}`);
    }
    const target = join(root, "update-signatures", `${tag}.json`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(
      target,
      `${JSON.stringify(signManifest(privateKey, version, files), null, 2)}\n`,
    );
    console.log(`Wrote ${target}. Commit it and push it to main: from then on
installed apps that check signatures offer ${tag}.`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "create-key") {
    await createKeyCommand(resolve(args[0] ?? KEY_FILE));
  } else if (command === "sign") {
    await signCommand(args[0], resolve(args[1] ?? KEY_FILE));
  } else if (command === "check-key") {
    // An app without a key never offers an update again.
    if (!readKeys(join(repositoryRoot(), APP_KEYS)).length) {
      throw new Error("update-keys.json holds no key: run create-key first");
    }
  } else {
    throw new Error("usage: sign-update.mjs create-key|sign|check-key");
  }
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
