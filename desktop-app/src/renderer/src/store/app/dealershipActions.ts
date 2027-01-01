import { attachVehicleTimeline } from "@shared/vehicle-timeline";
import { isUserWebsiteSource, normalizeWebsiteUrl } from "@shared/website";
import { scoreStoredSite } from "./recompute";
import { scoreAndCommit } from "./commit";
import { type AppState, type StoreSet } from "./types";
import { removedIds } from "./runtime";
import { withoutKey, withChange, withChanges } from "./helpers";
import { editHistory } from "@shared/renewal";
import { currentEditor } from "@renderer/lib/editorShortName";
import { clearAnswer, mergeAnswers } from "@shared/site-questions";
import { withCase } from "@shared/dealer-case";
import { sameHandCounts } from "@shared/review-signals";
import { hailTermsChanged } from "@shared/risk-math";
import type { AnalyzedDealership, DealershipChange } from "@shared/types";

/**
 * How long after a review decision a changed reason still belongs to that
 * decision's history entry (the reason field saves on blur, after the
 * status click). A later change of the reason gets an entry of its own.
 */
export const REVIEW_REASON_MERGE_MS = 15 * 60 * 1000;

/**
 * A decision just made without a short name gets the one entered right after
 * it, in the record and in its history entry. Never one that already names
 * someone, and never an older decision, which may be somebody else's.
 */
function withLateEditor(
  d: AnalyzedDealership,
  editor: string | undefined,
  now: string,
): AnalyzedDealership {
  const review = d.review;
  if (
    !editor ||
    !review ||
    review.editor ||
    Date.parse(now) - Date.parse(review.at) > REVIEW_REASON_MERGE_MS
  )
    return d;
  return {
    ...d,
    review: { ...review, editor },
    history: d.history?.map((h) =>
      h.kind === "reviewStatusChanged" && h.at === review.at && !h.editor
        ? { ...h, editor }
        : h,
    ),
  };
}

/** Single locations: metadata, notes, website, vehicle counts, removal. */
export function dealershipActions(
  set: StoreSet,
  get: () => AppState,
): Pick<
  AppState,
  | "upsertDealership"
  | "updateDealershipMeta"
  | "updateDealershipValues"
  | "updateDealershipNotes"
  | "setReviewDecision"
  | "setBoundaryPeriods"
  | "setSiteAnswer"
  | "saveDealerCases"
  | "recordSiteAnswers"
  | "setAiCommentary"
  | "recordHandCounts"
  | "updateDealershipWebsite"
  | "setInsuredForDealerships"
  | "updateManualVehicleCount"
  | "saveManualVehicleDetection"
  | "refreshStockRange"
  | "removeDealership"
  | "removeDealerships"
