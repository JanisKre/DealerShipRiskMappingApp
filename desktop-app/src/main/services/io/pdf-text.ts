import type { jsPDF } from "jspdf";
import type { ExportLocale } from "./export-content";

/**
 * Text for jsPDF's standard fonts (Helvetica), which only cover the WinAnsi
 * character set. jsPDF writes anything outside it as UTF-16 bytes, so
 * "In Hagelzone ≥ 4", "≈ 12 000", "λ" and "Σ" came out as garbage, and in
 * French every number above 1,000 (grouped with a narrow no-break space).
 *
 * Known symbols get a readable stand-in, accented letters outside the set
 * lose their accent (ł → l, č → c), and whatever is left becomes "?". The
 * result is deterministic, so the PDF tests can check the text.
 */

/** Characters of WinAnsi (CP1252) beyond Latin-1. */
const WIN_ANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".split(""));

/**
 * Symbols as words of the report's language, phrases first: "ab Hagelzone
 * 4" instead of "In Hagelzone >= 4". The formula lines have a wording of
 * their own (pdf-method.ts); this covers what is left, in any cell or line.
 */
const WORDS: Record<ExportLocale, Array<[RegExp, string]>> = {
  de: [
    [/In Hagelzone ≥ ?(\d)/g, "Ab Hagelzone $1"],
    [/über Nachbarn ≤ ?(\S+ km)/g, "über Nachbarn in höchstens $1 Abstand"],
    [/≈ ?/g, "rund "],
    [/≥ ?/g, "mindestens "],
    [/≤ ?/g, "höchstens "],
    [/λ/g, "Häufigkeit"],
    [/[Σ∑] ?/g, "Summe "],
  ],
  en: [
    [/In hail zone ≥ ?(\d)/g, "In hail zone $1 or higher"],
    [/via neighbours ≤ ?(\S+ km)/g, "via neighbours at most $1 apart"],
    [/≈ ?/g, "about "],
    [/≥ ?/g, "at least "],
    [/≤ ?/g, "at most "],
    [/λ/g, "frequency"],
    [/[Σ∑] ?/g, "sum of "],
  ],
  fr: [
    [/En zone de grêle ≥ ?(\d)/g, "En zone de grêle $1 ou plus"],
    [/par voisins ≤ ?(\S+ km)/g, "par voisins distants d’au plus $1"],
    [/≈ ?/g, "environ "],
    [/≥ ?/g, "au moins "],
    [/≤ ?/g, "au plus "],
    [/λ/g, "fréquence"],
    [/[Σ∑] ?/g, "somme de "],
  ],
};

const REPLACEMENTS: Record<string, string> = {
  "≥": ">=",
  "≤": "<=",
  "≈": "~",
  "≠": "!=",
  "−": "-",
  "‑": "-",
  "→": "->",
  "←": "<-",
  λ: "lambda",
  Σ: "sum ",
  "∑": "sum ",
  α: "alpha",
  β: "beta",
  Δ: "delta ",
  // Letters without a decomposition into base letter and accent.
  Ł: "L",
  ł: "l",
  Đ: "D",
  đ: "d",
  Ħ: "H",
  ħ: "h",
  ı: "i",
  "\u202f": " ",
  "\u2009": " ",
  "\u2007": " ",
  "\u200b": "",
  "\u00a0": " ",
};

function inWinAnsi(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  if (code === 0x09 || code === 0x0a || code === 0x0d) return true;
  if (code >= 0x20 && code <= 0x7e) return true;
  if (code >= 0xa0 && code <= 0xff) return true;
  return WIN_ANSI_EXTRA.has(char);
}

/**
 * jsPDF gives "€" no width of its own, so whatever follows it on the line
 * is drawn over it ("5.000.000 €(1/3)"). In running text the currency code
 * stands instead; an amount that ends its line keeps the sign.
 */
const EURO_IN_TEXT = /€(?=[^\n]*\S)/g;

export function pdfSafeText(text: string, locale?: ExportLocale): string {
  let out = "";
  const worded = (locale ? WORDS[locale] : []).reduce(
    (line, [symbol, words]) => line.replace(symbol, words),
    text.replace(EURO_IN_TEXT, "EUR"),
  );
  for (const char of worded) {
    const replacement = REPLACEMENTS[char];
    if (replacement != null) {
      out += replacement;
      continue;
    }
    if (inWinAnsi(char)) {
      out += char;
      continue;
    }
    // ł, č, ő …: the base letter without its accent, where one exists.
    const base = char.normalize("NFKD").replace(/\p{M}/gu, "");
    out += [...base].every(inWinAnsi) && base !== "" ? base : "?";
  }
  return out;
}

type TextArg = string | string[];

/**
 * Routes the document's text drawing and measuring through `pdfSafeText`,
 * so every string written by the report code (and by jspdf-autotable, which
 * draws through the same methods) stays inside the font's character set.
 * With a `locale` symbols are written as words of that language.
 */
export function withPdfSafeText(doc: jsPDF, locale?: ExportLocale): jsPDF {
  const safe = <T extends TextArg>(value: T): T =>
    (Array.isArray(value)
      ? value.map((line) => pdfSafeText(line, locale))
      : pdfSafeText(value, locale)) as T;
  const text = doc.text.bind(doc);
  const split = doc.splitTextToSize.bind(doc);
  const width = doc.getTextWidth.bind(doc);
  const stringWidth = doc.getStringUnitWidth.bind(doc);
  doc.text = ((value: TextArg, ...rest: unknown[]) =>
    (text as (...args: unknown[]) => jsPDF)(
      safe(value),
      ...rest,
    )) as jsPDF["text"];
  // jspdf-autotable hands these three a string or the lines of a cell
  // (string[]); an array read as one string lost every line that starts
  // outside the character set ("≈80" became "?").
  doc.splitTextToSize = ((value: TextArg, ...rest: unknown[]) =>
    (split as (...args: unknown[]) => string[])(
      safe(value),
      ...rest,
    )) as jsPDF["splitTextToSize"];
  doc.getTextWidth = ((value: TextArg) =>
    (width as (value: TextArg) => number)(
      safe(value),
    )) as jsPDF["getTextWidth"];
  doc.getStringUnitWidth = ((value: TextArg, ...rest: unknown[]) =>
    (stringWidth as (...args: unknown[]) => number)(
      safe(value),
      ...rest,
    )) as jsPDF["getStringUnitWidth"];
  return doc;
}
