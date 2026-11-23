import { z } from "zod";
import {
  ImageryCandidateSchema,
  type ImageryCandidate,
  type ImagerySelection,
} from "./imagery-sources";

/**
 * Esri World Imagery Wayback: every published version of the World Imagery
 * basemap since 2014, keyless and at the same resolution as the live
 * basemap. Each version ("release") has its own metadata service, so the
 * capture date of the image a version shows can be resolved per point and
 * zoom exactly like for the live basemap. Methodology and limitations:
 * docs/imagery-sources.md.
 *
 * URLs are built here from constants and validated integers only; nothing
 * from the downloaded configuration is fetched without a host check.
 */

export const WAYBACK_CONFIG_URL =
  "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json";
export const WAYBACK_HOST = "wayback.maptiles.arcgis.com";
const WAYBACK_TILE_BASE = `https://${WAYBACK_HOST}/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile`;
const WAYBACK_TILEMAP_BASE = `https://${WAYBACK_HOST}/arcgis/rest/services/World_Imagery/MapServer/tilemap`;
const WAYBACK_METADATA_HOST = "metadata.maptiles.arcgis.com";

export const WAYBACK_ATTRIBUTION = "© Esri World Imagery Wayback";

export interface WaybackRelease {
  /** Release number used in tile and tilemap URLs. */
  release: number;
  /** ISO date Esri published this version. */
  publishedAt: string;
  /** Metadata MapServer of this version; null for early releases without one. */
  metadataLayerUrl: string | null;
}

export function isWaybackRelease(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value < 1e7
  );
}

function assertTile(z: number, y: number, x: number): void {
  const max = 2 ** z;
  if (
    !Number.isInteger(z) ||
    z < 0 ||
    z > 23 ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= max ||
    y >= max
  ) {
    throw new RangeError(`Invalid tile ${z}/${y}/${x}`);
  }
}

function assertRelease(release: number): void {
  if (!isWaybackRelease(release)) {
    throw new RangeError(`Invalid Wayback release ${String(release)}`);
  }
}

/**
 * Tile of a Wayback version (z/y/x order). Where a version reused an older
 * image, Esri redirects (same host) to the release that holds it; where
 * there is no imagery at that zoom, it answers 404.
 */
export function buildWaybackTileUrl(
  release: number,
  z: number,
  y: number,
  x: number,
): string {
  assertRelease(release);
  assertTile(z, y, x);
  return `${WAYBACK_TILE_BASE}/${release}/${z}/${y}/${x}`;
}

/** Leaflet template for a Wayback version. */
export function waybackTileTemplate(release: number): string {
  assertRelease(release);
  return `${WAYBACK_TILE_BASE}/${release}/{z}/{y}/{x}`;
}

/**
 * Tilemap lookup: which release actually holds the tile a version shows.
 * Walking it backwards lists only versions with a local change.
 */
export function buildWaybackTilemapUrl(
  release: number,
  z: number,
  y: number,
  x: number,
): string {
  assertRelease(release);
  assertTile(z, y, x);
  return `${WAYBACK_TILEMAP_BASE}/${release}/${z}/${y}/${x}`;
}

/** `{ data: [1], select: [10321] }` → imagery exists, held by release 10321. */
export function parseWaybackTilemap(json: unknown): {
  hasTile: boolean;
  release: number | null;
} {
  const record = json as { data?: unknown; select?: unknown } | null;
  const data = Array.isArray(record?.data) ? record.data[0] : undefined;
  const select = Array.isArray(record?.select) ? record.select[0] : undefined;
  return {
    hasTile: data === 1,
    release: isWaybackRelease(select) ? select : null,
  };
}

/**
 * Wayback metadata services publish 14 layers, 0 = 1.9 cm (z23) to
 * 13 = 150 m (z≤10) — the live service numbers the same levels 5–18.
 */
export function waybackMetadataLayerForZoom(zoom: number): number {
  return Math.min(13, Math.max(0, 23 - Math.round(zoom)));
}

/**
 * Accepts only https metadata MapServers on Esri's Wayback metadata host;
 * returns the normalized URL without query/trailing slash, otherwise null.
 */
export function safeWaybackMetadataUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== WAYBACK_METADATA_HOST) {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  const path = url.pathname.replace(/\/+$/, "");
  if (!/^\/arcgis\/rest\/services\/[A-Za-z0-9_]+\/MapServer$/.test(path)) {
    return null;
  }
  return `https://${WAYBACK_METADATA_HOST}${path}`;
}

const WaybackConfigEntrySchema = z.object({
  itemTitle: z.string(),
  metadataLayerUrl: z.string().optional(),
});

/**
 * Releases from waybackconfig.json, newest first. Entries without a
 * parseable release number or publication date are skipped.
 */
export function parseWaybackConfig(json: unknown): WaybackRelease[] {
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return [];
  }
  const releases: WaybackRelease[] = [];
  for (const [key, value] of Object.entries(json)) {
    const release = Number(key);
    if (!/^\d+$/.test(key) || !isWaybackRelease(release)) continue;
    const entry = WaybackConfigEntrySchema.safeParse(value);
    if (!entry.success) continue;
    const date = /Wayback (\d{4}-\d{2}-\d{2})/.exec(entry.data.itemTitle)?.[1];
    if (!date || Number.isNaN(Date.parse(date))) continue;
    releases.push({
      release,
      publishedAt: date,
      metadataLayerUrl: safeWaybackMetadataUrl(entry.data.metadataLayerUrl),
    });
  }
  return releases.sort(
    (a, b) =>
      b.publishedAt.localeCompare(a.publishedAt) || b.release - a.release,
  );
}

