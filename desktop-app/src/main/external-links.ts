/**
 * Links the app hands to the system: `https:` and `mailto:` only.
 *
 * A plain `http:` address (dealer websites from OpenStreetMap often are)
 * is opened as `https:` on the same host and path; everything else
 * (`http:` to a local or private host, `file:`, `tel:`, custom schemes) is
 * refused. A mail link keeps its address, subject and text; other fields
 * (a mail program may read an attachment or hidden recipients from them)
 * are dropped.
 */
export function externalUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol === "mailto:") return mailLink(url);
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  if (url.protocol === "http:") {
    url.protocol = "https:";
    // An explicit port 80 belonged to plain HTTP.
    if (url.port === "80") url.port = "";
  }
  return url.href;
}

function mailLink(url: URL): string {
  // Kept as written: URLSearchParams would turn spaces into plus signs,
  // which mail programs show as such.
  const fields = url.search
    .slice(1)
    .split("&")
    .filter((field) => /^(?:subject|body)=/i.test(field));
  return `mailto:${url.pathname}${fields.length > 0 ? `?${fields.join("&")}` : ""}`;
}
