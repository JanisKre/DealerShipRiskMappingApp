import { z } from "zod";
import { DimensionSchema, FilterSchema, type A2uiDimension } from "./a2ui";
import { applyFilter } from "./a2ui-data";
import { townOf } from "./address-parts";
import { hasEalBasis } from "./estimates";
import { checkNumbers, extractNumbers } from "./number-check";
import { declinedCount, isDeclined, withoutDeclined } from "./review-scope";
import {
  countedVehicles,
  dealershipHailZone,
  isAssumedLotEstimate,
} from "./risk-math";
import type { AnalyzedDealership } from "./types";

/**
 * Portfolio questions over all sites, with evidence (docs/ai-features.md,
 * "Portfolio questions"). The chat model only sees a sized excerpt of the
 * portfolio; a question about all sites ("how many sites in hail zone 4 or
 * higher are new business?") therefore goes another way:
 *
 * 1. The model translates the question into a structured query: a filter
 *    over an allowlist of fields and operators (the dashboard catalog's
 *    `FilterSchema`, strict) plus one measure, an optional grouping and an
 *    optional top list. Validated with Zod in the main process.
 * 2. The app computes the result over every site of the portfolio
 *    (`evaluatePortfolioQuery`, pure and deterministic).
 * 3. The chat shows the applied filter as chips with the matched count and
 *    the computed figures; the model's prose is written from the result and
 *    then checked: every number in it that the result does not back is
 *    flagged (`checkPortfolioAnswer`).
 *
 * No figure ever comes from the model. Without AI the dashboard filters and
 * the table do the same by hand.
 */

export const PORTFOLIO_QUERY_MEASURES = [
  "count",
  "eal",
  "exposure",
  "vehicles",
] as const;
export type PortfolioQueryMeasure = (typeof PORTFOLIO_QUERY_MEASURES)[number];

/** Analysis state a question can ask for. */
export const PORTFOLIO_QUERY_STATUSES = [
  "analysed",
  "notAnalysed",
  "withEal",
  "withoutEal",
] as const;
export type PortfolioQueryStatus = (typeof PORTFOLIO_QUERY_STATUSES)[number];

export const PORTFOLIO_QUERY_TOP_MAX = 25;
export const PORTFOLIO_QUERY_GROUPS_MAX = 20;

export const PortfolioQuerySchema = z
  .object({
    /** Which sites: fields and operators of the dashboard catalog only. */
    filter: FilterSchema.optional(),
    status: z.enum(PORTFOLIO_QUERY_STATUSES).optional(),
    /** What is summed: sites (count), hail EAL, exposure or vehicles. */
    measure: z.enum(PORTFOLIO_QUERY_MEASURES),
    groupBy: DimensionSchema.optional(),
    /** The N sites with the highest measure (hail EAL when counting). */
    top: z.number().int().min(1).max(PORTFOLIO_QUERY_TOP_MAX).optional(),
  })
  .strict();
export type PortfolioQuery = z.infer<typeof PortfolioQuerySchema>;

/** The model's answer: a query, or null when the question is no such query. */
export const PortfolioQueryAnswerSchema = z
  .object({ query: PortfolioQuerySchema.nullable() })
  .strict();

/** What the model may use as filter values (imported data, fenced). */
export const PortfolioQueryContextSchema = z.object({
  locationCount: z.number().int().nonnegative(),
  salesPartners: z.array(z.string().max(120)).max(40),
  subPortfolios: z.array(z.string().max(120)).max(40),
  groups: z.array(z.string().max(120)).max(40),
  towns: z.array(z.string().max(120)).max(200),
});
export type PortfolioQueryContext = z.infer<typeof PortfolioQueryContextSchema>;

export interface PortfolioQueryGroup {
  key: string;
  count: number;
  /** Sum of the measure; the count when counting. */
  value: number;
}

export interface PortfolioQueryResult {
  /** Sites in the portfolio. */
  total: number;
  /** Sites the filter selects. */
  matched: number;
  measure: PortfolioQueryMeasure;
  /** The measure over the matched sites (the count when counting). */
  value: number;
  /** Matched sites with a value in the sum (all when counting). */
  withValue: number;
  /**
   * Declined sites among the matched: in the counts, as in the dashboard's
   * location figure, but in no sum of an amount (review-scope.ts).
   */
  declined: number;
  groups?: PortfolioQueryGroup[];
  top?: Array<{ id: string; name: string; value: number; declined?: boolean }>;
  /** Ids of the matched sites (for the UI; not sent to the model). */
  matchedIds: string[];
}

