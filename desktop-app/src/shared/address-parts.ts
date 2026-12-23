/**
 * Parts of a free-text German address that several matchers need. One
 * implementation, so geocoding, site membership and the import agree.
 */

/** Five-digit postcode, the last one before a place name if several. */
export function postcodeOf(address: string | undefined): string | undefined {
  if (!address) return undefined;
  const beforePlace = [
    ...address.matchAll(/(?:^|[\s,]|D-)(\d{5})\s+\p{L}/gu),
  ].at(-1);
  return beforePlace?.[1] ?? address.match(/\b\d{5}\b/)?.[0];
}

/** Longest house-number range that is written out ("92-100"). */
const MAX_NUMBER_RANGE = 40;

const ONE_NUMBER = String.raw`\d{1,4}\s*[a-z]?(?![a-z\d])`;
const NUMBER_JOIN = String.raw`\s*(?:[-–/+&]|u\.?|und|bis)\s*`;
/** A street with its house numbers at the end: "Hauptstr. 12a-c", "Weg 5 u. 7". */
const STREET_WITH_NUMBERS = new RegExp(
  `^(.*?)\\s*(${ONE_NUMBER}(?:${NUMBER_JOIN}(?:${ONE_NUMBER}|[a-z](?![a-z\\d])))*)$`,
  "i",
);
const FIRST_NUMBER = new RegExp(`^(\\D+?)\\s*(${ONE_NUMBER})`, "i");
/**
 * What may follow a house number: a unit, a half number ("12 1/2"), a part of
 * the town ("12 OT Leuben", "12 Gewerbegebiet Nord") or the kind of business.
 * Other words ("Autohaus 24 GmbH") may not.
 */
const UNIT_AFTER_NUMBER =
  /^\s*[-–/]?\s*(?:halle|haus|geb|tor|eingang|einfahrt|block|hof|hinter|rück|[eu]g\b|\d+\.?\s*og\b|1\/2|½|ot\b|ortsteil|gewerbe|industrie|autohaus|kfz)/i;
/** "B 38", "L 3111", "St 2580": the number belongs to the road. */
const ROAD_NUMBER = /(?:^|\s)(?:[ABKL]|St)\s?\d{1,4}\b/g;
const ENDS_IN_ROAD_LETTER = /(?:^|\s)(?:[ABKL]|St)$/;

/** "12a-c" → 12a, 12b, 12c; "92-100" → 92 … 100; "5+7" → 5, 7. */
function expandNumbers(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .split(/\s*([-–/+&]|u\.|\bu\b|und|bis)\s*/)
    .map((token) => token.replace(/\s+/g, ""));
  const numbers: string[] = [];
  const add = (value: string): void => {
    if (!numbers.includes(value)) numbers.push(value);
  };
  let previous: { number: number; letter: string } | null = null;
  for (let i = 0; i < tokens.length; i += 2) {
    const range = i > 0 && ["-", "–", "bis"].includes(tokens[i - 1]);
    const letter: string | undefined = /^[a-z]$/.exec(tokens[i])?.[0];
    if (letter) {
      if (!previous) continue;
      const from: number = previous.letter.charCodeAt(0);
      const to = letter.charCodeAt(0);
      if (range && previous.letter && to > from) {
        for (let code = from + 1; code <= to; code += 1)
          add(`${previous.number}${String.fromCharCode(code)}`);
      } else add(`${previous.number}${letter}`);
      continue;
    }
    const match = /^(\d{1,4})([a-z]?)$/.exec(tokens[i]);
    if (!match) continue;
    const number = Number(match[1]);
    if (
      range &&
      previous &&
      number > previous.number &&
      number - previous.number <= MAX_NUMBER_RANGE
    ) {
      for (let n = previous.number + 1; n < number; n += 1) add(String(n));
      if (match[2]) add(String(number));
      if (previous.letter) add(String(previous.number));
    }
    add(`${number}${match[2]}`);
    previous = { number, letter: match[2] };
  }
  return numbers;
}

/** The street of one address part and the house numbers written after it. */
export interface StreetNumbers {
  /** As written, empty when the part is numbers only ("197"). */
  street: string;
  /** Lower case with suffix, ranges written out; the first one written first. */
  numbers: string[];
}

/**
 * Street and house numbers of one part of an address (no commas): numbers
 * may be a list or a range ("195-197", "5+7", "5 u. 7", "12a-c"). A longer
 * range than `MAX_NUMBER_RANGE` counts as its two ends. The number of a
 * federal or state road is part of the street ("An der B 38 5" is number 5,
 * "An der B 38" has none), and so is an ordinal ("Straße des 17. Juni 135").
 */
export function streetAndNumbers(part: string): StreetNumbers | null {
  const text = part
    .replace(/\([^)]*\)/g, " ")
    .replace(/(?<!\d)\d{5}(?!\d).*$/s, "")
    .trim();
  const match = STREET_WITH_NUMBERS.exec(text);
  if (match) {
    const street = match[1].trim();
    if (ENDS_IN_ROAD_LETTER.test(street)) return null;
    const rest = street.replace(ROAD_NUMBER, " ").replace(/\d+\./g, " ");
    if (!/\d/.test(rest)) return { street, numbers: expandNumbers(match[2]) };
  }
  // Text after the number ("Hauptstr. 12 Halle 3"): the first number counts.
  const first = FIRST_NUMBER.exec(text);
  if (!first || !UNIT_AFTER_NUMBER.test(text.slice(first[0].length)))
    return null;
  if (ENDS_IN_ROAD_LETTER.test(first[1].trim())) return null;
  return { street: first[1].trim(), numbers: expandNumbers(first[2]) };
}

