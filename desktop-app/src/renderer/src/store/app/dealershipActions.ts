import { attachVehicleTimeline } from "@shared/vehicle-timeline";
import { isUserWebsiteSource, normalizeWebsiteUrl } from "@shared/website";
import { scoreStoredSite } from "./recompute";
import { type AppState, type StoreSet } from "./types";
import { removedIds } from "./runtime";
import { withoutKey, withChange, withChanges } from "./helpers";
import { editHistory } from "@shared/renewal";
import { currentEditor } from "@renderer/lib/editorShortName";
import { clearAnswer, mergeAnswers } from "@shared/site-questions";
import { sameHandCounts } from "@shared/review-signals";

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

    updateDealershipMeta: (id, patch) =>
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
      }),

    updateDealershipValues: async (id, patch) => {
      const current = get().dealerships.find((d) => d.id === id);
      if (!current) return;
      const next = { ...current, ...patch };
      // Exposure (declared value or count × vehicle value) and the severity
      // cap depend on both values: an analysed location is rescored.
      let risk = current.risk;
      if (risk) {
        try {
          risk = await scoreStoredSite(next, get().parameters);
        } catch (err) {
          console.error(`Rescoring after a value change failed (${id}):`, err);
        }
      }
      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id
            ? withChanges({ ...d, ...patch, risk }, editHistory(d, patch))
            : d,
        ),
      }));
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
          if (d.review?.status === status && d.review.reason === text) return d;
          return withChange(
            {
              ...d,
              review: {
                status,
                ...(text ? { reason: text } : {}),
                ...(editor ? { editor } : {}),
                at,
              },
            },
            {
              kind: "reviewStatusChanged",
              value: status,
              ...(text ? { reason: text } : {}),
            },
            at,
          );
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
      set((s) => ({
        dealerships: s.dealerships.map((d) =>
          d.id === id
            ? {
                ...d,
                siteAnswers: siteAnswers.length ? siteAnswers : undefined,
              }
            : d,
        ),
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
      const detection = {
        ...current.detection,
        ...(count == null
          ? {
              manualVehicleCount: undefined,
              manualVehiclePoints: undefined,
              manualVehicleRemovedPoints: undefined,
            }
          : { manualVehicleCount: count }),
      };
      const risk = await scoreStoredSite(current, get().parameters, {
        detection,
      });
      const latest = get().dealerships.find((d) => d.id === id);
      if (latest)
        get().upsertDealership(
          withChange(
            { ...latest, detection, risk },
            {
              kind: "vehicleCountChanged",
              from:
                current.detection.manualVehicleCount ??
                current.detection.vehicleCount,
              ...(count != null ? { to: count } : {}),
            },
          ),
        );
      await get().saveSession();
    },

    saveManualVehicleDetection: async (id, count, points, removedPoints) => {
      if (!Number.isInteger(count) || count < 0) return;
      const current = get().dealerships.find((d) => d.id === id);
      if (!current?.detection) return;
      const detection = {
        ...current.detection,
        manualVehicleCount: count,
        manualVehiclePoints: points.length > 0 ? points : undefined,
        manualVehicleRemovedPoints:
          removedPoints.length > 0 ? removedPoints : undefined,
      };
      const risk = await scoreStoredSite(current, get().parameters, {
        detection,
      });
      const latest = get().dealerships.find((d) => d.id === id);
      if (latest)
        get().upsertDealership(
          withChange(
            { ...latest, detection, risk },
            {
              kind: "vehiclesReviewed",
              from: current.detection.vehicleCount,
              to: count,
            },
          ),
        );
      await get().saveSession();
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
