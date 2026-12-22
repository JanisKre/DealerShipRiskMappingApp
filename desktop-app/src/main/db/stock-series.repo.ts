import { z } from "zod";
import {
  reviewIsEmpty,
  StockSceneReviewSchema,
  StockSceneSchema,
  type StockScene,
  type StockSceneReview,
} from "@shared/stock-series";
import { getDb } from "./database";

/**
 * The image series of each site (shared/stock-series.ts): a header row per
 * site and one row per archived image with the vehicles found on it
 * (box-codec.ts). Rows are removed with their location by a trigger
 * (migration 7) and with their portfolio by the foreign key.
 */

const SeriesHeaderSchema = z.object({
  /** The site point the images were found and captured around. */
  lat: z.number(),
  lon: z.number(),
  /** When the archive was last looked up; null: images added one by one. */
  discoveredAt: z.string().nullable(),
});
export type SeriesHeader = z.infer<typeof SeriesHeaderSchema>;

export interface SiteRef {
  sessionId: string;
  siteId: string;
}

export function readSeriesHeader({
  sessionId,
  siteId,
}: SiteRef): SeriesHeader | null {
  const row = getDb()
    .prepare(
      "SELECT data FROM stock_series WHERE session_id = ? AND site_id = ?",
    )
    .get(sessionId, siteId) as { data: string } | undefined;
  if (!row) return null;
  const parsed = SeriesHeaderSchema.safeParse(safeJson(row.data));
  return parsed.success ? parsed.data : null;
}

export function writeSeriesHeader(site: SiteRef, header: SeriesHeader): void {
  getDb()
    .prepare(
      `INSERT INTO stock_series (session_id, site_id, data) VALUES (?, ?, ?)
       ON CONFLICT (session_id, site_id) DO UPDATE SET data = excluded.data`,
    )
    .run(site.sessionId, site.siteId, JSON.stringify(header));
}

/** The site's images without their vehicles; unreadable rows are skipped. */
export function listScenes({ sessionId, siteId }: SiteRef): StockScene[] {
  const rows = getDb()
    .prepare(
      "SELECT data FROM stock_scenes WHERE session_id = ? AND site_id = ?",
    )
    .all(sessionId, siteId) as Array<{ data: string }>;
  return rows.flatMap((row) => {
    const parsed = StockSceneSchema.safeParse(safeJson(row.data));
    return parsed.success ? [parsed.data] : [];
  });
}

/**
 * Adds the images a lookup found. One already stored keeps its status and
 * counts; only its description (dates, version) is refreshed.
 */
export function addFoundScenes(site: SiteRef, scenes: StockScene[]): void {
  const db = getDb();
  const existing = new Map(listScenes(site).map((s) => [s.key, s]));
  const insert = db.prepare(
    `INSERT INTO stock_scenes (session_id, site_id, scene_key, data, vehicles)
     VALUES (?, ?, ?, ?, NULL)
     ON CONFLICT (session_id, site_id, scene_key) DO UPDATE SET data = excluded.data`,
  );
  db.transaction(() => {
    for (const scene of scenes) {
      const stored = existing.get(scene.key);
      const row = stored ? { ...stored, image: scene.image } : scene;
      insert.run(site.sessionId, site.siteId, scene.key, JSON.stringify(row));
    }
  })();
}

/** Stores the outcome of one image's scan, with its vehicles when counted. */
export function saveScannedScene(
  site: SiteRef,
  scene: StockScene,
  vehicles: Buffer | null,
): void {
  getDb()
    .prepare(
      `INSERT INTO stock_scenes (session_id, site_id, scene_key, data, vehicles)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (session_id, site_id, scene_key)
         DO UPDATE SET data = excluded.data, vehicles = excluded.vehicles`,
    )
    .run(
      site.sessionId,
      site.siteId,
      scene.key,
      JSON.stringify(scene),
      vehicles,
    );
}

