import type { TFunction } from "i18next";
import { eur, num } from "@renderer/lib/format";

/**
 * Parser notes come from the main process in English; the import dialog
 * shows them in the UI language (UW-17). Unknown messages stay as they are.
 */
const PATTERNS: Array<[RegExp, string]> = [
  [/^Missing dealership name$/, "portfolioImport.issue.missingName"],
  [/^Latitude must be between -90 and 90$/, "portfolioImport.issue.latRange"],
  [
    /^Longitude must be between -180 and 180$/,
    "portfolioImport.issue.lonRange",
  ],
  [/^Duplicate dealership row skipped$/, "portfolioImport.issue.duplicateRow"],
  [/^Duplicate of row (\d+) skipped$/, "portfolioImport.issue.duplicateOfRow"],
  [
    /^Deductible '(.*)' kept as text, not used in the net calculation$/,
    "portfolioImport.issue.deductibleText",
  ],
  [
    /^Site answers of an image model not imported$/,
    "portfolioImport.issue.modelAnswers",
  ],
  [
    /^Row has more cells than the header; coordinates ignored$/,
    "portfolioImport.issue.shiftedRow",
  ],
  [/^Invalid number '(.*)' ignored$/, "portfolioImport.issue.invalidNumber"],
  [/^Invalid amount '(.*)' ignored$/, "portfolioImport.issue.invalidAmount"],
  [
    /^Merged cell for assetValue counted in row (\d+) only$/,
    "portfolioImport.issue.mergedAmount",
  ],
  [
    /^Merged cell for declaredVehicles counted in row (\d+) only$/,
    "portfolioImport.issue.mergedVehicles",
  ],
  [
    /^Unrecognised business type '(.*)' left unclassified$/,
    "portfolioImport.issue.unknownBusiness",
  ],
];

export function localizeImportIssue(t: TFunction, message: string): string {
  for (const [pattern, key] of PATTERNS) {
    const match = pattern.exec(message);
    if (match) return t(key, { value: match[1] ?? "" });
  }
  const answer = /^Unrecognised answer '(.*)' for (\w+) ignored$/.exec(message);
  if (answer)
    return t("portfolioImport.issue.unknownAnswer", {
      value: answer[1],
      field: t(`portfolioImport.field.${answer[2]}`),
    });
  const implausible =
    /^Implausible value ([\d.e+]+) for (assetValue|vehicleValueEur|declaredVehicles)$/.exec(
      message,
    );
  if (implausible) {
    const n = Number(implausible[1]);
    return t(`portfolioImport.issue.implausible.${implausible[2]}`, {
      value: implausible[2] === "declaredVehicles" ? num(n) : eur(n),
    });
  }
  return message;
}

/**
 * Reading an .xlsx that is not a workbook fails deep in the zip reader
 * with a technical message (and a URL); say what it means instead.
 */
export function isBrokenWorkbookError(message: string): boolean {
  return /zip|central directory|corrupted|end of data|jszip|signature/i.test(
    message,
  );
}

/**
 * Whether decoded text reads as a table: its first non-empty line holds a
 * column separator (comma, semicolon, tab or pipe). A location needs at
 * least a name and an address (or coordinates), so a file without any
 * separator cannot be a portfolio, e.g. a note saved as .txt (R-SHELL-06).
 */
export function looksLikeTable(text: string): boolean {
  const firstLine = text.split(/\r\n|\r|\n/).find((line) => line.trim());
  return firstLine != null && /[,;\t|]/.test(firstLine);
}
