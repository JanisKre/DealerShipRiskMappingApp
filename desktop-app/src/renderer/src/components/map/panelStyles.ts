/**
 * Shared look of a section's main action in the map layer panel: an outline
 * button across the panel, its icon beside a short label. Labels are kept
 * short instead of wrapping; a long one is cut, not broken over two lines.
 */
export const PANEL_ACTION_CLASS = "w-full justify-start overflow-hidden";

/** Small explanatory line under a panel action (why it is disabled, what to do). */
export const PANEL_HINT_CLASS =
  "mt-1.5 text-xs leading-snug text-muted-foreground";

/** One look for every select and input in the map panels. */
export const PANEL_CONTROL_CLASS = "h-8 w-full bg-background px-2.5 text-sm";

/** Field label inside the map panels. */
export const PANEL_LABEL_CLASS = "text-xs";
