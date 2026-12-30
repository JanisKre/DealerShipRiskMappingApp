import { isImageMissing } from "@shared/risk-math";
import { hasEalBasis } from "@shared/estimates";
import { countedWaybackVersion } from "@shared/imagery-wayback";
import { attachVehicleTimeline } from "@shared/vehicle-timeline";
import { BOUNDARY_UNDO_LIMIT, IMAGERY_RECOUNT } from "@shared/types";
import { scoreAndCommit } from "./commit";
import { reviewReasons } from "@shared/review-queue";
import { withManualCount } from "@shared/recompute-site";
import type {
  AnalyzedDealership,
  DealershipChange,
  DetectionResult,
} from "@shared/types";
import type { ImageryCandidate } from "@shared/imagery-sources";
import { type AppState, type StoreSet } from "./types";
import { DETECTION_BOUNDARY_ATTEMPTS, saveBoundaryDraft } from "./runtime";
import { withoutKey, withChange } from "./helpers";

/**
 * Scores `site` on `boundary` and stores the risk, unless the boundary was
 * changed again while the score ran: a quick second edit (or an undo right
 * after an edit) is scored by its own call, and the older answer arriving
 * last must not overwrite it. A failing score keeps the previous risk.
 */
async function rescoreForBoundary(
  get: () => AppState,
  site: AnalyzedDealership,
  boundary: NonNullable<AnalyzedDealership["boundary"]>,
  what: string,
): Promise<void> {
  try {
    // Scored on the newest stored site (a value changed meanwhile counts).
    await scoreAndCommit(get, site.id, (latest) =>
      latest.boundary === boundary ? {} : null,
    );
  } catch (err) {
    console.error(`Rescoring after ${what} failed (${site.id}):`, err);
  }
}

/** Date of the image a count was made on (ISO date), when known. */
function countedImageDate(detection: DetectionResult): string | undefined {
  const chosen = detection.imagery?.chosen;
  return (chosen?.capturedAt ?? chosen?.wayback?.publishedAt)?.slice(0, 10);
}

/**
 * History entry for a detector count replaced by a count on another image
 * (or put back by its undo): old → new count and the image's date. Null
 * when neither the count nor the image changed. The exposure follows the
 * count, so a switch of image must stay traceable in the history.
 */
function imageryRecountChange(
  before: DetectionResult,
  after: DetectionResult,
): Omit<DealershipChange, "at"> | null {
  const imageDate = countedImageDate(after);
  if (
    before.vehicleCount === after.vehicleCount &&
    imageSource(before) === imageSource(after) &&
    countedImageDate(before) === imageDate
  )
    return null;
  return {
    kind: "vehicleCountChanged",
    value: IMAGERY_RECOUNT,
    from: before.vehicleCount,
    to: after.vehicleCount,
    ...(imageDate ? { imageDate } : {}),
  };
}

/** Which source an image comes from, whatever its zoom level. */
function imageSource(detection: DetectionResult): string | undefined {
  const chosen = detection.imagery?.chosen;
  if (!chosen) return undefined;
  if (chosen.kind === "esri") return chosen.kind;
  return [chosen.id, chosen.vintage, chosen.endpoint].join("|");
}

/**
 * The image of a new count when the one before was made on another: another
 * source (also the second endpoint of the same) or another capture date.
 * Null where either is not recorded.
 */
function changedImage(
  before: DetectionResult | undefined,
  after: DetectionResult | undefined,
): ImageryCandidate | null {
  if (!before?.imagery || !after?.imagery) return null;
  if (isImageMissing(before) || isImageMissing(after)) return null;
  const [from, to] = [countedImageDate(before), countedImageDate(after)];
  return imageSource(before) !== imageSource(after) ||
    (from != null && to != null && from !== to)
    ? after.imagery.chosen
    : null;
}

