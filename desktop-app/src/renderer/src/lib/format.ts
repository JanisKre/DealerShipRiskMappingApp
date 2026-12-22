import i18n from "i18next";

/**
 * Number and currency formatting in the UI language: "1.265.325.000 €" in
 * German, "€1,265,325,000" in English, "1 265 325 000 €" in French. Dates
 * elsewhere already follow `i18n.language`; numbers now match them. Falls
 * back to German before i18next has a language (tests, very early renders).
 */
export function uiLocale(): string {
  return i18n.language || "de";
}

/** The UI language as an export locale (files and save dialogs). */
export function exportLocale(): "de" | "en" | "fr" {
  const language = uiLocale().slice(0, 2);
  return language === "en" || language === "fr" ? language : "de";
}

export function eur(
  n: number | undefined | null,
  maximumFractionDigits = 0,
): string {
  if (n == null) return "–";
  return new Intl.NumberFormat(uiLocale(), {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits,
  }).format(n);
}

/**
 * Short form for chart labels: "338 Mio. €", "€338M". Older ICU builds
 * (Node 22) keep a trailing zero when rounding carries over (337.95 →
 * "338,0 Mio. €"), so an all-zero fraction is dropped explicitly to give the
 * same label on every runtime.
 */
export function eurCompact(n: number | undefined | null): string {
  if (n == null) return "–";
  const parts = new Intl.NumberFormat(uiLocale(), {
    style: "currency",
    currency: "EUR",
    notation: "compact",
    maximumFractionDigits: 1,
  }).formatToParts(n);
  const zeroFraction = parts.some(
    (p) => p.type === "fraction" && /^0+$/u.test(p.value),
  );
  return parts
    .filter(
      (p) => !zeroFraction || (p.type !== "fraction" && p.type !== "decimal"),
    )
    .map((p) => p.value)
    .join("");
}

export function num(
  n: number | undefined | null,
  maximumFractionDigits = 0,
): string {
  if (n == null) return "–";
  return new Intl.NumberFormat(uiLocale(), { maximumFractionDigits }).format(n);
}

/** A distance: whole metres below one kilometre, else kilometres. */
export function distanceText(metres: number): string {
  return metres < 1_000
    ? `${num(metres)} m`
    : `${num(metres / 1_000, metres < 10_000 ? 1 : 0)} km`;
}

export function pct(
  n: number | undefined | null,
  maximumFractionDigits = 0,
): string {
  if (n == null) return "–";
  return new Intl.NumberFormat(uiLocale(), {
    style: "percent",
    maximumFractionDigits,
  }).format(n);
}

/**
 * The app's one date format: a stored date ("2026-09-24" or an ISO
 * timestamp) as a medium date in the UI language — "24.09.2026",
 * "Sep 24, 2026", "24 sept. 2026" (no 02/04 vs 04/02 doubt in English).
 * Text that is no date is returned as it is.
 */
/**
 * A capture date as exact as it is known: the day, the month ("Jul 2018")
 * or the year alone, for survey dates that only stand for the flight
 * season (`capturePrecision`).
 */
export function captureDate(
  value: string,
  precision: "day" | "month" | "year" | null,
): string {
  if (precision === "year") return value.slice(0, 4);
  if (precision === "month") {
    const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
    if (!Number.isNaN(date.getTime()))
      return date.toLocaleDateString(uiLocale(), {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
  }
  return isoDate(value);
}

export function isoDate(
  value: string | number | Date | undefined | null,
): string {
  if (value == null || value === "") return "–";
  const date =
    value instanceof Date
      ? value
      : new Date(
          typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
            ? `${value}T00:00:00Z`
            : value,
        );
  if (Number.isNaN(date.getTime())) return String(value);
  const dateOnly = typeof value === "string" && value.length === 10;
  return date.toLocaleDateString(uiLocale(), {
    dateStyle: "medium",
    ...(dateOnly ? { timeZone: "UTC" } : {}),
  });
}

/** A moment (timestamp) as medium date and short local time. */
export function formatDateTime(
  value: string | number | Date | undefined | null,
): string {
  if (value == null || value === "") return "–";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(uiLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/** The time of day (hours and minutes) of a moment, in the UI language. */
export function formatTime(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "–";
  return date.toLocaleTimeString(uiLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Month name ("Jan", "January") for a 0-based month index. */
export function monthName(
  month: number,
  width: "short" | "long" = "short",
): string {
  return new Date(Date.UTC(2020, month, 1)).toLocaleDateString(uiLocale(), {
    month: width,
    timeZone: "UTC",
  });
}
