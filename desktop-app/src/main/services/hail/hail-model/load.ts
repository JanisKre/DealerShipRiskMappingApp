import { createHash } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  HAIL_MODEL_FILES,
  HailModelManifestSchema,
  hailGridFromBuffers,
  hailModelFromBuffers,
  type HailGridModel,
  type HailModel,
  type HailModelFile,
  type HailModelManifest,
} from "@shared/hail-engine/model";

/**
 * Reads a hail model directory (format "hail-model", version 1). Every file
 * is checked against the SHA-256 in the manifest before it is used; the
 * templates are gzip-compressed on disk and decompressed to exactly the size
 * the manifest declares. No Electron imports: used by the main process, the
 * hail engine worker and the tests.
 */

export const HAIL_MODEL_MANIFEST = "manifest.json";
const MANIFEST_MAX_BYTES = 1_000_000;

/** Name on disk of each model file. */
export function hailModelDiskName(file: HailModelFile): string {
  return file === "templates.i8" ? "templates.i8.gz" : file;
}

/** Every file of a model directory, manifest included. */
export const HAIL_MODEL_DISK_FILES = [
  HAIL_MODEL_MANIFEST,
  ...HAIL_MODEL_FILES.map(hailModelDiskName),
];

/**
 * Text of the manifest. Size and content come from the same open file, so
 * the path cannot point to another file in between.
 */
async function readManifestText(path: string): Promise<string> {
  const file = await open(path, "r");
  try {
    if ((await file.stat()).size > MANIFEST_MAX_BYTES)
      throw new Error("hail model: manifest.json is too large");
    return await file.readFile("utf8");
  } finally {
    await file.close();
  }
}

export async function readHailManifest(
  dir: string,
): Promise<HailModelManifest> {
  return HailModelManifestSchema.parse(
    JSON.parse(await readManifestText(join(dir, HAIL_MODEL_MANIFEST))),
  );
}

async function readVerified(
  dir: string,
  manifest: HailModelManifest,
  diskName: string,
): Promise<Uint8Array> {
  const expected = manifest.files[diskName];
  if (!expected)
    throw new Error(
      `hail model: the manifest lists no checksum for ${diskName}`,
    );
  const bytes = await readFile(join(dir, diskName));
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== expected)
    throw new Error(`hail model: ${diskName} does not match its checksum`);
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** Manifest and cell table only: enough for the λ/p lookup. */
export async function loadHailGrid(dir: string): Promise<HailGridModel> {
  const manifest = await readHailManifest(dir);
  return hailGridFromBuffers(
    manifest,
    await readVerified(dir, manifest, "cells.f32"),
  );
}

/** The full model with the storm catalogue (for the simulation). */
export async function loadHailModel(dir: string): Promise<HailModel> {
  const manifest = await readHailManifest(dir);
  const { nx, ny } = manifest.grid;
  const templateBytes = manifest.counts.templates * nx * ny;
  const files = {} as Record<HailModelFile, Uint8Array>;
  for (const file of HAIL_MODEL_FILES) {
    const raw = await readVerified(dir, manifest, hailModelDiskName(file));
    // The declared size bounds the decompression (no unbounded inflate).
    files[file] =
      file === "templates.i8"
        ? new Uint8Array(gunzipSync(raw, { maxOutputLength: templateBytes }))
        : raw;
  }
  return hailModelFromBuffers(manifest, files);
}
