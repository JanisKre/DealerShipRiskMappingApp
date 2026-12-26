import { useMemo } from "react";
import { portfolioWork, type PortfolioWork } from "@shared/readiness";
import { useAppStore } from "@renderer/store/appStore";

/**
 * How far the open portfolio is (shared/readiness.ts); null while an
 * analysis is still changing the results.
 */
export function usePortfolioWork(): PortfolioWork | null {
  const dealerships = useAppStore((s) => s.dealerships);
  const parameters = useAppStore((s) => s.parameters);
  const pendingAnalysis = useAppStore((s) => s.pendingAnalysis);
  const pendingErrors = useAppStore((s) => s.analysisErrors);
  const boundaryEditIds = useAppStore((s) => s.boundaryEditIds);
  const analyzing = useAppStore((s) => s.analyzing);
  return useMemo(
    () =>
      analyzing
        ? null
        : portfolioWork(
            {
              dealerships,
              pendingAnalysis,
              pendingErrors,
              boundaryEdits: Object.fromEntries(
                boundaryEditIds.map((id) => [id, { unsaved: true }]),
              ),
            },
            parameters,
          ),
    [
      analyzing,
      dealerships,
      parameters,
      pendingAnalysis,
      pendingErrors,
      boundaryEditIds,
    ],
  );
}
