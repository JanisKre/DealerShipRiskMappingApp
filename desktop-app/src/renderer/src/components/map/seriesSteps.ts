import type { ImageryCandidate } from "@shared/imagery-sources";
import { sceneKey, type StockSeriesScene } from "@shared/stock-series";

/** The series scene of an image, by capture or by Wayback version. */
export function sceneOfImage(
  scenes: readonly StockSeriesScene[],
  image: ImageryCandidate,
): StockSeriesScene | undefined {
  const key = sceneKey(image);
  return (
    scenes.find((s) => s.key === key) ??
    (image.wayback
      ? scenes.find((s) => s.image.wayback?.release === image.wayback?.release)
      : undefined)
  );
}

/**
 * The images the stepper walks through, newest capture first: the site's
 * series where it was scanned, else the archive list of the map centre.
 */
export function stepImages(
  scenes: readonly StockSeriesScene[],
  archive: readonly ImageryCandidate[],
): ImageryCandidate[] {
  const own = scenes.map((s) => s.image).filter((image) => image.wayback);
  return own.length > 0 ? own : archive.filter((image) => image.wayback);
}