/** `site` with its new detection and risk, the recount logged when it changed. */
function withRecount(
  site: AnalyzedDealership,
  detection: DetectionResult,
  risk: AnalyzedDealership["risk"],
): AnalyzedDealership {
  const next = { ...site, detection, risk };
  const change = site.detection
    ? imageryRecountChange(site.detection, detection)
    : null;
  return change ? withChange(next, change) : next;
}

/**
 * What an edit that opens now started from; an edit already open keeps its
 * start. A site whose count is still due has none: undoing back to its
 * outline must not hide that the count is missing.
 */
function openedEdit(
  s: AppState,
  site: AnalyzedDealership,
): AppState["boundaryEditStart"] {
  if (s.boundaryEditIds.includes(site.id)) return s.boundaryEditStart;
  const rest = withoutKey(s.boundaryEditStart, site.id);
  return site.boundary && !s.pendingBoundaryDetectionIds.includes(site.id)
    ? {
        ...rest,
        [site.id]: { boundary: site.boundary, detection: site.detection },
      }
    : rest;
}

/** Lot boundaries: edit, confirm, undo, revert, and the recount that follows. */
export function boundaryActions(
  set: StoreSet,
  get: () => AppState,
): Pick<
  AppState,
  | "updateBoundary"
  | "updateBoundaryAndRescore"
  | "updateDetectionForBoundary"
  | "countVehiclesOnImage"
  | "restoreVehicleCount"
  | "markReviewed"
  | "undoReview"
  | "confirmBoundary"
  | "saveBoundaryEdit"
  | "undoBoundaryEdit"
  | "revertBoundaryToDefault"