/** The packed vehicles of one image, or null when it was not counted. */
export function sceneVehicles(
  { sessionId, siteId }: SiteRef,
  key: string,
): Buffer | null {
  const row = getDb()
    .prepare(
      `SELECT vehicles FROM stock_scenes
        WHERE session_id = ? AND site_id = ? AND scene_key = ?`,
    )
    .get(sessionId, siteId, key) as { vehicles: Buffer | null } | undefined;
  return row?.vehicles ?? null;
}

/** All packed vehicles of a site by scene key (counted images only). */
export function allSceneVehicles({
  sessionId,
  siteId,
}: SiteRef): Map<string, Buffer> {
  const rows = getDb()
    .prepare(
      `SELECT scene_key, vehicles FROM stock_scenes
        WHERE session_id = ? AND site_id = ? AND vehicles IS NOT NULL`,
    )
    .all(sessionId, siteId) as Array<{ scene_key: string; vehicles: Buffer }>;
  return new Map(rows.map((r) => [r.scene_key, r.vehicles]));
}

/**
 * Drops the site's images (the site point moved: other images apply).
 * `withReviews` also drops what the user noted on them; a point that moved
 * on its own lot keeps those.
 */
export function clearSeries(
  { sessionId, siteId }: SiteRef,
  withReviews = false,
): void {
  const db = getDb();
  db.transaction(() => {
    for (const table of [
      "stock_series",
      "stock_scenes",
      ...(withReviews ? ["stock_scene_reviews"] : []),
    ]) {
      db.prepare(
        `DELETE FROM ${table} WHERE session_id = ? AND site_id = ?`,
      ).run(sessionId, siteId);
    }
  })();
}

/** Ids of the portfolio's sites with at least one counted image. */
export function listScannedSites(sessionId: string): string[] {
  const rows = getDb()
    .prepare(
      `SELECT DISTINCT site_id FROM stock_scenes
       WHERE session_id = ? AND vehicles IS NOT NULL ORDER BY site_id`,
    )
    .all(sessionId) as Array<{ site_id: string }>;
  return rows.map((row) => row.site_id);
}

/** Whether the portfolio is stored (the series rows reference it). */
export function sessionExists(sessionId: string): boolean {
  return (
    getDb().prepare("SELECT 1 FROM sessions WHERE id = ?").get(sessionId) !=
    null
  );
}

/**
 * Whether the site has its own row in the stored portfolio. False also for
 * a site not saved yet and for a portfolio that keeps its sites inline.
 */
export function siteStored({ sessionId, siteId }: SiteRef): boolean {
  return (
    getDb()
      .prepare(
        "SELECT 1 FROM session_sites WHERE session_id = ? AND site_id = ?",
      )
      .get(sessionId, siteId) != null
  );
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The user's reviews of the site's images, by scene key. */
export function listSceneReviews({
  sessionId,
  siteId,
}: SiteRef): Map<string, StockSceneReview> {
  const rows = getDb()
    .prepare(
      "SELECT scene_key, data FROM stock_scene_reviews WHERE session_id = ? AND site_id = ?",
    )
    .all(sessionId, siteId) as Array<{ scene_key: string; data: string }>;
  const reviews = new Map<string, StockSceneReview>();
  for (const row of rows) {
    const parsed = StockSceneReviewSchema.safeParse(safeJson(row.data));
    if (parsed.success) reviews.set(row.scene_key, parsed.data);
  }
  return reviews;
}

/** Stores a review of one image; null or an empty one deletes it. */
export function writeSceneReview(
  site: SiteRef,
  key: string,
  review: StockSceneReview | null,
): void {
  const db = getDb();
  if (!review || reviewIsEmpty(review)) {
    db.prepare(
      "DELETE FROM stock_scene_reviews WHERE session_id = ? AND site_id = ? AND scene_key = ?",
    ).run(site.sessionId, site.siteId, key);
    return;
  }
  db.prepare(
    `INSERT INTO stock_scene_reviews (session_id, site_id, scene_key, data)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (session_id, site_id, scene_key) DO UPDATE SET data = excluded.data`,
  ).run(site.sessionId, site.siteId, key, JSON.stringify(review));
}
