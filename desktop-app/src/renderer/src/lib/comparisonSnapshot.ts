import type { TFunction } from "i18next";
import { useAppStore } from "@renderer/store/appStore";
import { formatDateTime } from "./format";
import { portfolioName } from "./portfolioName";

/**
 * Saves a copy of the active portfolio under a new id ("… – Stand 13.11.,
 * 18:30") without switching to it: the comparison point for later changes.
 * Autosave keeps overwriting the active portfolio, so it can't be one.
 * Taken by hand ("Save state") and before every renewal, which overwrites
 * last year's contract data.
 */
export async function saveComparisonSnapshot(
  t: TFunction,
): Promise<{ id: string; name: string }> {
  const id = crypto.randomUUID();
  // A portfolio never saved has no id yet, and the state must name the
  // portfolio it was taken from.
  if (useAppStore.getState().sessionId == null)
    await useAppStore.getState().saveSession();
  const session = useAppStore.getState().currentSession();
  const name = t("ui.snapshotName", {
    name: portfolioName(session.name, t),
    date: formatDateTime(new Date()),
  });
  await window.api.saveSession({
    ...session,
    id,
    name,
    // Nothing to resume, decide or undo in a snapshot.
    runs: undefined,
    proposals: undefined,
    pendingAnalysis: undefined,
    boundaryEdits: undefined,
    // Marks it as a saved state of the active portfolio: it is listed under
    // "Gespeicherte Stände" and never opened at start-up (UW-09).
    snapshotOf: session.snapshotOf ?? session.id,
  });
  return { id, name };
}
