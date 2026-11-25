import type { BoundaryResult } from "@shared/types";

/**
 * The location Ctrl+Z / ⌘Z steps back: the selected one when it has an undo
 * step, otherwise the most recently edited one that has.
 */
export function undoShortcutTarget(
  selectedId: string | null,
  boundaryEditIds: readonly string[],
  boundaryHistory: Readonly<Record<string, readonly BoundaryResult[]>>,
): string | null {
  const canUndo = (id: string): boolean =>
    (boundaryHistory[id]?.length ?? 0) > 0;
  if (selectedId && canUndo(selectedId)) return selectedId;
  return [...boundaryEditIds].reverse().find(canUndo) ?? null;
}

/**
 * The one unsaved boundary edit the map prompts for: the selected location
 * when it has one, otherwise the most recently edited. The other unsaved
 * edits are only counted, so the prompts do not pile up over the map;
 * `next` steps through them in the order they were edited, round the end.
 */
export function boundaryEditFocus(
  selectedId: string | null,
  boundaryEditIds: readonly string[],
): { id: string; others: number; next: string | null } | null {
  if (boundaryEditIds.length === 0) return null;
  const index =
    selectedId && boundaryEditIds.includes(selectedId)
      ? boundaryEditIds.indexOf(selectedId)
      : boundaryEditIds.length - 1;
  const others = boundaryEditIds.length - 1;
  return {
    id: boundaryEditIds[index],
    others,
    next:
      others > 0 ? boundaryEditIds[(index + 1) % boundaryEditIds.length] : null,
  };
}

/** Ctrl+Z (Windows/Linux) or ⌘Z (macOS), without Shift (that is redo). */
export function isUndoShortcut(
  e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">,
): boolean {
  return (
    (e.ctrlKey || e.metaKey) &&
    !e.shiftKey &&
    !e.altKey &&
    e.key.toLowerCase() === "z"
  );
}

/** Text fields keep their own undo. */
export function isTextEntry(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement))
    return false;
  return (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
  );
}
