import { streetAndNumbers } from "@shared/address-parts";

/**
 * Street-and-house-number keys of an address, for comparing the address a
 * cadastre service publishes for a parcel (`lagebeztxt`: "Schmiedstraße 12",
 * "Kölner Straße 260, 262, 264", "An der Insel 2; Landstraße 36 a") with
 * the address of a dealership ("Schwarzwaldstraße 92-100, 68163 Mannheim").
 *
 * A key is `street|number` with the street reduced to letters and digits
 * ("kölnerstr|260"). Text without a house number yields no key: the name of
 * a street alone is also what road parcels carry.
 */

function normaliseStreet(text: string): string {
  return text
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/\([^)]*\)/g, " ")
    .replace(/strasse/g, "str")
    .replace(/str\./g, "str")
    .replace(/[^a-z0-9äöü]/g, "");
}

/**
 * The street-and-number keys in an address text; empty without a number.
 *
 * A dealership's address often starts with its name ("M&S Muster-Technik,
 * Musterstr. 263, 01234 Musterstadt"), so the text is read part by part
 * between commas: a part without a number is a name or a town and is
 * skipped, a part that starts with a number continues the street before it,
 * and a postcode ends the street.
 */
export function addressKeys(address: string | undefined): string[] {
  if (!address) return [];
  const keys = new Set<string>();
  let street = "";
  for (const part of address.split(";")) {
    // "Wandsbeker Chaussee 195;197": a part that starts with a number
    // continues the street before it.
    for (const segment of part.split(",")) {
      const text = segment.trim();
      // A postcode and town ("12345 Musterstadt") end the house numbers,
      // unless the address starts with them ("12345 Musterstadt, Weg 5").
      if (/^\d{5}(?!\d)/.test(text)) {
        if (keys.size > 0) break;
        continue;
      }
      const parsed = streetAndNumbers(text);
      if (!parsed) continue;
      const named = normaliseStreet(parsed.street);
      if (named.length >= 3) street = named;
      if (street.length < 3) continue;
      for (const number of parsed.numbers) keys.add(`${street}|${number}`);
    }
  }
  return [...keys];
}

/** True when the two addresses share a street and house number. */
export function sharesAddress(
  keys: ReadonlySet<string>,
  address: string | undefined,
): boolean {
  if (keys.size === 0 || !address) return false;
  return addressKeys(address).some((key) => keys.has(key));
}

/**
 * The keys of an address with letter suffixes dropped ("53 c" → "53"):
 * plots split off one property keep its number and get a letter, so "53",
 * "53 b" and "53 c" are one site far more often than neighbours.
 */
export function addressBaseKeys(address: string | undefined): string[] {
  return [
    ...new Set(addressKeys(address).map((key) => key.replace(/[a-z]+$/, ""))),
  ];
}

/**
 * The street names in a cadastral address text, with or without a house
 * number ("Hansestraße 47; Am Hof" → ["hansestr", "amhof"]). Only for the
 * address of a parcel: in a dealership's address a part without a number
 * is its name or its town.
 */
export function parcelStreets(address: string | undefined): string[] {
  if (!address) return [];
  const streets = new Set<string>();
  for (const segment of address.split(/[;,]/)) {
    const match = segment.trim().match(/^(\D+?)\s*(\d.*)?$/);
    if (!match) continue;
    const street = normaliseStreet(match[1]);
    if (street.length >= 3) streets.add(street);
  }
  return [...streets];
}