/** Dated Wayback versions at a point, newest first. */
export const ImageryTimelineSchema = z.object({
  candidates: z.array(ImageryCandidateSchema),
  /** Zoom the versions were resolved at (may be one below the request). */
  zoom: z.number().int(),
  /** True when older versions exist beyond the returned ones. */
  truncated: z.boolean(),
  /**
   * Versions whose capture metadata was still being fetched when a quick
   * lookup returned: listed without date, resolution and source for now.
   */
  pendingIds: z.array(z.string()).optional(),
});
export type ImageryTimeline = z.infer<typeof ImageryTimelineSchema>;

/** A Wayback version pinned for display: the basemap as Esri published it then. */
export const PinnedWaybackSchema = z.object({
  release: z.number().int().positive(),
  publishedAt: z.string(),
});
export type PinnedWayback = z.infer<typeof PinnedWaybackSchema>;

/**
 * An archived version to count vehicles on, with the zoom it is seen at.
 * One version can show different images per zoom: where Esri's z20 still
 * holds an older aerial image, a newer satellite scene exists only up to
 * z19. The count is made at the sharpest zoom that shows the image seen.
 */
export const WaybackImageSchema = PinnedWaybackSchema.extend({
  zoom: z.number().int().min(0).max(23).optional(),
});
export type WaybackImage = z.infer<typeof WaybackImageSchema>;

/**
 * Whether two candidates show the same image. Esri's live mosaic and its
 * archived versions are told apart by capture date and resolution (several
 * versions repeat one image; an undated one matches nothing); other sources
 * by id, flight year and date.
 */
export function isSameImage(a: ImageryCandidate, b: ImageryCandidate): boolean {
  const esri = (c: ImageryCandidate): boolean =>
    c.kind === "esri" || c.kind === "esri-wayback";
  if (esri(a) || esri(b)) {
    return (
      esri(a) &&
      esri(b) &&
      a.capturedAt != null &&
      a.capturedAt === b.capturedAt &&
      a.resolutionM === b.resolutionM
    );
  }
  return (
    a.kind === b.kind &&
    a.id === b.id &&
    a.vintage === b.vintage &&
    a.capturedAt === b.capturedAt
  );
}

/**
 * The archived version a count was made on when the user chose it, so a
 * recount (after a boundary edit) stays on that image instead of going back
 * to the automatic choice.
 */
export function countedWaybackVersion(
  imagery: ImagerySelection | undefined,
): WaybackImage | undefined {
  const chosen = imagery?.reason === "pinned-version" ? imagery.chosen : null;
  return chosen?.wayback ? { ...chosen.wayback, zoom: chosen.zoom } : undefined;
}

/**
 * The image a pinned version shows at the point a timeline was resolved
 * for: the newest listed version published no later than the pinned one.
 * Null when the timeline does not reach back that far.
 */
export function waybackCandidateForVersion(
  candidates: ImageryCandidate[],
  pinned: PinnedWayback,
): ImageryCandidate | null {
  return (
    candidates.find(
      (c) => c.wayback != null && c.wayback.publishedAt <= pinned.publishedAt,
    ) ?? null
  );
}

/** When an image was taken, or at the latest (version date) when unknown. */
function captureKey(c: ImageryCandidate): string {
  return c.capturedAt ?? c.wayback?.publishedAt ?? "";
}

/**
 * Images newest capture first. Esri lists versions by publication, and a
 * later version can re-publish an older orthophoto (in Dresden a 2017
 * aerial came out after a 2019 satellite scene). An undated image sorts by
 * its version date, the latest it can have been taken.
 */
export function byCaptureDate(
  candidates: readonly ImageryCandidate[],
): ImageryCandidate[] {
  return [...candidates].sort(
    (a, b) =>
      captureKey(b).localeCompare(captureKey(a)) ||
      (b.wayback?.publishedAt ?? "").localeCompare(
        a.wayback?.publishedAt ?? "",
      ),
  );
}

/**
 * Every image of a site from two timelines: at the detection zoom and one
 * below. Where Esri serves an orthophoto at z20, its satellite scenes end at
 * z19 (Dresden: the 2020 city aerial at z20, the 2023–2026 scenes only at
 * z19), so the finer timeline alone misses the newest images. The same image
 * found at both zooms is kept once, at the finer zoom; the result is ordered
 * by capture date.
 */
export function mergeSiteTimelines(
  fine: ImageryTimeline,
  coarse: ImageryTimeline,
): ImageryTimeline {
  const kept = [...fine.candidates];
  for (const c of coarse.candidates) {
    if (!kept.some((k) => k.id === c.id || isSameImage(k, c))) kept.push(c);
  }
  const keptIds = new Set(kept.map((c) => c.id));
  const pendingIds = [
    ...(fine.pendingIds ?? []),
    ...(coarse.pendingIds ?? []),
  ].filter((id) => keptIds.has(id));
  return {
    candidates: byCaptureDate(kept),
    zoom: fine.zoom,
    truncated: fine.truncated || coarse.truncated,
    ...(pendingIds.length > 0 ? { pendingIds } : {}),
  };
}
