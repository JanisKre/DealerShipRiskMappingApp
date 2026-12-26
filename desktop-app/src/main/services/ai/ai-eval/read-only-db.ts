import Database from "better-sqlite3";

/**
 * Stands in for `db/database.ts` in the evaluation run that uses the app's
 * stored key (`scripts/eval-ai.mjs --from-app`): the user's database is
 * opened read-only, so the run can neither migrate nor change it, also
 * while the app is open.
 */
let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (db) return db;
  const path = process.env["DRM_EVAL_APP_DB"];
  if (!path) throw new Error("DRM_EVAL_APP_DB is not set");
  db = new Database(path, { readonly: true, fileMustExist: true });
  return db;
}
