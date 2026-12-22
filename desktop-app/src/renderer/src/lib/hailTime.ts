import { uiLocale } from "./format";

/** Local date of a hail replay moment. */
export function replayDateLabel(ms: number): string {
  return new Date(ms).toLocaleDateString(uiLocale(), { dateStyle: "medium" });
}

/**
 * Whether two moments fall on different local calendar days, as a night
 * storm does: a radar or RADKLIM day is a UTC day, 02:00 to 01:55 of the
 * next day in German summer time.
 */
export function spansLocalDays(a: number, b: number): boolean {
  return new Date(a).toDateString() !== new Date(b).toDateString();
}

/**
 * Local clock time of a hail replay moment; with `withDate` also the day
 * and month ("29.07., 00:30"), so a time after local midnight does not read
 * as early on the same day.
 */
export function replayClockLabel(ms: number, withDate = false): string {
  return new Date(ms).toLocaleString(uiLocale(), {
    ...(withDate ? { day: "2-digit", month: "2-digit" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  });
}
