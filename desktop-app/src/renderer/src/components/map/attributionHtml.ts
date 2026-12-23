import { escapeHtml } from "@renderer/lib/escapeHtml";

/** An http(s) address with the separator in front of it. */
const URL_WITH_SEPARATOR = /[,;]?\s*https?:\/\/[^\s,;]+/g;
const URL = /https?:\/\/[^\s,;]+/;

/**
 * A data source's credit line for Leaflet's attribution control: the name
 * only, linked to the address the line carries, instead of the raw URL
 * ("© OpenStreetMap contributors, https://…" wrapped and was cut off on a
 * narrow map). Escaped, as the control renders HTML.
 */
export function attributionHtml(raw: string): string {
  const url = URL.exec(raw)?.[0];
  const name = raw.replace(URL_WITH_SEPARATOR, "").replace(/\s+/g, " ").trim();
  if (!url) return escapeHtml(name);
  const label = name || new globalThis.URL(url).hostname;
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(label)}</a>`;
}

/**
 * Credit line of an Esri image, always with one © in front. Escaped: a
 * saved count carries its image's credit line, so it can come from a
 * portfolio file somebody else made.
 */
export function esriCreditHtml(raw: string): string {
  return `&copy; ${escapeHtml(raw.replace(/^© /, ""))}`;
}
