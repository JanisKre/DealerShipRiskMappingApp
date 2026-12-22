import type { VehicleModelManifest } from "./model-manifest";
import {
  MODEL_RELEASE,
  modelReleaseFile,
  type ModelRelease,
} from "./model-release";

/**
 * The models the installation wizard offers: the recommended one
 * (@shared/model-release) first, then public models as alternatives.
 *
 * An alternative is a third party's file. It is pinned by commit and
 * SHA-256 like the recommended model, and its manifest is part of the app,
 * because public repos do not carry one. To add one, measure it with
 * `npm run benchmark:detection` first (docs/detection-benchmark.md,
 * "Models to choose from").
 */

export const ALTERNATIVE_MODEL_IDS = ["yolo26s-obb"] as const;
export type AlternativeModelId = (typeof ALTERNATIVE_MODEL_IDS)[number];

export const INSTALLABLE_MODEL_IDS = [
  "recommended",
  ...ALTERNATIVE_MODEL_IDS,
] as const;
export type InstallableModelId = (typeof INSTALLABLE_MODEL_IDS)[number];

export interface AlternativeModel {
  id: AlternativeModelId;
  /** Name shown to the user. */
  label: string;
  /** The ONNX file at a fixed commit. */
  url: string;
  sha256: string;
  /** Mean absolute count error per site on the held-out test sites. */
  test: { sites: number; countMae: number };
  manifest: VehicleModelManifest & { sha256: string };
}

/**
 * Evidence limitation on every count made with an alternative model. The
 * numbers are the app-pipeline result on the 60 test sites.
 */
export const ALTERNATIVE_MODEL_LIMITATION =
  "General aerial vehicle model, not trained on dealerships; it counted 12 % too few vehicles on 60 German test sites";

const YOLO26S_SHA256 =
  "cfaa8bde07b64b69da3ffe4cb1f45e6d438f13e8fafa40f64e71666ce5f0b878";

export const ALTERNATIVE_MODELS: readonly AlternativeModel[] = [
  {
    id: "yolo26s-obb",
    label: "YOLO26s OBB",
    url: "https://huggingface.co/Younicorn/yolo26s-obb-ONNX/resolve/d9c00fddbeef4185ff2b08b0265d5c4d5d4691eb/onnx/model.onnx",
    sha256: YOLO26S_SHA256,
    test: { sites: 60, countMae: 21 },
    manifest: {
      schemaVersion: 1,
      name: "yolo26s-obb",
      version: "DOTA v1",
      task: "obb",
      outputFormat: "raw",
      // The graph takes any size; at 0.143 m/px a vehicle has the pixel size
      // at which the model counted best (448 px for a 64 m tile).
      imgsz: 640,
      gsdM: 0.143,
      classes: {
        "0": "plane",
        "1": "ship",
        "2": "storage tank",
        "3": "baseball diamond",
        "4": "tennis court",
        "5": "basketball court",
        "6": "ground track field",
        "7": "harbor",
        "8": "bridge",
        "9": "large vehicle",
        "10": "small vehicle",
        "11": "helicopter",
        "12": "roundabout",
        "13": "soccer ball field",
        "14": "swimming pool",
      },
      vehicleClasses: { "9": "truck", "10": "car" },
      classOffsets: {},
      // Chosen on the 28 validation sites, not on the test sites.
      defaultConfidence: 0.05,
      sha256: YOLO26S_SHA256,
      trainingData: ["DOTA v1 (aerial images, 15 classes)"],
      license: "AGPL-3.0 (Ultralytics)",
      limitations: [],
    },
  },
];

export function alternativeModel(id: AlternativeModelId): AlternativeModel {
  const model = ALTERNATIVE_MODELS.find((m) => m.id === id);
  if (!model) throw new Error(`unknown model ${id}`);
  return model;
}

/** What a model is to the app, by the ONNX hash its manifest names. */
export type ModelKind = "recommended" | "previous" | "alternative" | "custom";

export function modelKind(
  sha256: string | undefined,
  release: ModelRelease = MODEL_RELEASE,
): ModelKind {
  if (sha256 === modelReleaseFile(release, "onnx").sha256) return "recommended";
  if (release.previous.some((p) => p.sha256 === sha256)) return "previous";
  return ALTERNATIVE_MODELS.some((m) => m.sha256 === sha256)
    ? "alternative"
    : "custom";
}

/** The wizard's entry for an installed model; null for one it does not offer. */
export function installableModelId(
  sha256: string | undefined,
): InstallableModelId | null {
  if (modelKind(sha256) === "recommended") return "recommended";
  return ALTERNATIVE_MODELS.find((m) => m.sha256 === sha256)?.id ?? null;
}