/** Key of the group a site has no value for. */
export const PORTFOLIO_QUERY_NONE = "__none__";

/**
 * The value of a site for an amount measure, rounded as the app shows it;
 * null when the site has none: without a vehicle count there is no hail
 * EAL (not 0 EUR).
 */
export function siteMeasure(
  d: AnalyzedDealership,
  measure: Exclude<PortfolioQueryMeasure, "count">,
): number | null {
  switch (measure) {
    case "eal":
      return hasEalBasis(d) ? Math.round(d.risk!.eal) : null;
    case "exposure":
      return d.risk?.exposureEur != null && !isAssumedLotEstimate(d)
        ? Math.round(d.risk.exposureEur)
        : null;
    case "vehicles":
      return isAssumedLotEstimate(d) ? null : countedVehicles(d.detection);
  }
}

function statusMatches(
  d: AnalyzedDealership,
  status: PortfolioQueryStatus | undefined,
): boolean {
  switch (status) {
    case undefined:
      return true;
    case "analysed":
      return d.risk != null;
    case "notAnalysed":
      return d.risk == null;
    case "withEal":
      return hasEalBasis(d);
    case "withoutEal":
      return !hasEalBasis(d);
  }
}

function groupKey(d: AnalyzedDealership, by: A2uiDimension): string {
  switch (by) {
    case "hailZone": {
      const zone = dealershipHailZone(d)?.zone;
      return zone == null ? PORTFOLIO_QUERY_NONE : String(zone);
    }
    case "business":
      return d.insured === true ? "existing" : "new";
    case "salesPartner":
      return d.salesPartner?.trim() || PORTFOLIO_QUERY_NONE;
    case "subPortfolio":
      return d.subPortfolio?.trim() || PORTFOLIO_QUERY_NONE;
    case "group":
      return d.group?.trim() || PORTFOLIO_QUERY_NONE;
    case "city":
      return townOf(d.address) ?? PORTFOLIO_QUERY_NONE;
  }
}

/** Evaluates a query over every site of the portfolio. */
export function evaluatePortfolioQuery(
  dealerships: readonly AnalyzedDealership[],
  query: PortfolioQuery,
): PortfolioQueryResult {
  const matched = applyFilter([...dealerships], query.filter).filter((d) =>
    statusMatches(d, query.status),
  );
  const valueOf = (d: AnalyzedDealership): number | null =>
    query.measure === "count" ? 1 : siteMeasure(d, query.measure);
  const summed = (
    sites: readonly AnalyzedDealership[],
  ): readonly AnalyzedDealership[] =>
    query.measure === "count" ? sites : withoutDeclined(sites);
  const sum = (sites: readonly AnalyzedDealership[]): number =>
    summed(sites).reduce((total, d) => total + (valueOf(d) ?? 0), 0);
  const result: PortfolioQueryResult = {
    total: dealerships.length,
    matched: matched.length,
    measure: query.measure,
    value: sum(matched),
    withValue: summed(matched).filter((d) => valueOf(d) != null).length,
    declined: declinedCount(matched),
    matchedIds: matched.map((d) => d.id),
  };
  if (query.groupBy) {
    const groups = new Map<string, AnalyzedDealership[]>();
    for (const d of matched) {
      const key = groupKey(d, query.groupBy);
      groups.set(key, [...(groups.get(key) ?? []), d]);
    }
    const list = [...groups].map(([key, sites]) => ({
      key,
      count: sites.length,
      value: sum(sites),
    }));
    list.sort((a, b) =>
      query.groupBy === "hailZone"
        ? a.key === PORTFOLIO_QUERY_NONE
          ? 1
          : b.key === PORTFOLIO_QUERY_NONE
            ? -1
            : Number(a.key) - Number(b.key)
        : b.value - a.value || a.key.localeCompare(b.key),
    );
    result.groups = list.slice(0, PORTFOLIO_QUERY_GROUPS_MAX);
  }
  if (query.top) {
    const rankBy = query.measure === "count" ? "eal" : query.measure;
    result.top = matched
      .map((d) => ({
        id: d.id,
        name: d.name,
        value: siteMeasure(d, rankBy),
        ...(isDeclined(d) ? { declined: true } : {}),
      }))
      .filter((row): row is typeof row & { value: number } => row.value != null)
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
      .slice(0, query.top);
  }
  return result;
}

