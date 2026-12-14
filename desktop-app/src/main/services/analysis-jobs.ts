import { AnalyzedDealershipSchema } from "@shared/types";
import { analyzeDealership } from "./analyze.service";
import { AnalysisJobQueue } from "./analysis-queue.service";
import { prefetchContextImagery } from "./tiles.service";

/**
 * The app's one batch-analysis queue (analysis-queue.service.ts), bound to
 * the real analysis. Results are checked against the IPC schema before
 * they are pushed, so a malformed result fails its site instead of the
 * whole event.
 */
export const analysisJobs = new AnalysisJobQueue({
  analyze: (input, parameters, signal) =>
    analyzeDealership(input, parameters, signal),
  prefetch: (lat, lon) => prefetchContextImagery(lat, lon),
  validate: (result) => AnalyzedDealershipSchema.parse(result),
});