/** A part that only continues the numbers before it ("195;197"). */
const NUMBER_ONLY = /^\s*\d{1,4}\s*[a-z]?\s*$/i;

/** A business name that ends in a number, or a unit: "Autohaus 2000", "Halle 3". */
const NAME_NOT_STREET =
  /(?:^|\s)(?:auto\w*|kfz\S*|car|cars|garage|motors?|halle|geb(?:äude|\.)?|tor|block|haus)$/i;

/**
 * Index of the address part that holds the street and its numbers. A name
 * with a number before it ("Autohaus 2000, Hauptstraße 12") is passed over
 * as long as another part reads as a street.
 */
function streetPartIndex(parts: readonly string[]): number {
  let fallback = -1;
  for (const [index, part] of parts.entries()) {
    const parsed = streetAndNumbers(part);
    if (!parsed || !/\p{L}{3,}/u.test(parsed.street)) continue;
    if (!NAME_NOT_STREET.test(parsed.street)) return index;
    if (fallback < 0) fallback = index;
  }
  return fallback;
}

/** The part of an address line that holds the street and its numbers. */
function streetPart(address: string): StreetNumbers | null {
  const parts = address.split(/[,;\n]/);
  const index = streetPartIndex(parts);
  const parsed = index < 0 ? null : streetAndNumbers(parts[index]);
  if (parsed) {
    const numbers = [...parsed.numbers];
    for (const next of parts.slice(index + 1)) {
      if (!NUMBER_ONLY.test(next)) break;
      numbers.push(next.replace(/\s+/g, "").toLowerCase());
    }
    return { street: parsed.street, numbers };
  }
  return null;
}

/**
 * First house number of the street part ("Hauptstr. 12a" → "12a",
 * "195-197" → "195"). Postcodes, road numbers and ordinals inside a street
 * name are not house numbers.
 */
export function houseNumberOf(address: string | undefined): string | undefined {
  return address ? streetPart(address)?.numbers[0] : undefined;
}

/** Every house number of the street part, ranges written out. */
export function houseNumbersOf(address: string | undefined): string[] {
  return address ? (streetPart(address)?.numbers ?? []) : [];
}

/**
 * The address with only its first house number, for services that know no
 * lists, ranges or units ("Weg 195;197, 01237 Dresden" and "Weg 195 Halle 2,
 * 01237 Dresden" → "Weg 195, 01237 Dresden"). Null when there is nothing to
 * simplify.
 */
export function withFirstHouseNumber(address: string): string | null {
  const parts = address
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const at = streetPartIndex(parts);
  if (at < 0) return null;
  const { street, numbers } = streetAndNumbers(parts[at])!;
  const postcode = /(?<!\d)\d{5}(?!\d).*$/.exec(parts[at])?.[0];
  const simple = [
    ...parts.slice(0, at),
    `${street} ${numbers[0]}`,
    ...(postcode ? [postcode] : []),
    // "195;197": the parts that only continue the numbers go as well.
    ...parts.slice(at + 1).filter((part) => !NUMBER_ONLY.test(part)),
  ].join(", ");
  const bare = (text: string): string =>
    text.replace(/[\s,;]+/g, "").toLowerCase();
  return bare(simple) === bare(address) ? null : simple;
}

/** A post-office box, which names no site to geocode or analyse. */
export function isPoBox(address: string | undefined): boolean {
  return /\b(?:postfach\b|pf\.?\s*\d|p\.?\s?o\.?\s?box\b|bo[iî]te postale\b|bp\s+\d)/i.test(
    address ?? "",
  );
}

const STREET_WORD =
  /(stra(ss|ß)e|str\.?|weg|allee|platz|ring|damm|gasse|ufer|chaussee|markt|steig|pfad|hof)$/iu;
const TOWN_PREFIX = /^(bad|sankt|st\.?|neu|alt|gro(ss|ß)|klein|hohen)$/iu;

/**
 * "01237 Dresden" from an address line: the postcode and the town, never a
 * street. Used wherever a location is described to an AI provider or an
 * agent, which must not receive street addresses.
 *
 * The last five-digit group followed by a word is the postcode ("Weg 12345
 * Nord, 01067 Dresden"). The town ends at a comma, a semicolon, a dash or a
 * line break. When a number still follows ("01067 Dresden Geheimweg 5") a
 * street was written after the town without a separator: the town then
 * ends before the street word, or after its first word.
 */
export function postcodeAndTown(
  address: string | undefined,
): string | undefined {
  if (!address) return undefined;
  const match = [
    ...address.matchAll(/(?<!\d)(\d{5})\s+(\p{L}[^,;\n\r]*)/gu),
  ].at(-1);
  if (!match) return undefined;
  let town = match[2].split(/\s[-–—]\s/u)[0].trim();
  const digitAt = town.search(/\d/u);
  if (digitAt >= 0) {
    const words = town.slice(0, digitAt).trim().split(/\s+/u).filter(Boolean);
    const streetAt = words.findIndex((word) => STREET_WORD.test(word));
    town = (
      streetAt >= 0
        ? words.slice(0, streetAt)
        : words.slice(0, TOWN_PREFIX.test(words[0] ?? "") ? 2 : 1)
    ).join(" ");
  }
  return town ? `${match[1]} ${town}` : match[1];
}

/**
 * The town of an address line ("Geheimweg 5, 01067 Dresden" → "Dresden"):
 * what follows the postcode. Free text without a postcode names no town
 * reliably, so the answer is then undefined.
 */
export function townOf(address: string | undefined): string | undefined {
  const town = postcodeAndTown(address)
    ?.replace(/^\d{5}\s*/u, "")
    .trim();
  return town || undefined;
}
