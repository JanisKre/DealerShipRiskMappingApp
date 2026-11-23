import { describe, expect, it } from "vitest";
import {
  INITIAL_CURSOR,
  SUGGESTION_PAGE,
  moveSuggestionCursor,
  showMoreSuggestions,
} from "./suggestionCursor";

describe("moveSuggestionCursor", () => {
  it("walks down the shown suggestions", () => {
    expect(moveSuggestionCursor(INITIAL_CURSOR, 20, 1)).toEqual({
      active: 1,
      visible: SUGGESTION_PAGE,
    });
  });

  it("opens the next page when moving past the last shown suggestion", () => {
    const last = { active: SUGGESTION_PAGE - 1, visible: SUGGESTION_PAGE };
    expect(moveSuggestionCursor(last, 20, 1)).toEqual({
      active: SUGGESTION_PAGE,
      visible: 2 * SUGGESTION_PAGE,
    });
  });

  it("wraps around at the end of all suggestions", () => {
    expect(moveSuggestionCursor({ active: 4, visible: 8 }, 5, 1)).toEqual({
      active: 0,
      visible: 8,
    });
  });

  it("wraps from the first to the last shown suggestion when moving up", () => {
    expect(moveSuggestionCursor(INITIAL_CURSOR, 20, -1).active).toBe(
      SUGGESTION_PAGE - 1,
    );
    expect(moveSuggestionCursor(INITIAL_CURSOR, 3, -1).active).toBe(2);
  });

  it("leaves an empty list alone", () => {
    expect(moveSuggestionCursor(INITIAL_CURSOR, 0, 1)).toBe(INITIAL_CURSOR);
  });
});

describe("showMoreSuggestions", () => {
  it("adds a page and keeps the highlight", () => {
    expect(showMoreSuggestions({ active: 3, visible: 8 })).toEqual({
      active: 3,
      visible: 16,
    });
  });
});