> {
  return {
    upsertDealership: (d) =>
      set((s) => {
        const idx = s.dealerships.findIndex((x) => x.id === d.id);
        const analysisErrors = d.risk
          ? withoutKey(s.analysisErrors, d.id)
          : s.analysisErrors;
        if (idx === -1)
          return { dealerships: [...s.dealerships, d], analysisErrors };
        const copy = [...s.dealerships];
        copy[idx] = d;
        return { dealerships: copy, analysisErrors };
      }),

    updateDealershipMeta: (id, patch) => {
      set((s) => {
        const copy = s.dealerships.map((d) => {
          if (d.id !== id) return d;
          // Limit, deductible, group, … go into the history old → new.
          const next = withChanges({ ...d, ...patch }, editHistory(d, patch));
          return patch.insured !== undefined &&
            Boolean(patch.insured) !== Boolean(d.insured)
            ? withChange(next, {
                kind: "businessTypeChanged",
                value: patch.insured ? "existing" : "new",
              })
            : next;
        });
        return { dealerships: copy };
      });
      // A hail model with loss scatter gives the EAL for the deductible and
      // the maximum indemnity: a change of either is scored again. A failed
      // rescore keeps the old result, which then counts as outdated.
      const site = get().dealerships.find((d) => d.id === id);
      if (site && hailTermsChanged(site))
        void scoreAndCommit(get, id, (latest) =>
          hailTermsChanged(latest) ? {} : null,
        )
          .then(() => get().saveSession())
          .catch((err: unknown) =>
            console.error(`Rescoring after new terms failed (${id}):`, err),
          );
    },

    updateDealershipValues: async (id, patch) => {
      const current = get().dealerships.find((d) => d.id === id);
      if (!current) return;
      // The values are stored at once; the rescore follows on the newest
      // stored site, so a later edit (or a recount) is never overwritten by
      // this one's older answer (DEV-6).
      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id
            ? withChanges({ ...d, ...patch }, editHistory(d, patch))
            : d,
        ),
      }));
      // Exposure (declared value or count × vehicle value) and the severity
      // cap depend on both values: an analysed location is rescored. A
      // failed rescore keeps the old risk; its parameter id no longer
      // matches a changed vehicle value, so it shows as stale.
      if (current.risk) {
        try {
          await scoreAndCommit(get, id, (latest) => (latest.risk ? {} : null));
        } catch (err) {
          console.error(`Rescoring after a value change failed (${id}):`, err);
        }
      }
      await get().saveSession();
    },

    setReviewDecision: async (ids, status, reason) => {
      const idSet = new Set(ids);
      const text = reason?.trim() ? reason.trim() : undefined;
      const at = new Date().toISOString();
      const editor = currentEditor();
      set((s) => ({
        dealerships: s.dealerships.map((d) => {
          if (!idSet.has(d.id)) return d;
          if (d.review?.status === status && d.review.reason === text)
            return withLateEditor(d, editor, at);
          const next = {
            ...d,
            review: {
              status,
              ...(text ? { reason: text } : {}),
              ...(editor ? { editor } : {}),
              at,
            },
          };
          const entry: Omit<DealershipChange, "at"> = {
            kind: "reviewStatusChanged",
            value: status,
            ...(text ? { reason: text } : {}),
          };
          // A reason typed right after the decision completes its entry
          // instead of logging the same decision a second time.
          const history = d.history ?? [];
          const last = history.at(-1);
          if (
            d.review?.status === status &&
            last?.kind === "reviewStatusChanged" &&
            last.value === status &&
            last.editor === editor &&
            Date.parse(at) - Date.parse(last.at) <= REVIEW_REASON_MERGE_MS
          ) {
            return {
              ...next,
              history: [
                ...history.slice(0, -1),
                { ...entry, at, ...(editor ? { editor } : {}) },
              ],
            };
          }
          return withChange(next, entry, at);
        }),
      }));
      await get().saveSession();
    },

    setSiteAnswer: async (id, question, value, source) => {
      const current = get().dealerships.find((d) => d.id === id);
      if (!current) return;
      const siteAnswers =
        value == null
          ? clearAnswer(current.siteAnswers, question, source)
          : mergeAnswers(current.siteAnswers, [
              { question, value, source, at: new Date().toISOString() },
            ]);
      const before = current.siteAnswers?.find(
        (a) => a.question === question && a.source === source,
      )?.value;
      const after = value ?? undefined;
      set((s) => ({
        dealerships: s.dealerships.map((d) => {
          if (d.id !== id) return d;
          const next = {
            ...d,
            siteAnswers: siteAnswers.length ? siteAnswers : undefined,
          };
          return before === after
            ? next
            : withChange(next, {
                kind: "siteAnswerChanged",
                value: question,
                answerSource: source,
                ...(before != null ? { before } : {}),
                ...(after != null ? { after } : {}),
              });
        }),
      }));
      await get().saveSession();
    },

    saveDealerCases: async (entries) => {
      if (entries.length === 0) return;
      set((s) => ({
        dealerships: s.dealerships.map((d) => {
          const own = entries.filter((e) => e.siteId === d.id);
          if (own.length === 0) return d;
          return {
            ...d,
            dealerCases: own.reduce(
              (cases, e) => withCase(cases, e.dealerCase),
              d.dealerCases ?? [],
            ),
          };
        }),
      }));
      await get().saveSession();
    },

    recordSiteAnswers: async (id, answers) => {
      if (answers.length === 0) return;
      // A location deleted while the model looked at it stays deleted.
      if (!get().dealerships.some((d) => d.id === id)) return;
      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id
            ? { ...d, siteAnswers: mergeAnswers(d.siteAnswers, answers) }
            : d,
        ),
      }));
      await get().saveSession();
    },

    recordHandCounts: async (id, counts) => {
      const current = get().dealerships.find((d) => d.id === id);
      if (!current || sameHandCounts(current.handCounts, counts)) return;
      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id
            ? { ...d, handCounts: counts.length > 0 ? counts : undefined }
            : d,
        ),
      }));
      await get().saveSession();
    },

    setAiCommentary: async (id, commentary) => {
      // A location deleted while the memo was written stays deleted.
      if (!get().dealerships.some((d) => d.id === id)) return;
      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id ? { ...d, aiCommentary: commentary ?? undefined } : d,
        ),
      }));
      await get().saveSession();
    },

    updateDealershipNotes: async (id, notes) => {
      const current = get().dealerships.find((d) => d.id === id);
      if (!current) return;
      const next = notes.trim() === "" ? undefined : notes;
      if (next === current.notes) return;
      const notesUpdatedAt =
        next === undefined ? undefined : new Date().toISOString();
      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id ? { ...d, notes: next, notesUpdatedAt } : d,
        ),
      }));
      await get().saveSession();
    },

    setBoundaryPeriods: async (id, periods) => {
      if (!get().dealerships.some((d) => d.id === id)) return;
      const sorted = [...periods].sort((a, b) =>
        a.until.localeCompare(b.until),
      );
      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id
            ? {
                ...d,
                boundaryPeriods: sorted.length > 0 ? sorted : undefined,
              }
            : d,
        ),
      }));
      await get().saveSession();
    },

    updateDealershipWebsite: async (id, website, source) => {
      const current = get().dealerships.find((d) => d.id === id);
      if (!current) return false;
      const next = website === null ? undefined : normalizeWebsiteUrl(website);
      if (website !== null && !next) return false;
      // A typed or imported link is never replaced by an automatic lookup.
      if (source === "osm" && isUserWebsiteSource(current.websiteSource))
        return true;
      const websiteSource = next ? source : undefined;
      if (next === current.website && websiteSource === current.websiteSource)
        return true;
      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id ? { ...d, website: next, websiteSource } : d,
        ),
      }));
      await get().saveSession();
      return true;
    },

    setInsuredForDealerships: (ids, insured) =>
      set((s) => {
        const idSet = new Set(ids);
        return {
          dealerships: s.dealerships.map((d) =>
            idSet.has(d.id) && Boolean(d.insured) !== insured
              ? withChange(
                  { ...d, insured },
                  {
                    kind: "businessTypeChanged",
                    value: insured ? "existing" : "new",
                  },
                )
              : d,
          ),
        };
      }),

    updateManualVehicleCount: async (id, count) => {
      if (count != null && (!Number.isInteger(count) || count < 0)) return;
      const current = get().dealerships.find((d) => d.id === id);
      if (!current?.detection) return;
      // Built on the newest stored detection: a recount that finishes
      // while this scores is kept, with this manual count on top (DEV-6).
      const outcome = await scoreAndCommit(
        get,
        id,
        (latest) =>
          latest.detection
            ? {
                detection: {
                  ...latest.detection,
                  ...(count == null
                    ? {
                        manualVehicleCount: undefined,
                        manualVehiclePoints: undefined,
                        manualVehicleRemovedPoints: undefined,
                      }
                    : { manualVehicleCount: count }),
                },
              }
            : null,
        (site, before) =>
          withChange(site, {
            kind: "vehicleCountChanged",
            from:
              before.detection!.manualVehicleCount ??
              before.detection!.vehicleCount,
            ...(count != null ? { to: count } : {}),
          }),
      );
      if (outcome.status === "committed") await get().saveSession();
    },

    saveManualVehicleDetection: async (id, count, points, removedPoints) => {
      if (!Number.isInteger(count) || count < 0) return;
      const current = get().dealerships.find((d) => d.id === id);
      if (!current?.detection) return;
      // Built on the newest stored detection (see updateManualVehicleCount).
      const outcome = await scoreAndCommit(
        get,
        id,
        (latest) =>
          latest.detection
            ? {
                detection: {
                  ...latest.detection,
                  manualVehicleCount: count,
                  manualVehiclePoints: points.length > 0 ? points : undefined,
                  manualVehicleRemovedPoints:
                    removedPoints.length > 0 ? removedPoints : undefined,
                },
              }
            : null,
        (site, before) =>
          withChange(site, {
            kind: "vehiclesReviewed",
            from: before.detection!.vehicleCount,
            to: count,
          }),
      );
      if (outcome.status === "committed") await get().saveSession();
    },

    refreshStockRange: async (id) => {
      const current = get().dealerships.find((d) => d.id === id);
      const sessionId = get().sessionId;
      if (!current?.detection || !sessionId) return;
      const timeline = await window.api.stockRangeFromSeries({
        sessionId,
        siteId: id,
        boundary: current.boundary,
      });
      if (!timeline) return;
      const latest = get().dealerships.find((d) => d.id === id);
      if (!latest?.detection) return;
      const detection = attachVehicleTimeline(latest.detection, timeline);
      // The risk carries the stock range; a failed rescore keeps the counts.
      let risk = latest.risk;
      try {
        risk = await scoreStoredSite(latest, get().parameters, { detection });
      } catch (err) {
        console.error(`Rescoring after the stock count failed (${id}):`, err);
      }
      const after = get().dealerships.find((d) => d.id === id);
      if (!after?.detection) return;
      // A re-detection meanwhile replaced the counts this range belongs to.
      if (after.detection !== latest.detection) return;
      get().upsertDealership({ ...after, detection, risk });
      await get().saveSession();
    },

    removeDealership: (id) => get().removeDealerships([id]),

    removeDealerships: (ids) =>
      set((s) => {
        const idSet = new Set(ids);
        // A running analysis of a removed location must not bring it back.
        for (const id of ids) removedIds.add(id);
        return {
          dealerships: s.dealerships.filter((d) => !idSet.has(d.id)),
          pendingAnalysis: s.pendingAnalysis.filter((p) => !idSet.has(p.id)),
          selectedId:
            s.selectedId && idSet.has(s.selectedId) ? null : s.selectedId,
          analysisErrors: Object.fromEntries(
            Object.entries(s.analysisErrors).filter(([id]) => !idSet.has(id)),
          ),
          failedInputs: Object.fromEntries(
            Object.entries(s.failedInputs).filter(([id]) => !idSet.has(id)),
          ),
        };
      }),
  };
}
