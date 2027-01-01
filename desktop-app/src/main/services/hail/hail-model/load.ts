import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  hailModelFiles,
  HailModelManifestSchema,
  hailGridFromBuffers,
  hailModelFromBuffers,
  type HailGridModel,
  type HailModel,
  type HailModelFile,
  type HailModelManifest,
} from "@shared/hail-engine/model";

/**
 * Reads a hail model directory (format "hail-model"). Every file
 * is checked against the SHA-256 in the manifest before it is used; the
 * templates are gzip-compressed on disk and decompressed to exactly the size
 * the manifest declares, which has a fixed upper limit of its own. No Electron imports: used by the main process, the
 * hail engine worker and the tests.
 */

export const HAIL_MODEL_MANIFEST = "manifest.json";
const MANIFEST_MAX_BYTES = 1_000_000;
/**
 * Largest file of a model, as stored and unpacked. The biggest one, the
 * templates, holds one byte per storm footprint and cell: Germany on the
 * 2 km grid has under 200 000 cells, so this leaves room for more than
 * 5 000 footprints (the seven seasons of 2018–24 have 1 500 days). The
 * manifest comes from the same folder and cannot set its own limit.
 */
export const HAIL_MODEL_FILE_MAX_BYTES = 1024 * 1024 * 1024;

/** Name on disk of each model file. */
export function hailModelDiskName(file: HailModelFile): string {
  return file === "templates.i8" ? "templates.i8.gz" : file;
}

/** Every file of this model's directory, manifest included. */
export function hailModelDiskFiles(manifest: HailModelManifest): string[] {
  return [
    HAIL_MODEL_MANIFEST,
    ...hailModelFiles(manifest).map(hailModelDiskName),
  ];
}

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

/** A model file, its size checked on the open file like the manifest's. */
async function readModelFile(path: string, diskName: string): Promise<Buffer> {
  const file = await open(path, "r");
  try {
    if ((await file.stat()).size > HAIL_MODEL_FILE_MAX_BYTES)
      throw new Error(`hail model: ${diskName} is too large`);
    return await file.readFile();
  } finally {
    await file.close();
  }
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
  const bytes = await readModelFile(join(dir, diskName), diskName);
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
  if (templateBytes > HAIL_MODEL_FILE_MAX_BYTES)
    throw new Error("hail model: the manifest declares too many templates");
  const files = {} as Record<HailModelFile, Uint8Array>;
  for (const file of hailModelFiles(manifest))
    files[file] = await readVerified(dir, manifest, hailModelDiskName(file));
  // Unpacked last, once every file matched its checksum; the declared size
  // bounds the decompression (no unbounded inflate).
  files["templates.i8"] = new Uint8Array(
    gunzipSync(files["templates.i8"], { maxOutputLength: templateBytes }),
  );
  return hailModelFromBuffers(manifest, files);
}
