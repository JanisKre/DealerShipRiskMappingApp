import { createPublicKey, verify } from "crypto";
import { z } from "zod";
import keysJson from "./update-keys.json";
import {
  MAX_INSTALLER_BYTES,
  RELEASE_REPOSITORY,
  releaseDownloadBase,
  type ReleaseInstaller,
} from "./update-release";

/**
 * Who made an update: the maintainer signs the names, sizes and SHA-256 of a
 * release's installers with an Ed25519 key that is kept off GitHub
 * (scripts/sign-update.mjs). The app only offers a release whose signature
 * fits one of the public keys built into it (update-keys.json).
 *
 * A published release is locked, so the signature is a file on `main`
 * (`update-signatures/v1.2.3.json`). Where it comes from does not matter:
 * nobody can make one without the private key.
 *
 * Kept free of Electron so it can be unit-tested.
 */

/** Signed together with the manifest, so the key fits no other purpose. */
const SIGNATURE_CONTEXT = "dealership-risk-update-v1\n";

const KeysSchema = z.object({
  keys: z.array(z.object({ id: z.string(), publicKey: z.string() })),
});

/** The built-in public keys: base64 of the SPKI form. */
export const UPDATE_KEYS: readonly string[] = KeysSchema.parse(
  keysJson,
).keys.map((key) => key.publicKey);

const EnvelopeSchema = z.object({
  /** JSON text; the signature covers exactly these characters. */
  manifest: z.string().max(20_000),
  signature: z.string().max(200),
});

const ManifestSchema = z.object({
  version: z.string().max(100),
  files: z
    .array(
      z.object({
        name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/),
        size: z.number().int().positive().max(MAX_INSTALLER_BYTES),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .min(1)
    .max(50),
});

export function updateSignatureUrl(version: string): string {
  return `https://api.github.com/repos/${RELEASE_REPOSITORY}/contents/update-signatures/v${version}.json?ref=main`;
}

function signedBy(key: string, manifest: string, signature: string): boolean {
  try {
    const publicKey = createPublicKey({
      key: Buffer.from(key, "base64"),
      format: "der",
      type: "spki",
    });
    if (publicKey.asymmetricKeyType !== "ed25519") return false;
    return verify(
      null,
      Buffer.from(SIGNATURE_CONTEXT + manifest, "utf8"),
      publicKey,
      Buffer.from(signature, "base64"),
    );
  } catch {
    return false;
  }
}

/**
 * Checks the signature file of `version` and returns the signed installers.
 * Throws when it is malformed, not signed by a known key or made for
 * another version.
 */
export function signedInstallers(
  version: string,
  body: unknown,
  keys: readonly string[] = UPDATE_KEYS,
): ReleaseInstaller[] {
  const envelope = EnvelopeSchema.safeParse(body);
  if (
    !envelope.success ||
    !keys.some((key) =>
      signedBy(key, envelope.data.manifest, envelope.data.signature),
    )
  )
    throw new Error(`Version ${version} is not signed by the maintainer`);
  const manifest = ManifestSchema.parse(JSON.parse(envelope.data.manifest));
  // A genuine signature of an older release must not cover a new number.
  if (manifest.version !== version)
    throw new Error(
      `The signature is for version ${manifest.version}, not ${version}`,
    );
  return manifest.files.map((file) => ({
    version,
    ...file,
    url: `${releaseDownloadBase(version)}${file.name}`,
  }));
}
