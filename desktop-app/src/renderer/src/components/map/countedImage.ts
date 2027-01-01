import {
  STATE_DOP_SERVICES,
  stateImageryDrawableAt,
  stateTileTemplate,
  type ImageryCandidate,
  type ImagerySelection,
} from "@shared/imagery-sources";
import { isSameImage, waybackTileTemplate } from "@shared/imagery-wayback";
import { candidateStateService } from "@shared/state-dop-archive";
import {
  deeperLevels,
  MAX_COMPOSE_DEPTH,
  stateTileRoute,
} from "@shared/state-tile-route";

/** What a tile layer needs to draw an image. */
export interface ImageTiles {
  url: string;
  /** The service's last level: deeper zooms are upscaled (Bayern: z19). */
  maxNativeZoom?: number;
  /**
   * A state orthophoto has no tile where the service has no image: Esri's
   * mosaic belongs below it.
   */
  state: boolean;
}

/** Whether the map can draw a source at a zoom (state services start at one). */
export function isDrawableAt(
  image: ImageryCandidate,
  viewZoom: number,
): boolean {
  return (
    image.kind !== "state-dop" ||
    image.archive === true ||
    stateImageryDrawableAt(image.state, viewZoom)
  );
}

/**
 * Tiles of an image at a map zoom; null for Esri's live basemap and where
 * the source cannot be drawn. State tiles come through the main process
 * (state-tile-route.ts), which leaves out blank ones and puts a tile together
 * from the image's deeper level where it has to; a deeper level is only asked
 * for while it is close enough.
 */
export function imageTiles(
  image: ImageryCandidate,
  viewZoom: number,
): ImageTiles | null {
  if (image.kind === "esri-wayback" && image.wayback)
    return { url: waybackTileTemplate(image.wayback.release), state: false };
  const service = candidateStateService(image);
  if (!service || !isDrawableAt(image, viewZoom)) return null;
  const deeper = (image.drawZoom ?? 0) - viewZoom;
  const drawZoom =
    deeper > 0 && deeper <= MAX_COMPOSE_DEPTH ? image.drawZoom : undefined;
  return {
    url: stateTileRoute({ ...image, drawZoom }) ?? stateTileTemplate(service),
    maxNativeZoom: service.maxZoom,
    state: true,
  };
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

/** Whether a selection found no (or too little) image at a source. */
function foundNoImage(
  selection: ImagerySelection,
  source: ImageryCandidate,
): boolean {
  return selection.unavailable?.some((u) => u.id === source.id) ?? false;
}

/**
 * Whether two selections of one place differ only because a source had no
 * image for one of them (at another zoom, or that day). A new count repeats
 * the automatic choice for the site, so it can end on either image: it must
 * not be offered as a count on the one in view.
 */
export function isFallbackDifference(
  view: ImagerySelection,
  counted: ImagerySelection,
): boolean {
  return (
    view.chosen.id !== counted.chosen.id &&
    (foundNoImage(view, counted.chosen) || foundNoImage(counted, view.chosen))
  );
}

export interface CountedImage {
  image: ImageryCandidate;
  /** The selection that describes what is drawn. */
  selection: ImagerySelection;
  /**
   * The vehicles were counted on a deeper level than the one drawn, and the
   * levels of this service can hold different flights.
   */
  otherLevel: boolean;
}

/**
 * The image a site was counted on, as the map can draw it at this view; null
 * where the automatic choice is shown instead.
 *
 * A state service can answer with white tiles where it had an image before,
 * so what the lookup for the view found goes first: the endpoint and level
 * that have the image, or that the source has none here. Where the lookup
 * did not get to the source, one known to have gaps (it has an alternate
 * endpoint) is only drawn when the count itself told blank tiles apart.
 */
export function countedImageAtView({
  counted,
  noDots,
  view,
  viewZoom,
}: {
  /** The selection stored with the count. */
  counted: ImagerySelection;
  /** The count is a zero that may come from a blank image: nothing to match. */
  noDots: boolean;
  /** What the lookup for the view found; null before its first answer. */
  view: ImagerySelection | null;
  viewZoom: number;
}): CountedImage | null {
  const image = counted.chosen;
  if (noDots) return null;
  const asCounted = { image, selection: counted, otherLevel: false };
  if (image.kind === "esri-wayback") return asCounted;
  if (image.kind === "esri") {
    // Counted on Esri because the state source had too little image there;
    // the view, at another zoom, can still find one.
    return view?.chosen.kind === "state-dop" &&
      isFallbackDifference(view, counted)
      ? asCounted
      : null;
  }
  if (image.kind !== "state-dop" || !isDrawableAt(image, viewZoom)) return null;

  const found = view && isSameStateSource(view.chosen, image) ? view : null;
  if (!found) {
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

  // Counted on a deeper level: near enough it is drawn itself, whatever
  // the view's own levels hold.
  const deep = deeperLevels(image).includes(image.zoom);
  if (deep && image.zoom - viewZoom <= MAX_COMPOSE_DEPTH)
    return { ...asCounted, image: { ...image, drawZoom: image.zoom } };
  if (!found) return { ...asCounted, otherLevel: deep };
  const { endpoint, drawZoom, zoom } = found.chosen;
  return {
    image: { ...image, endpoint, drawZoom, zoom },
    // Through the other endpoint, the view's record says what is shown.
    selection: endpoint === image.endpoint ? counted : found,
    otherLevel: deep,
  };
}

/**
 * Whether a count was made on another image than the one it was asked for.
 * An archived version is the one asked for whatever its date; two images of
 * one source cannot be told apart without a date and are not called another.
 */
export function isOtherImage(
  used: ImageryCandidate,
  asked: ImageryCandidate,
): boolean {
  if (isSameImage(used, asked)) return false;
  if (used.wayback && used.wayback.release === asked.wayback?.release)
    return false;
  const undated = used.capturedAt == null || asked.capturedAt == null;
  const sameSource =
    used.kind === asked.kind && (used.kind === "esri" || used.id === asked.id);
  return !(undated && sameSource);
}