/** Matched sites the sum leaves out because they have no value. */
export function withoutValueCount(result: PortfolioQueryResult): number {
  return result.measure === "count"
    ? 0
    : result.matched - result.declined - result.withValue;
}

/** Values of the filter written as the listed spelling, when one matches. */
export function normalisePortfolioQuery(
  query: PortfolioQuery,
  context: PortfolioQueryContext,
): PortfolioQuery {
  const filter = query.filter;
  if (!filter) return query;
  const listed = (
    value: string | undefined,
    values: string[],
  ): string | undefined =>
    value == null
      ? undefined
      : (values.find(
          (v) => v.trim().toLowerCase() === value.trim().toLowerCase(),
        ) ?? value);
  const next = { ...filter };
  if (filter.salesPartner)
    next.salesPartner = listed(filter.salesPartner, context.salesPartners);
  if (filter.subPortfolio)
    next.subPortfolio = listed(filter.subPortfolio, context.subPortfolios);
  if (filter.group) next.group = listed(filter.group, context.groups);
  if (filter.city) next.city = listed(filter.city, context.towns);
  return Object.keys(next).length > 0
    ? { ...query, filter: next }
    : { ...query, filter: undefined };
}

// --- What the chat and the user see ----------------------------------------

export interface QueryChip {
  /** i18n key below `portfolioQuery.chip.`. */
  key: string;
  values?: Record<string, string | number>;
}

/** The applied selection as chips, in a fixed order. */
export function portfolioQueryChips(query: PortfolioQuery): QueryChip[] {
  const f = query.filter ?? {};
  const chips: QueryChip[] = [];
  if (f.minHailZone != null && f.maxHailZone != null)
    chips.push(
      f.minHailZone === f.maxHailZone
        ? { key: "hailZone", values: { zone: f.minHailZone } }
        : {
            key: "hailZoneRange",
            values: { min: f.minHailZone, max: f.maxHailZone },
          },
    );
  else if (f.minHailZone != null)
    chips.push({ key: "minHailZone", values: { zone: f.minHailZone } });
  else if (f.maxHailZone != null)
    chips.push({ key: "maxHailZone", values: { zone: f.maxHailZone } });
  if (f.business) chips.push({ key: `business.${f.business}` });
  if (f.salesPartner)
    chips.push({ key: "salesPartner", values: { value: f.salesPartner } });
  if (f.subPortfolio)
    chips.push({ key: "subPortfolio", values: { value: f.subPortfolio } });
  if (f.group) chips.push({ key: "group", values: { value: f.group } });
  if (f.city) chips.push({ key: "city", values: { value: f.city } });
  if (f.postcodePrefix)
    chips.push({ key: "postcodePrefix", values: { value: f.postcodePrefix } });
  if (f.boundaryReview) chips.push({ key: "boundaryReview" });
  if (query.status) chips.push({ key: `status.${query.status}` });
  if (chips.length === 0) chips.push({ key: "all" });
  return chips;
}

const MEASURE_TEXT: Record<PortfolioQueryMeasure, string> = {
  count: "locations",
  eal: "hail EAL (EUR per year, screening estimate)",
  exposure: "exposure (EUR, estimated vehicle value)",
  vehicles: "vehicles",
};

