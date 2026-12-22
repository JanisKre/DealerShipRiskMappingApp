import type { ExportLocale } from "./export-content";

/**
 * Dates and amounts of the reports in the export's language: timestamps in
 * local time (the app shows them so too), whole euros, and real date cells
 * for Excel (UW-9, UW-21).
 */

const INTL: Record<ExportLocale, string> = {
  de: "de-DE",
  en: "en-GB",
  fr: "fr-FR",
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function formatters(locale: ExportLocale): {
  eur: (n: number) => string;
  num: (n: number, digits?: number) => string;
  pct: (n: number) => string;
} {
  const intl = INTL[locale];
  return {
    eur: (n) =>
      new Intl.NumberFormat(intl, {
        style: "currency",
        currency: "EUR",
        maximumFractionDigits: 0,
      }).format(n),
    num: (n, digits = 0) =>
      new Intl.NumberFormat(intl, { maximumFractionDigits: digits }).format(n),
    pct: (n) =>
      new Intl.NumberFormat(intl, {
        style: "percent",
        maximumFractionDigits: 0,
      }).format(n),
  };
}

/** Whole euros for a data cell; an absent amount stays absent. */
export function wholeEur(n: number | null | undefined): number | null {
  return n == null ? null : Math.round(n);
}

/** The local calendar day of a timestamp, ISO; a plain date stays as it is. */
export function localIsoDate(iso: string): string {
  if (DATE_ONLY.test(iso)) return iso;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** "07.04.2024" / "07/04/2024"; text that is no date stays as it is. */
export function reportDate(
  iso: string | null | undefined,
  locale: ExportLocale,
): string {
  if (!iso) return "";
  const [year, month, day] = localIsoDate(iso).split("-");
  if (!year || !month || !day) return iso;
  return [day, month, year].join(locale === "de" ? "." : "/");
}

/** Date and time in local time: "21.12.2026, 02:18". */
export function reportDateTime(iso: string, locale: ExportLocale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(INTL[locale], {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** ISO dates inside a text ("Loss data, 2026-12-01") in the locale's form. */
export function localizeIsoDates(text: string, locale: ExportLocale): string {
  return text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (iso) =>
    reportDate(iso, locale),
  );
}

/**
 * A date for an Excel cell. Excel knows no time zones and ExcelJS writes
 * the UTC fields, so local time is moved into them. Null for no valid date.
 */
export function excelDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return DATE_ONLY.test(iso)
    ? date
    : new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
}

export function excelDateFormat(
  locale: ExportLocale,
  withTime = false,
): string {
  const day = locale === "de" ? "dd.mm.yyyy" : "dd/mm/yyyy";
  return withTime ? `${day} hh:mm` : day;
}
