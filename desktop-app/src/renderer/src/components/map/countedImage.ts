import {
  STATE_DOP_SERVICES,
  stateImageryDrawableAt,
  stateTileTemplate,
  type ImageryCandidate,
  type ImagerySelection,
} from "@shared/imagery-sources";
import { waybackTileTemplate } from "@shared/imagery-wayback";
import { candidateStateService } from "@shared/state-dop-archive";

/**
 * How many levels deeper than the map's zoom tiles may be loaded and drawn
 * scaled down. Each level is four times the tiles: two are 16 times.
 */
export const MAX_DEEPER_LEVELS = 2;

/** Tile levels a layer may load; undefined: the map's own zoom. */
export interface TileLevels {
  minNativeZoom?: number;
  maxNativeZoom?: number;
}

/**
 * The tile levels a state orthophoto is drawn from at a map zoom, or null
 * where it cannot be drawn: below the zoom of its service, or where the
 * level known to have the image is too deep for this view.
 *
 * An alternate endpoint can have the image at one level and white tiles at
 * the next. After a zoom step, the level the last lookup found is therefore
 * kept until the lookup for the new zoom answers.
 */
export function stateTileLevels(
  image: ImageryCandidate,
  viewZoom: number,
): TileLevels | null {
  if (!stateImageryDrawableAt(image.state, viewZoom)) return null;
  const level =
    image.drawZoom ??
    (image.endpoint === "alternate" && image.zoom !== viewZoom
      ? image.zoom
      : null);
  if (level == null) {
    return { maxNativeZoom: candidateStateService(image)?.maxZoom };
  }
  if (level - viewZoom > MAX_DEEPER_LEVELS) return null;
  return { minNativeZoom: level, maxNativeZoom: level };
}

/** The same orthophoto product, whichever endpoint and level serve it. */
function isSameStateSource(a: ImageryCandidate, b: ImageryCandidate): boolean {
  return (
    a.kind === "state-dop" &&
    b.kind === "state-dop" &&
    a.id === b.id &&
    a.vintage === b.vintage
  );
}

/**
 * The image a site was counted on, as the map can draw it at this view, with
 * the selection that describes it; null where the automatic choice is shown
 * instead.
 *
 * A state service can answer with white tiles where it had an image before,
 * so what the lookup for the view found goes first: the endpoint and level
 * that have the image, or that the source has none here. Where the lookup
 * did not get to the source, one known to have gaps (it has an alternate
 * endpoint) is only drawn when the count itself told blank tiles apart.
 */
export function countedImageAtView({
  counted,
  unverifiedZero,
  view,
  viewZoom,
}: {
  /** The selection stored with the count. */
  counted: ImagerySelection;
  /** The count is a zero that may come from a blank image: no dots to match. */
  unverifiedZero: boolean;
  /** What the lookup for the view found; null before its first answer. */
  view: ImagerySelection | null;
  viewZoom: number;
}): { image: ImageryCandidate; selection: ImagerySelection } | null {
  const image = counted.chosen;
  if (unverifiedZero) return null;
  if (image.kind === "esri-wayback") return { image, selection: counted };
  if (image.kind !== "state-dop") return null;

  let drawn = image;
  let selection = counted;
  if (view && isSameStateSource(view.chosen, image)) {
    const { endpoint, drawZoom, zoom } = view.chosen;
    drawn = { ...image, endpoint, drawZoom, zoom };
    // Through the other endpoint, the view's record says what is shown.
    if (endpoint !== image.endpoint) selection = view;
  } else {
    const blankHere = view?.unavailable?.some(
      (u) => u.id === image.id && u.endpoint === image.endpoint,
    );
    if (blankHere) return null;
    const hasGaps =
      image.state != null &&
      !image.archive &&
      STATE_DOP_SERVICES[image.state]?.alternate != null;
    if (hasGaps && counted.coverage == null) return null;
  }
  return stateTileLevels(drawn, viewZoom) ? { image: drawn, selection } : null;
}

/** Tile template and levels of an image; null for Esri's live basemap. */
export function imageTiles(
  image: ImageryCandidate,
  viewZoom: number,
): ({ url: string } & TileLevels) | null {
  if (image.kind === "esri-wayback" && image.wayback)
    return { url: waybackTileTemplate(image.wayback.release) };
  const service = candidateStateService(image);
  const levels = service ? stateTileLevels(image, viewZoom) : null;
  return service && levels
    ? { url: stateTileTemplate(service), ...levels }
    : null;
}
