/** One element of an XML text: with its tags, and what is between them. */
export interface XmlElement {
  outer: string;
  inner: string;
}

/**
 * The elements between each match of `open` and the first match of `close`
 * behind it, in order and not nested; both patterns need the `g` flag.
 *
 * The state services' answers are read with patterns instead of an XML
 * parser. One pattern over a whole element ("open, anything, close") scans
 * to the end of the text for every opening tag that is never closed, which
 * takes quadratic time on a cut-off answer. Here the first missing closing
 * tag ends the search: no later opening tag can have one either.
 *
 * Tag patterns must not let attributes run past the next tag: `[^<>]*`.
 */
export function xmlElements(
  xml: string,
  open: RegExp,
  close: RegExp,
): XmlElement[] {
  const elements: XmlElement[] = [];
  let at = 0;
  for (;;) {
    open.lastIndex = at;
    const start = open.exec(xml);
    if (!start) return elements;
    const innerStart = open.lastIndex;
    close.lastIndex = innerStart;
    const end = close.exec(xml);
    if (!end) return elements;
    at = close.lastIndex;
    elements.push({
      outer: xml.slice(start.index, at),
      inner: xml.slice(innerStart, end.index),
    });
  }
}

const WFS_MEMBER_OPEN = /<wfs:member\b[^<>]*>/g;
const WFS_MEMBER_CLOSE = /<\/wfs:member>/g;

/** The content of every `wfs:member` of a WFS answer. */
export function wfsMembers(xml: string): string[] {
  return xmlElements(xml, WFS_MEMBER_OPEN, WFS_MEMBER_CLOSE).map(
    (member) => member.inner,
  );
}
