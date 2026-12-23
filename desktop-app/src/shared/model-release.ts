import { isAreaEstimatedDetection, isImageMissing } from "./risk-math";
import { z } from "zod";
import type { DetectionResult } from "./types";
import releaseJson from "./model-release.json";

/**
 * The vehicle-detection model the app recommends: the ONNX model and its
 * manifest, pinned by SHA-256. The same two files are published in a GitHub
 * release (pinned by tag) and in a Hugging Face model repo (pinned by
 * commit). The release build (`scripts/fetch-release-model.mjs`) bundles
 * them into the installer; the installation wizard downloads them when a
 * build has no model or the user switches back from another one. Pinning
 * the hashes here means no path trusts whatever a server currently serves.
 *
 * `previous` lists the ONNX hashes of earlier recommended models, so a copy
 * left in userData is named as an earlier version and not as someone's own
 * model.
 *
 * To publish a new model: release it as `training/README.md` describes
 * (GitHub release `model-dealer-vehicles-<version>`, not marked latest,
 * then the Hub upload), then update version, tag, Hub commit, test result
 * and both hashes in `model-release.json`, move the old ONNX hash to `previous`
 * and copy the release's NOTICE to `resources/model-notices/<version>.txt`
 * (the build puts it into the installer and fails without it).
 * See docs/detection-benchmark.md, "Shipped model".
 */

const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const ModelReleaseSchema = z.object({
  /** Name shown to the user. */
  label: z.string().min(1).max(60),
  version: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,40}$/),
  /** The Hugging Face copy, tried first: repo and the commit that holds the files. */
  huggingFace: z
    .object({
      repository: z.string().regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/),
      revision: z.string().regex(/^[0-9a-f]{40}$/),
    })
    .optional(),
  /** Mean absolute count error per site on the held-out test sites, for the wizard. */
  test: z
    .object({
      sites: z.number().int().positive(),
      countMae: z.number().nonnegative(),
    })
    .optional(),
  /** ONNX hashes of earlier recommended models. */
  previous: z
    .array(z.object({ version: z.string().min(1).max(60), sha256: Sha256 }))
    .default([]),
  repository: z.string().regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/),
  tag: z.string().regex(/^model-[a-z0-9._-]+$/),
  files: z
    .array(
      z.object({
        name: z.string().regex(/^[a-z0-9_]+\.(onnx|json)$/),
        sha256: Sha256,
      }),
    )
    .refine(
      (files) =>
        files.filter((f) => f.name.endsWith(".onnx")).length === 1 &&
        files.filter((f) => f.name.endsWith(".json")).length === 1,
      "a model release holds exactly one .onnx and one .json manifest",
    ),
});
export type ModelRelease = z.infer<typeof ModelReleaseSchema>;

export const MODEL_RELEASE: ModelRelease =
  ModelReleaseSchema.parse(releaseJson);

export function modelReleaseFile(
  release: ModelRelease,
  extension: "onnx" | "json",
): ModelRelease["files"][number] {
  const file = release.files.find((f) => f.name.endsWith(`.${extension}`));
  if (!file) throw new Error(`model release has no .${extension} file`);
  return file;
}

/** The file in the GitHub release. */
export function modelReleaseUrl(release: ModelRelease, name: string): string {
  return `https://github.com/${release.repository}/releases/download/${encodeURIComponent(release.tag)}/${encodeURIComponent(name)}`;
}

/**
 * Where to download a file from, in order: the Hugging Face commit, then
 * the GitHub release. Whatever a source serves is checked against the
 * pinned hash, so the second one only matters when the first is down.
 */
export function modelReleaseUrls(
  release: ModelRelease,
  name: string,
): string[] {
  const hub = release.huggingFace;
  return [
    ...(hub
      ? [
          `https://huggingface.co/${hub.repository}/resolve/${hub.revision}/${encodeURIComponent(name)}`,
        ]
      : []),
    modelReleaseUrl(release, name),
  ];
}

/** File name (without extension) of the app's own detection model. */
const OWN_MODEL_NAME = "dealer_vehicles";

/**
 * Name and version of the model that counted the vehicles of a site, for
 * the sources and the reports: a count can only be reproduced with it. Null
 * where none counted (no image, area estimate, no detection).
 */
export function countingModel(
  detection: DetectionResult | undefined,
): string | null {
  if (
    !detection ||
    isImageMissing(detection) ||
    isAreaEstimatedDetection(detection)
  )
    return null;
  const name =
    detection.model === OWN_MODEL_NAME ? MODEL_RELEASE.label : detection.model;
  return [name, detection.evidence?.dataVersion].filter(Boolean).join(" ");
}
