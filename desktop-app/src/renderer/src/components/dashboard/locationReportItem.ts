import type { TFunction } from "i18next";
import type { AnalyzedDealership, RiskParameters } from "@shared/types";
import { buildAttention } from "./detail/attention";

/**
 * What the renderer adds to a site report: the open review points in the UI
 * language. The sources and limitations are translated by the main process
 * (`shared/provenance-text.ts`). Used by the batch export of the location
 * list.
 */

/** The renderer part of one site report request. */
export function locationReportItem(
  t: TFunction,
  d: AnalyzedDealership,
  dealerships: AnalyzedDealership[],
  parameters: RiskParameters,
): {
  dealership: AnalyzedDealership;
  reviewNotes: string[];
} {
  const noop = (): void => undefined;
  return {
    dealership: d,
    reviewNotes: buildAttention(t, d, dealerships, parameters, noop, noop)
      .map((item) => item.title.slice(0, 300))
      .slice(0, 12),
  };
}