/** The applied filter in words for the model (no figures of its own). */
function filterText(query: PortfolioQuery): string {
  const f = query.filter ?? {};
  const parts = [
    f.minHailZone != null ? `hail zone >= ${f.minHailZone}` : null,
    f.maxHailZone != null ? `hail zone <= ${f.maxHailZone}` : null,
    f.business ? `${f.business} business` : null,
    f.salesPartner ? `sales partner "${f.salesPartner}"` : null,
    f.subPortfolio ? `sub-portfolio "${f.subPortfolio}"` : null,
    f.group ? `group "${f.group}"` : null,
    f.city ? `town "${f.city}"` : null,
    f.postcodePrefix ? `postcode starting with ${f.postcodePrefix}` : null,
    f.boundaryReview ? "lot boundary to check" : null,
    query.status ? `status ${query.status}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join("; ") : "all locations";
}

/**
 * The computed result as the lookup block of the chat (fenced there as
 * data). Every figure the answer may state is in here.
 */
export function portfolioQueryFacts(
  query: PortfolioQuery,
  result: PortfolioQueryResult,
): string {
  const lines = [
    `[portfolio_query] Computed by the app over all ${result.total} locations of the portfolio (not only the excerpt in the portfolio data).`,
    `Filter: ${filterText(query)}.`,
    `Matched: ${result.matched} of ${result.total} locations.`,
  ];
  if (result.declined > 0)
    lines.push(
      `${result.declined} of the matched locations are declined by the underwriter: they are in the counts, but in no sum of an amount.`,
    );
  if (query.measure !== "count") {
    lines.push(
      `Sum of ${MEASURE_TEXT[query.measure]} over the matched locations: ${result.value}.`,
    );
    const missing = withoutValueCount(result);
    if (missing > 0)
      lines.push(
        `${missing} matched locations have no value for this (no vehicle count or not analysed) and are left out of the sum, not counted as 0.`,
      );
  }
  if (result.groups) {
    lines.push(`By ${query.groupBy}:`);
    for (const g of result.groups)
      lines.push(
        `- ${g.key === PORTFOLIO_QUERY_NONE ? "(none)" : g.key}: ${g.count} locations${query.measure === "count" ? "" : `, ${MEASURE_TEXT[query.measure]} ${g.value}`}`,
      );
  }
  if (result.top) {
    const by = query.measure === "count" ? "eal" : query.measure;
    lines.push(`Highest ${MEASURE_TEXT[by]}:`);
    for (const row of result.top)
      lines.push(
        `- ${row.name}: ${row.value}${row.declined ? " (declined)" : ""}`,
      );
  }
  lines.push(
    "Quote only these figures. Amounts are screening estimates, not an underwriting decision.",
  );
  return lines.join("\n");
}

/** Every number the computed result backs (and the question itself). */
export function portfolioQueryNumbers(
  question: string,
  query: PortfolioQuery,
  result: PortfolioQueryResult,
): number[] {
  const amounts = [
    result.value,
    ...(result.groups ?? []).map((g) => g.value),
    ...(result.top ?? []).map((r) => r.value),
  ];
  const f = query.filter ?? {};
  return [
    result.total,
    result.matched,
    result.withValue,
    withoutValueCount(result),
    result.declined,
    result.matched - result.declined,
    result.total - result.matched,
    ...(result.total > 0 ? [result.matched / result.total] : []),
    ...amounts,
    // "1,2 Mio. €" for 1 234 567, "45 Tsd." for 45 210.
    ...amounts.flatMap((v) => [v / 1_000, v / 1_000_000]),
    ...(result.groups ?? []).map((g) => g.count),
    ...(query.groupBy === "hailZone" ? (result.groups ?? []) : [])
      .map((g) => Number(g.key))
      .filter(Number.isFinite),
    ...[f.minHailZone, f.maxHailZone, query.top].filter(
      (n): n is number => n != null,
    ),
    ...(f.postcodePrefix ? [Number(f.postcodePrefix)] : []),
    // The hail zone scale.
    1,
    6,
    ...extractNumbers(question).flatMap((n) => n.candidates),
  ];
}

/**
 * Numbers in the model's answer that the computed result does not back,
 * as written. Bare whole numbers up to twelve count as wording.
 */
export function checkPortfolioAnswer(
  answer: string,
  allowed: readonly number[],
): string[] {
  return checkNumbers(answer, allowed, { smallCounts: true }).unsupported;
}

/**
 * Whether a chat question may be a question over the whole portfolio
 * (counts, sums, rankings, selections). Only then is the model asked to
 * translate it; it may still answer that it is none.
 */
const PORTFOLIO_QUESTION =
  /\b(wie\s?viele?|anzahl|summe|gesamt|insgesamt|durchschnitt|alle[nr]?\b|welche[nrs]?\s+standort|top\s*\d|höchste[nr]?|größte[nr]?|meiste[nr]?|pro\s+(hagel)?zone|nach\s+(hagel)?zone|je\s+(hagel)?zone|how\s+many|number\s+of|total|sum\b|average|all\s+(sites|locations)|which\s+(sites|locations)|highest|largest|most\b|per\s+(hail\s+)?zone|by\s+(hail\s+)?zone|combien|nombre\s+de|somme|moyenne|tous\s+les\s+sites|quels\s+sites|plus\s+(élevée?s?|grande?s?)|par\s+zone)/iu;

export function mayBePortfolioQuery(question: string): boolean {
  return PORTFOLIO_QUESTION.test(question);
}
