import { editDistance } from "@shared/edit-distance";
import { foldText } from "@shared/name-normalize";

/**
 * One search rule for the portfolio's own locations: the map's location
 * list, the dashboard table and the Cmd/Ctrl+K palette. Before, each had its
 * own: the list needed the query as one unbroken piece of text ("Müller
 * Dresden" did not find "Autohaus Müller, … Dresden"), the table folded "ü"
 * to "u" only, and neither looked at group, sales partner, sub-portfolio or
 * notes.
 *
 * Every word of the query must occur somewhere. Where it occurs sets the
 * score: in the name before the address before the portfolio fields before
 * the notes, and at the start of a word before inside one. Words of five
 * letters or more forgive one slip in name and address (two from eight),
 * like the place search. Figures are only found where they are written
 * (postcode, house number), never in the vehicle count or a sum.
 *
 * Notes stay on this machine: the search runs in the renderer.
 */

export interface SearchableLocation {
  name: string;
  address?: string;
  group?: string;
  salesPartner?: string;
  subPortfolio?: string;
  notes?: string;
}

export type LocationSearchField =
  "name" | "address" | "group" | "salesPartner" | "subPortfolio" | "notes";

export interface LocationSearchMatch {
  /** Higher is better; only meaningful between matches of one query. */
  score: number;
  /** The least obvious field a query word was found in (why the row is listed). */
  field: LocationSearchField;
}

const FIELDS: ReadonlyArray<{
  field: LocationSearchField;
  weight: number;
  typos: boolean;
}> = [
  { field: "name", weight: 1, typos: true },
  { field: "address", weight: 0.7, typos: true },
  { field: "group", weight: 0.55, typos: false },
  { field: "salesPartner", weight: 0.55, typos: false },
  { field: "subPortfolio", weight: 0.55, typos: false },
  { field: "notes", weight: 0.35, typos: false },
];

/** At the start of a word, inside one, a likely typo. */
const WORD_START = 1;
const INSIDE_WORD = 0.75;
const TYPO = 0.6;
/** The query is how the name starts ("Autohaus Mü" → "Autohaus Müller"). */
const NAME_PREFIX_BONUS = 0.5;
const TYPO_MIN_LENGTH = 5;
/** Shorter words would match half of every note. */
const NOTES_MIN_LENGTH = 3;

/** "Müller" → "mueller", "Straße"/"Strasse" → "str". */
function folded(text: string): string {
  return foldText(text).replace(/strasse/gu, "str");
}

/** "Müller" → "muller": the other common way to type an umlaut. */
function plain(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ß/gu, "ss")
    .replace(/strasse/gu, "str");
}

function words(text: string): string[] {
  return text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

interface FieldKey {
  /** Words joined by single spaces, with a leading space ( " autohaus mueller"). */
  keys: string[];
  words: string[];
}

function fieldKey(text: string): FieldKey {
  const foldedWords = words(folded(text));
  return {
    keys: [` ${foldedWords.join(" ")}`, ` ${words(plain(text)).join(" ")}`],
    words: foldedWords,
  };
}

interface QueryWord {
  variants: string[];
  length: number;
}

function queryWords(query: string): QueryWord[] {
  // Each typed word on its own: "Augsburger Str. 12" is three words.
  return words(folded(query)).map((word, index) => {
    const typed = words(plain(query))[index];
    return {
      variants: typed && typed !== word ? [word, typed] : [word],
      length: word.length,
    };
  });
}

function wordQuality(word: QueryWord, key: FieldKey, typos: boolean): number {
  let best = 0;
  for (const variant of word.variants) {
    for (const haystack of key.keys) {
      let index = haystack.indexOf(variant);
      while (index >= 0) {
        if (haystack[index - 1] === " ") return WORD_START;
        // A single letter or digit only counts at the start of a word.
        if (variant.length > 1) best = INSIDE_WORD;
        index = haystack.indexOf(variant, index + 1);
      }
    }
  }
  if (best > 0 || !typos || word.length < TYPO_MIN_LENGTH) return best;
  const target = word.variants[0];
  const max = word.length >= 8 ? 2 : 1;
  const typo = key.words.some(
    (candidate) =>
      editDistance(target, candidate, max) <= max ||
      editDistance(target, candidate.slice(0, target.length), max) <= max,
  );
  return typo ? TYPO : 0;
}

/**
 * How well `location` matches `query`, or null when a word of the query is
 * nowhere in it. An empty query matches everything with score 0.
 */
export function matchLocation(
  location: SearchableLocation,
  query: string,
): LocationSearchMatch | null {
  const wanted = queryWords(query);
  if (wanted.length === 0) return { score: 0, field: "name" };
  const keys = new Map<LocationSearchField, FieldKey>();
  for (const { field } of FIELDS) {
    const text = location[field];
    if (text?.trim()) keys.set(field, fieldKey(text));
  }
  let total = 0;
  let weakest = 0;
  for (const word of wanted) {
    let best = 0;
    let bestField = 0;
    FIELDS.forEach(({ field, weight, typos }, index) => {
      const key = keys.get(field);
      if (!key) return;
      if (field === "notes" && word.length < NOTES_MIN_LENGTH) return;
      const quality = weight * wordQuality(word, key, typos);
      if (quality > best) {
        best = quality;
        bestField = index;
      }
    });
    if (best === 0) return null;
    total += best;
    weakest = Math.max(weakest, bestField);
  }
  const name = keys.get("name");
  const phrase = ` ${wanted.map((word) => word.variants[0]).join(" ")}`;
  const prefix = name?.keys.some((key) => key.startsWith(phrase)) ?? false;
  return {
    score: total / wanted.length + (prefix ? NAME_PREFIX_BONUS : 0),
    field: FIELDS[weakest].field,
  };
}

/** True when every word of `query` is somewhere in the location. */
export function matchesLocation(
  location: SearchableLocation,
  query: string,
): boolean {
  return matchLocation(location, query) != null;
}

/**
 * The matches of `query`, best first; equal scores keep the given order (the
 * list's chosen sort). Without a query the list comes back as it is.
 */
export function searchLocations<T extends SearchableLocation>(
  locations: readonly T[],
  query: string,
): T[] {
  if (queryWords(query).length === 0) return [...locations];
  return locations
    .map((location, order) => ({
      location,
      order,
      match: matchLocation(location, query),
    }))
    .filter(
      (entry): entry is typeof entry & { match: LocationSearchMatch } =>
        entry.match != null,
    )
    .sort((a, b) => b.match.score - a.match.score || a.order - b.order)
    .map(({ location }) => location);
}

const SNIPPET_LENGTH = 70;

/**
 * A short piece of `text` from the first query word found in it, to show
 * why a location is listed ("…Carports über dem Neuwagenlager…").
 */
export function matchSnippet(text: string, query: string): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  // Same length as `flat` for Latin text: accents are dropped, not expanded.
  const comparable = flat.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const at = words(plain(query))
    .map((word) => comparable.indexOf(word))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  if (at == null || flat.length <= SNIPPET_LENGTH) {
    return flat.length > SNIPPET_LENGTH
      ? `${flat.slice(0, SNIPPET_LENGTH - 1).trimEnd()}…`
      : flat;
  }
  // Start at the word found: in the 300 px dock the hint shows little more
  // than a line, and the word is why the row is listed.
  const start = flat.lastIndexOf(" ", at) + 1;
  const end = Math.min(flat.length, start + SNIPPET_LENGTH);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end).trim()}${end < flat.length ? "…" : ""}`;
}
