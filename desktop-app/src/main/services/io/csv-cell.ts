/**
 * The one way the app writes a CSV cell.
 *
 * A cell that starts like a formula is run by Excel or LibreOffice on
 * opening (CSV injection); a leading apostrophe keeps it text. The start of
 * the text is not the only place that matters: the app writes `;` in German
 * and French and `,` in English, and a program with the other regional
 * setting splits the file there, so a formula behind any separator, line
 * break or opening quote inside the text gets the apostrophe as well.
 * Quoting alone does not help: a quote counts only at the start of a cell.
 */
const FORMULA_START = /(^|[,;\t\r\n])("*)(?=[=+\-@])/g;

export function csvCell(value: string, sep = ","): string {
  const text = value
    .replace(FORMULA_START, "$1$2'")
    // Excel drops a leading tab or line break and reads what follows.
    .replace(/^(?=[\t\r\n])/, "'");
  const special = sep === ";" ? /[";\n\r]/ : /[",\n\r]/;
  return special.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
