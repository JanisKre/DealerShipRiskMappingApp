import { AnalyzedDealershipSchema } from "@shared/types";
import { keepCorrections } from "@shared/reanalysis";
import { analyzeDealership, recountVehicles } from "./analyze.service";
import { AnalysisJobQueue } from "./analysis-queue.service";
import { withAbortSignal } from "./job-signal";
import { mainScoreDeps } from "./recompute.service";
import { prefetchContextImagery } from "../imagery/tiles.service";

/**
 * The app's one batch-analysis queue (analysis-queue.service.ts), bound to
 * the real analysis. Results are checked against the IPC schema before
 * they are pushed, so a malformed result fails its site instead of the
 * whole event. A re-analysis counts and scores on the kept corrections
 * with the main process's recount and score, under the job's signal.
 */
export const analysisJobs = new AnalysisJobQueue({
  analyze: (input, parameters, signal, sessionId) =>
    analyzeDealership(input, parameters, signal, sessionId),
  prefetch: (lat, lon) => prefetchContextImagery(lat, lon),
  validate: (result) => AnalyzedDealershipSchema.parse(result),
  keep: (result, keep, parameters, signal) =>
    withAbortSignal(signal, () =>
      keepCorrections(result, keep, parameters, {
        ...mainScoreDeps,
        recount: (site, boundary, recountParameters) =>
          recountVehicles(
            site.lat,
            site.lon,
            boundary,
            recountParameters,
            undefined,
            site.detection?.capture,
          ),
      }),
    ),
});
