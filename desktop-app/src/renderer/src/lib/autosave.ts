import { useAppStore } from "@renderer/store/appStore";

/**
 * A field edit was saved on its own: the header's "Autosaved · time" shows
 * it, as for portfolio edits. Autosaved edits get no toast; toasts are for
 * explicit actions (save a key, import, delete).
 */
export function markAutosaved(): void {
  useAppStore.setState({ lastSavedAt: new Date().toISOString() });
}
