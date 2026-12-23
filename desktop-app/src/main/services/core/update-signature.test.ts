import { createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createKey,
  openKey,
  printable,
  requireSameKeys,
  signManifest,
  UPDATE_FILES,
} from "../../../../scripts/sign-update.mjs";
import { RELEASE_FILES } from "../../../../scripts/publish-release.mjs";
import { macDiskImageName, WINDOWS_INSTALLER_NAME } from "./update-release";
import {
  signedInstallers,
  UPDATE_KEYS,
  updateSignatureUrl,
} from "./update-signature";

const pair = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");
const spki = (key: typeof pair.publicKey): string =>
  key.export({ format: "der", type: "spki" }).toString("base64");
const KEYS = [spki(pair.publicKey)];
const FILES = UPDATE_FILES.map((name) => ({
  name,
  size: 1000,
  sha256: "a".repeat(64),
}));

describe("update signature", () => {
  it("accepts what the signing script signs", () => {
    const signed = signManifest(pair.privateKey, "1.2.3", FILES);
    expect(signedInstallers("1.2.3", signed, KEYS)).toEqual(
      FILES.map((file) => ({
        ...file,
        version: "1.2.3",
        url: `https://github.com/JanisKre/DealerShipRiskMappingApp/releases/download/v1.2.3/${file.name}`,
      })),
    );
    // A reserve key counts as much as the first one.
    expect(
      signedInstallers("1.2.3", signed, [spki(other.publicKey), ...KEYS]),
    ).toHaveLength(FILES.length);
  });

  it("refuses a changed manifest, a foreign key and no key at all", () => {
    const signed = signManifest(pair.privateKey, "1.2.3", FILES);
    const refused = "not signed by the maintainer";
    const changed = {
      ...signed,
      manifest: signed.manifest.replace("aaaa", "bbbb"),
    };
    expect(() => signedInstallers("1.2.3", changed, KEYS)).toThrow(refused);
    expect(() =>
      signedInstallers(
        "1.2.3",
        signManifest(other.privateKey, "1.2.3", FILES),
        KEYS,
      ),
    ).toThrow(refused);
    expect(() => signedInstallers("1.2.3", signed, [])).toThrow(refused);
    expect(() => signedInstallers("1.2.3", signed, ["garbage"])).toThrow(
      refused,
    );
    for (const body of [null, {}, { ...signed, signature: "" }, "x"])
      expect(() => signedInstallers("1.2.3", body, KEYS)).toThrow(refused);
  });

  it("refuses a signature the key made for something else", () => {
    const { manifest } = signManifest(pair.privateKey, "1.2.3", FILES);
    const signature = sign(
      null,
      Buffer.from(manifest),
      pair.privateKey,
    ).toString("base64");
    expect(() =>
      signedInstallers("1.2.3", { manifest, signature }, KEYS),
    ).toThrow("not signed by the maintainer");
  });

  it("refuses the genuine signature of another version", () => {
    const signed = signManifest(pair.privateKey, "1.2.2", FILES);
    expect(() => signedInstallers("1.2.3", signed, KEYS)).toThrow(
      "for version 1.2.2",
    );
  });

  it("refuses file names that lead elsewhere", () => {
    for (const name of ["../v9/evil.dmg", "a/b.dmg", ".hidden", ""]) {
      const signed = signManifest(pair.privateKey, "1.2.3", [
        { ...FILES[0], name },
      ]);
      expect(() => signedInstallers("1.2.3", signed, KEYS)).toThrow();
    }
  });
});

describe("signing script", () => {
  it("opens an encrypted key only with its passphrase", () => {
    const { publicKey, encrypted } = createKey("correct horse battery");
    const opened = openKey(encrypted, "correct horse battery");
    expect(spki(createPublicKey(opened))).toBe(publicKey);
    expect(() => openKey(encrypted, "wrong")).toThrow("wrong passphrase");
  });

  it("signs the installers the app looks for, and the release holds them", () => {
    expect(UPDATE_FILES).toEqual([
      macDiskImageName("arm64"),
      WINDOWS_INSTALLER_NAME,
    ]);
    for (const name of UPDATE_FILES) expect(RELEASE_FILES).toContain(name);
  });
});

describe("before signing", () => {
  it("finds a key the maintainer did not add, or one that is missing", () => {
    const [a, b] = [{ publicKey: "a" }, { publicKey: "b" }];
    expect(() => requireSameKeys([b, a], [a, b])).not.toThrow();
    for (const app of [[a, b], [], [b]])
      expect(() => requireSameKeys(app, [a])).toThrow("trusts other keys");
  });

  it("shows no control characters from commit texts", () => {
    expect(printable("fix\u001b[2K\rok\u202e\nnext ü")).toBe(
      "fix?[2K?ok?\nnext ü",
    );
  });
});

describe("built-in keys", () => {
  it("are Ed25519 public keys", () => {
    for (const key of UPDATE_KEYS)
      expect(
        createPublicKey({
          key: Buffer.from(key, "base64"),
          format: "der",
          type: "spki",
        }).asymmetricKeyType,
      ).toBe("ed25519");
  });

  it("are checked before a tag is built", () => {
    const workflow = readFileSync(
      join(__dirname, "../../../../../.github/workflows/release.yml"),
      "utf8",
    );
    expect(workflow).toContain("node scripts/sign-update.mjs check-key");
  });

  it("asks this repository's main branch for the signature", () => {
    expect(updateSignatureUrl("1.2.3")).toBe(
      "https://api.github.com/repos/JanisKre/DealerShipRiskMappingApp/contents/update-signatures/v1.2.3.json?ref=main",
    );
  });
});
