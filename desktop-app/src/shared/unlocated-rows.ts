import { isAddressNotFound } from "./domain-errors";
import type { AnalyzedDealership, DealershipInput, Session } from "./types";

/**
 * Reported rows that are part of the portfolio file but of no figure in it:
 * queued inputs whose address was not found, whose analysis failed or that
 * were never analysed (`Session.pendingAnalysis`). Every report and the
 * dashboard name them with their sum insured, so nobody reads the sums as
 * the whole submission (UW-17).
 */

export type UnlocatedReason = "notFound" | "failed" | "waiting";

export interface UnlocatedRow {
  input: DealershipInput;
  reason: UnlocatedReason;
}

export function unlocatedRows(
  session: Pick<Session, "pendingAnalysis" | "pendingErrors"> & {
    dealerships: readonly Pick<AnalyzedDealership, "id">[];
  },
): UnlocatedRow[] {
  // A re-queued site stays in the portfolio with its result: not missing.
  const present = new Set(session.dealerships.map((d) => d.id));
  const rows = new Map<string, UnlocatedRow>();
  for (const input of session.pendingAnalysis ?? []) {
    if (present.has(input.id) || rows.has(input.id)) continue;
    const error = session.pendingErrors?.[input.id];
    rows.set(input.id, {
      input,
      reason: !error
        ? "waiting"
        : isAddressNotFound(error)
          ? "notFound"
          : "failed",
    });
  }
  return [...rows.values()];
}

/** Sum insured of the rows, and how many of them state one. */
export function unlocatedSumInsured(rows: readonly UnlocatedRow[]): {
  totalEur: number;
  withValue: number;
} {
  let totalEur = 0;
  let withValue = 0;
  for (const { input } of rows) {
    if (input.assetValue == null) continue;
    totalEur += input.assetValue;
    withValue += 1;
  }
  return { totalEur, withValue };
}
