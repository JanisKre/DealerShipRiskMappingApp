import {
  DEFAULT_RISK_PARAMETERS,
  normalizeRiskParameters,
  sessionParameters,
} from "@shared/parameters";
import { appendParameterLog, parameterLogEntry } from "@shared/parameter-log";
import { currentEditor } from "@renderer/lib/editorShortName";
import { boundaryNeedsReview } from "@shared/boundary-review";
import { type AppState, type StoreSet } from "./types";
import {
  portfolioGeneration,
  rescoreSites,
  sameScoringInputs,
} from "./runtime";
import { analysisJobParametersChanged } from "./analysisJob";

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
      const parameters = normalizeRiskParameters(
        { ...get().parameters, ...patch },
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
      try {
        // Only analysed locations are rescored: a location without a
        // result has neither boundary nor count, and a risk made from
        // nothing would count it as analysed.
        const current = get().dealerships.filter(
          (d) => d.risk != null && d.lat != null && d.lon != null,
        );
        // One call for the whole portfolio, without boxes or outlines.
        const { risks } = await rescoreSites(current, parameters);
        // Another portfolio was opened meanwhile: it has its own parameters.
        if (generation !== portfolioGeneration()) return;
        const scored = new Map(current.map((d) => [d.id, d]));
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
            const risk =
              before && sameScoringInputs(before, d)
                ? risks.get(d.id)
                : undefined;
            if (!risk && boundary === d.boundary) return d;
            return risk ? { ...d, boundary, risk } : { ...d, boundary };
          }),
        }));
      } catch (err) {
        console.error("Parameter recalculation failed:", err);
      } finally {
        if (generation === portfolioGeneration()) {
          await get()
            .saveSession()
            .catch((err: unknown) => {
              console.error("Saving parameters failed:", err);
            });
        }
        set({ parametersUpdating: false });
      }
    },

    resetParameters: async () => {
      await get().updateParameters(DEFAULT_RISK_PARAMETERS);
    },
  };
}
