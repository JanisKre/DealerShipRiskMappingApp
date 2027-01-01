import {
  DEFAULT_RISK_PARAMETERS,
  normalizeRiskParameters,
  sessionParameters,
} from "@shared/parameters";
import { appendParameterLog, parameterLogEntry } from "@shared/parameter-log";
import { currentEditor } from "@renderer/lib/editorShortName";
import { boundaryNeedsReview } from "@shared/boundary-review";
import { withCalibrationFollowingEdit } from "@shared/risk-math";
import { type AppState, type StoreSet } from "./types";
import {
  portfolioGeneration,
  rescoreSites,
  sameScoringInputs,
} from "./runtime";
import { analysisJobParametersChanged } from "./analysisJob";

/**
 * Counts parameter changes. A rescore that answers after a newer change
 * started is dropped: its risks were computed with the older values, and
 * the newer change rescores (and saves) everything itself.
 */
let parameterChangeCounter = 0;

/** Risk parameters: set, change (with rescoring) and reset. */
export function parameterActions(
  set: StoreSet,
  get: () => AppState,
): Pick<AppState, "setParameters" | "updateParameters" | "resetParameters"> {
  return {
    setParameters: (parameters, stored) =>
      set({
        parameters: stored
          ? sessionParameters({
              parameters,
              parametersRevision: stored.revision,
            })
          : normalizeRiskParameters(parameters, { keepRetiredDefaults: true }),
        // Loading a portfolio brings its log; other callers leave it alone.
        ...(stored ? { parameterLog: stored.log ?? [] } : {}),
      }),

    updateParameters: async (patch) => {
      // A value typed now is a choice: 100 m for the circle radius must not
      // jump back to the retuned default because it once was the default.
      // A change to calibrated λ, p or S makes them own values again (AK-3).
      const parameters = normalizeRiskParameters(
        {
          ...get().parameters,
          ...withCalibrationFollowingEdit(get().parameters, patch),
        },
        { keepRetiredDefaults: true },
      );
      // Portfolio-level change log: who changed which parameter, old → new.
      const entry = parameterLogEntry(
        get().parameters,
        parameters,
        currentEditor(),
      );
      set((s) => ({
        parameters,
        parametersUpdating: true,
        ...(entry
          ? { parameterLog: appendParameterLog(s.parameterLog, entry) }
          : {}),
      }));
      // Sites a running batch has not started yet use the new values.
      analysisJobParametersChanged(parameters);
      const generation = portfolioGeneration();
      const change = ++parameterChangeCounter;
      const superseded = (): boolean => change !== parameterChangeCounter;
      // Only analysed locations are rescored: a location without a
      // result has neither boundary nor count, and a risk made from
      // nothing would count it as analysed.
      const current = get().dealerships.filter(
        (d) => d.risk != null && d.lat != null && d.lon != null,
      );
      const scored = new Map(current.map((d) => [d.id, d]));
      // Sites left with a risk of the old parameters (KR-4): reported to
      // the caller instead of only logged; their `parametersId` marks them.
      let failed = 0;
      try {
        // One call for the whole portfolio, without boxes or outlines.
        const { risks, errors } = await rescoreSites(current, parameters);
        // Another portfolio was opened meanwhile: it has its own parameters.
        if (generation !== portfolioGeneration() || superseded())
          return { failed: 0 };
        // A failed site whose inputs changed meanwhile was rescored by
        // that change; the others keep the old parameters' risk. Read
        // before the review flags below replace boundary objects.
        const now = new Map(get().dealerships.map((d) => [d.id, d]));
        failed = [...errors.keys()].filter((id) => {
          const before = scored.get(id);
          const site = now.get(id);
          return before && site && sameScoringInputs(before, site);
        }).length;
        set((s) => ({
          dealerships: s.dealerships.map((d) => {
            const reviewRequired = d.boundary
              ? boundaryNeedsReview(d.boundary, parameters)
              : undefined;
            // An unchanged flag keeps the boundary object (and the site,
            // when it was not rescored), so the save sends only changes.
            const boundary =
              d.boundary && d.boundary.reviewRequired !== reviewRequired
                ? { ...d.boundary, reviewRequired }
                : d.boundary;
            const before = scored.get(d.id);
            const scoredRisk = risks.get(d.id);
            const risk =
              before && sameScoringInputs(before, d, scoredRisk)
                ? scoredRisk
                : undefined;
            if (!risk && boundary === d.boundary) return d;
            return risk ? { ...d, boundary, risk } : { ...d, boundary };
          }),
        }));
      } catch (err) {
        console.error("Parameter recalculation failed:", err);
        if (generation === portfolioGeneration() && !superseded())
          failed = current.length;
      } finally {
        if (generation === portfolioGeneration() && !superseded()) {
          await get()
            .saveSession()
            .catch((err: unknown) => {
              console.error("Saving parameters failed:", err);
            });
        }
        if (!superseded()) set({ parametersUpdating: false });
      }
      return { failed };
    },

    resetParameters: () => get().updateParameters(DEFAULT_RISK_PARAMETERS),
  };
}
