/**
 * Country names and codes that mark an address as not German. A five-digit
 * number in a French, Italian, Spanish or US address is a postcode of that
 * country and must not be looked up in the German hail zone table.
 */
export const FOREIGN_COUNTRY =
  /\b(?:france|frankreich|italia|italien|italy|espa[ñn]a|spanien|spain|usa|united states|vereinigte staaten|finland|finnland|suomi|estonia|estland|croatia|kroatien|hrvatska|serbia|serbien|mexico|mexiko|turkey|türkei|türkiye|ukraine|ukraina|polska|polen|poland|czech|tschechien|česko|slovakia|slowakei|greece|griechenland|morocco|marokko|algeria|algerien|malaysia|indonesia|indonesien|thailand)\b/i;

/**
 * The German postcode in an address: of several five-digit numbers, the
 * last one followed by a place name ("80331 München") wins over one inside
 * the street, since the postcode follows the street; else any five-digit
 * number. Null for an address that names another country.
 */
export function germanPostalCode(address: string): string | null {
  if (FOREIGN_COUNTRY.test(address)) return null;
  const beforePlace = [
    ...address.matchAll(/(?:^|[\s,]|D-)(\d{5})\s+\p{L}/gu),
  ].at(-1);
  if (beforePlace) return beforePlace[1];
  const any = address.match(/\b(\d{5})\b/);
  return any ? any[1] : null;
}
