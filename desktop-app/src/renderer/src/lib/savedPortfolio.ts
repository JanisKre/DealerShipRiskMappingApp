import { useAppStore } from "@renderer/store/appStore";

/**
 * The id of the open portfolio as saved: exports read the stored portfolio
 * in the main process (no session travels over IPC), so pending changes
 * are saved first. Throws when saving fails, so the export says so.
 */
export async function savedPortfolioId(): Promise<string> {
  await useAppStore.getState().saveSessionIfChanged();
  const id = useAppStore.getState().sessionId;
  if (!id) throw new Error("The portfolio could not be saved.");
  return id;
}