> {
  return {
    updateBoundary: (id, boundary) =>
      set((s) => {
        const copy = s.dealerships.map((d) =>
          d.id === id ? { ...d, boundary } : d,
        );
        return { dealerships: copy };
      }),

    updateBoundaryAndRescore: async (id, boundary) => {
      const before = get().dealerships.find((x) => x.id === id);
      if (!before?.boundary) return;
      // A reviewer's earlier change (a manual edit, or a confirmed choice of
      // another suggestion) must not become the revert target: keep the
      // original automatic boundary across several changes.
      const reviewed =
        before.boundary.source === "manual" ||
        before.boundary.confirmedAt != null;
      const baseBoundary = reviewed
        ? (before.boundaryBeforeManualEdit ?? before.boundary)
        : before.boundary;

      // 1) Write the boundary + area back immediately so it's visible and keep
      // the first non-manual boundary as the durable revert target.
      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id
            ? {
                ...d,
                boundary,
                boundaryBeforeManualEdit: baseBoundary,
              }
            : d,
        ),
        boundaryEditStart: openedEdit(s, before),
        boundaryEditIds: s.boundaryEditIds.includes(id)
          ? s.boundaryEditIds
          : [...s.boundaryEditIds, id],
        boundaryHistory: {
          ...s.boundaryHistory,
          [id]: [...(s.boundaryHistory[id] ?? []), before.boundary!].slice(
            -BOUNDARY_UNDO_LIMIT,
          ),
        },
      }));
      const d = get().dealerships.find((x) => x.id === id);
      if (!d) return;
      set((s) => ({
        pendingBoundaryDetectionIds: s.pendingBoundaryDetectionIds.includes(id)
          ? s.pendingBoundaryDetectionIds
          : [...s.pendingBoundaryDetectionIds, id],
        detectionUpdateErrors: withoutKey(s.detectionUpdateErrors, id),
      }));
      // 2) Recompute risk with the new area (capacity/utilisation/EAL).
      await rescoreForBoundary(get, d, boundary, "boundary edit");
      await saveBoundaryDraft(get);
    },

    updateDetectionForBoundary: async (id) => {
      const d = get().dealerships.find((x) => x.id === id);
      if (!d?.boundary) return;
      if (get().detectionUpdateIds.includes(id)) return;

      set((s) => ({
        detectionUpdateIds: [...s.detectionUpdateIds, id],
        detectionUpdateErrors: withoutKey(s.detectionUpdateErrors, id),
      }));
      try {
        // The boundary may be edited again while the detection runs; a count
        // for the outline it replaced must not be stored as the current one.
        let boundary = d.boundary;
        // A count the user moved to an archived image stays on it.
        const wayback = countedWaybackVersion(d.detection?.imagery);
        for (let attempt = 1; ; attempt++) {
          const detected = await window.api.detectVehicles(
            d.lat,
            d.lon,
            boundary,
            get().parameters,
            wayback,
            d.detection?.capture,
          );
          const before = get().dealerships.find((x) => x.id === id);
          if (!before?.boundary) return;
          if (before.boundary.polygon !== boundary.polygon) {
            if (attempt >= DETECTION_BOUNDARY_ATTEMPTS) return;
            boundary = before.boundary;
            continue;
          }
          // Scored on the newest stored site: manual counts and values are
          // read when the score starts, and a change during it scores again
          // (DEV-5: a value edited during the recount is not undone).
          const outlined = boundary.polygon;
          const outcome = await scoreAndCommit(get, id, (latest) =>
            latest.boundary?.polygon === outlined
              ? { detection: withManualCount(detected, latest.detection) }
              : null,
          );
          if (outcome.status === "declined") {
            // The outline was edited while the score ran: count it again.
            const current = get().dealerships.find((x) => x.id === id);
            if (!current?.boundary || attempt >= DETECTION_BOUNDARY_ATTEMPTS)
              return;
            boundary = current.boundary;
            continue;
          }
          if (outcome.status !== "committed") return;
          set((s) => ({
            pendingBoundaryDetectionIds: s.pendingBoundaryDetectionIds.filter(
              (pendingId) => pendingId !== id,
            ),
            detectionUpdateErrors: withoutKey(s.detectionUpdateErrors, id),
          }));
          return;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(
          `Vehicle detection after boundary edit failed (${id}):`,
          err,
        );
        set((s) => ({
          detectionUpdateErrors: { ...s.detectionUpdateErrors, [id]: message },
        }));
      } finally {
        set((s) => ({
          detectionUpdateIds: s.detectionUpdateIds.filter(
            (runningId) => runningId !== id,
          ),
        }));
      }
    },

    countVehiclesOnImage: async (id, wayback) => {
      const d = get().dealerships.find((x) => x.id === id);
      if (!d?.detection) return { skipped: "changed" };
      // A count already runs for this site (a boundary save, another image).
      if (get().detectionUpdateIds.includes(id)) return { skipped: "busy" };
      set((s) => ({
        detectionUpdateIds: [...s.detectionUpdateIds, id],
        detectionUpdateErrors: withoutKey(s.detectionUpdateErrors, id),
      }));
      try {
        const detected = await window.api.detectVehicles(
          d.lat,
          d.lon,
          d.boundary,
          get().parameters,
          wayback ?? undefined,
          d.detection.capture,
        );
        // A boundary edited meanwhile is recounted by its own save. The
        // outline decides, not the object: a parameter change replaces the
        // boundary object when only its review flag changes (DEV-6). The
        // score runs on the newest stored site (values, manual count).
        const outlined = d.boundary?.polygon;
        const outcome = await scoreAndCommit(
          get,
          id,
          (latest) => {
            if (!latest.detection || latest.boundary?.polygon !== outlined)
              return null;
            // Same lot, so the counts over time still hold.
            const timeline = latest.detection.timeline;
            const kept = withManualCount(detected, latest.detection);
            return {
              detection: timeline
                ? attachVehicleTimeline(kept, timeline)
                : kept,
            };
          },
          (site, latest) =>
            withRecount(
              { ...site, detection: latest.detection },
              site.detection!,
              site.risk,
            ),
        );
        if (outcome.status !== "committed") return { skipped: "changed" };
        const { site: after, before } = outcome;
        await get().saveSession();
        return {
          from: before.detection!.vehicleCount,
          to: detected.vehicleCount,
          ealBefore: hasEalBasis(before) ? (before.risk?.eal ?? null) : null,
          ealAfter: hasEalBasis(after) ? (after.risk?.eal ?? null) : null,
          roofRemoved: detected.roofMask?.removed ?? null,
          image: detected.imagery?.chosen ?? null,
          previous: {
            detection: before.detection!,
            risk: before.risk,
            boundary: before.boundary,
          },
        };
      } finally {
        set((s) => ({
          detectionUpdateIds: s.detectionUpdateIds.filter(
            (runningId) => runningId !== id,
          ),
        }));
      }
    },

    restoreVehicleCount: async (id, previous) => {
      const current = get().dealerships.find((x) => x.id === id);
      // A boundary changed since was recounted for that boundary.
      if (!current || current.boundary !== previous.boundary) return false;
      get().upsertDealership(
        previous.detection
          ? withRecount(current, previous.detection, previous.risk)
          : { ...current, detection: previous.detection, risk: previous.risk },
      );
      await get().saveSession();
      return true;
    },

    markReviewed: async (id) => {
      const d = get().dealerships.find((x) => x.id === id);
      if (!d) return;
      // What was open is kept with it: a later reader sees what was checked.
      const openPoints = reviewReasons(d, get().dealerships, get().parameters);
      get().upsertDealership(
        withChange(d, {
          kind: "reviewed",
          ...(openPoints.length > 0 ? { openPoints } : {}),
        }),
      );
      await get().saveSession();
    },

    undoReview: async (before) => {
      const d = get().dealerships.find((x) => x.id === before.id);
      if (!d || d.boundary?.polygon !== before.boundary?.polygon) return;
      const boundary = d.boundary && {
        ...d.boundary,
        confirmedAt: before.boundary?.confirmedAt,
        reviewRequired: before.boundary?.reviewRequired,
      };
      get().upsertDealership(
        withChange(boundary ? { ...d, boundary } : d, { kind: "reviewUndone" }),
      );
      if (boundary)
        await rescoreForBoundary(get, d, boundary, "undone confirmation");
      await get().saveSession();
    },

    confirmBoundary: async (id) => {
      const d = get().dealerships.find((x) => x.id === id);
      if (!d?.boundary) return;
      const boundary = {
        ...d.boundary,
        confirmedAt: new Date().toISOString(),
        reviewRequired: false,
      };
      get().upsertDealership(
        withChange(
          { ...d, boundary },
          {
            kind: "boundaryConfirmed",
            value: boundary.provider ?? boundary.source,
            area: Math.round(boundary.areaSqm),
          },
        ),
      );
      // Evidence limitations depend on the review flag, so rescore.
      await rescoreForBoundary(get, d, boundary, "boundary confirmation");
      await get()
        .saveSession()
        .catch((err: unknown) => {
          console.error("Saving boundary confirmation failed:", err);
        });
    },

    saveBoundaryEdit: async (id) => {
      if (!get().boundaryEditIds.includes(id)) return;
      if (get().detectionUpdateIds.includes(id)) return;
      // Persist the edited boundary first so it survives a failing detection.
      await get().saveSession();
      const counted = get().dealerships.find((d) => d.id === id)?.detection;
      await get().updateDetectionForBoundary(id);
      if (get().detectionUpdateErrors[id]) return;
      const saved = get().dealerships.find((d) => d.id === id);
      if (saved?.boundary) {
        // The count before: the last logged one (analysis or earlier edit).
        const before = [...(saved.history ?? [])]
          .reverse()
          .find((change) => change.to != null)?.to;
        // Counted on another image as well: the outline alone does not
        // explain the new count, neither in the message nor in the history.
        const image = changedImage(counted, saved.detection);
        const recount =
          image && imageryRecountChange(counted!, saved.detection!);
        set({
          boundaryImpact: {
            id,
            name: saved.name,
            vehiclesBefore: before ?? null,
            vehiclesAfter: isImageMissing(saved.detection)
              ? null
              : (saved.detection?.vehicleCount ?? null),
            manualCount: saved.detection?.manualVehicleCount ?? null,
            eal: hasEalBasis(saved) ? (saved.risk?.eal ?? null) : null,
            changedImage: image,
            at: Date.now(),
          },
        });
        get().upsertDealership(
          withChange(recount ? withChange(saved, recount) : saved, {
            kind: "boundaryChanged",
            value: saved.boundary.provider ?? saved.boundary.source,
            area: Math.round(saved.boundary.areaSqm),
            ...(saved.detection && !isImageMissing(saved.detection)
              ? { to: saved.detection.vehicleCount }
              : {}),
          }),
        );
      }
      // Close the edit before saving, so it is not stored as still open.
      set((s) => ({
        boundaryEditIds: s.boundaryEditIds.filter((editId) => editId !== id),
      }));
      await get().saveSession();
    },

    undoBoundaryEdit: async (id) => {
      const current = get().dealerships.find((d) => d.id === id);
      const history = get().boundaryHistory[id] ?? [];
      const previous = history.at(-1);
      if (!current || !previous) return;

      const remaining = history.slice(0, -1);
      const baseBoundary =
        previous.source === "manual"
          ? current.boundaryBeforeManualEdit
          : undefined;
      // Back at the outline the open edit started from, with the count that
      // belongs to it: nothing is left to save.
      const start = get().boundaryEditStart[id];
      const nothingLeft =
        get().boundaryEditIds.includes(id) &&
        start?.boundary === previous &&
        start.detection?.boxes === current.detection?.boxes &&
        start.detection?.vehicleCount === current.detection?.vehicleCount;
      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id
            ? {
                ...d,
                boundary: previous,
                boundaryBeforeManualEdit: baseBoundary,
              }
            : d,
        ),
        boundaryHistory: { ...s.boundaryHistory, [id]: remaining },
        ...(nothingLeft
          ? {
              boundaryEditStart: withoutKey(s.boundaryEditStart, id),
              boundaryEditIds: s.boundaryEditIds.filter((x) => x !== id),
              pendingBoundaryDetectionIds: s.pendingBoundaryDetectionIds.filter(
                (x) => x !== id,
              ),
            }
          : {
              // Undoing a saved edit opens a new one (a recount is due).
              boundaryEditStart: openedEdit(s, current),
              boundaryEditIds: s.boundaryEditIds.includes(id)
                ? s.boundaryEditIds
                : [...s.boundaryEditIds, id],
              pendingBoundaryDetectionIds:
                s.pendingBoundaryDetectionIds.includes(id)
                  ? s.pendingBoundaryDetectionIds
                  : [...s.pendingBoundaryDetectionIds, id],
            }),
        detectionUpdateErrors: withoutKey(s.detectionUpdateErrors, id),
      }));
      await rescoreForBoundary(get, current, previous, "undo");
      await saveBoundaryDraft(get);
    },

    revertBoundaryToDefault: async (id) => {
      const current = get().dealerships.find((d) => d.id === id);
      const baseBoundary = current?.boundaryBeforeManualEdit;
      if (!current || !baseBoundary) return;

      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id
            ? {
                ...d,
                boundary: baseBoundary,
                boundaryBeforeManualEdit: undefined,
              }
            : d,
        ),
        boundaryHistory: { ...s.boundaryHistory, [id]: [] },
        boundaryEditStart: openedEdit(s, current),
        boundaryEditIds: s.boundaryEditIds.includes(id)
          ? s.boundaryEditIds
          : [...s.boundaryEditIds, id],
        pendingBoundaryDetectionIds: s.pendingBoundaryDetectionIds.includes(id)
          ? s.pendingBoundaryDetectionIds
          : [...s.pendingBoundaryDetectionIds, id],
        detectionUpdateErrors: withoutKey(s.detectionUpdateErrors, id),
      }));
      await rescoreForBoundary(get, current, baseBoundary, "revert");
      await saveBoundaryDraft(get);
    },
  };
}
