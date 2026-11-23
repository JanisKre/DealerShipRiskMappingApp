/**
 * Paging and keyboard cursor of a place-suggestion list (the "add location"
 * field and the start-page omnibox). The search answers with up to 24
 * places; the list shows them a page at a time so the best ones stay in
 * view, and the arrow keys walk into the next page instead of stopping.
 */

/** Suggestions shown at first and per "show more". */
export const SUGGESTION_PAGE = 8;

export interface SuggestionCursor {
  /** Highlighted suggestion (Enter picks it). */
  active: number;
  /** How many suggestions the list shows. */
  visible: number;
}

export const INITIAL_CURSOR: SuggestionCursor = {
  active: 0,
  visible: SUGGESTION_PAGE,
};

/**
 * One arrow-key step. Down past the last shown suggestion opens the next
 * page; down on the very last one, and up on the first, wrap around within
 * what is shown.
 */
export function moveSuggestionCursor(
  cursor: SuggestionCursor,
  total: number,
  direction: 1 | -1,
): SuggestionCursor {
  if (total === 0) return cursor;
  const shown = Math.min(cursor.visible, total);
  const active = Math.min(cursor.active, shown - 1);
  if (direction === 1) {
    if (active + 1 < shown)
      return { visible: cursor.visible, active: active + 1 };
    if (shown < total)
      return { visible: shown + SUGGESTION_PAGE, active: active + 1 };
    return { visible: cursor.visible, active: 0 };
  }
  return {
    visible: cursor.visible,
    active: active > 0 ? active - 1 : shown - 1,
  };
}

/** "Show more": the next page, the highlight stays where it is. */
export function showMoreSuggestions(
  cursor: SuggestionCursor,
): SuggestionCursor {
  return { ...cursor, visible: cursor.visible + SUGGESTION_PAGE };
}
