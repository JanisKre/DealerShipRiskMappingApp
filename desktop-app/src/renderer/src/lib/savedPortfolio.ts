import i18n from "@renderer/i18n";
import { useAppStore } from "@renderer/store/appStore";
import { parametersSettled } from "@renderer/store/app/runtime";

/**
 * How long an export waits for a running parameter rescore before it
 * refuses (a rescore of a few thousand sites takes seconds).
 */
export const EXPORT_RESCORE_WAIT_MS = 30_000;

/**
 * The id of the open portfolio as saved: exports read the stored portfolio
 * in the main process (no session travels over IPC), so pending changes
 * are saved first. Throws when saving fails, so the export says so.
 *
 * A parameter rescore in flight is awaited first, as on closing the window:
 * saving then would store, and export, the new parameters next to the
 * EALs of the old ones (DEV-7). If it does not finish in time the export
 * is refused with a message instead.
 */
export async function savedPortfolioId(): Promise<string> {
  await parametersSettled(useAppStore, EXPORT_RESCORE_WAIT_MS);
  if (useAppStore.getState().parametersUpdating)
    throw new Error(i18n.t("ui.exportWhileRecalculating"));
  await useAppStore.getState().saveSessionIfChanged();
  const id = useAppStore.getState().sessionId;
  if (!id) throw new Error("The portfolio could not be saved.");
  return id;
}
