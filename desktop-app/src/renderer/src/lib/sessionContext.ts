import { postcodeAndTown } from "@shared/address-parts";
import { listField } from "@shared/prompt-fence";
import { ealCoverage, estimatedExposure, hasEalBasis } from "@shared/estimates";
import { isDeclined, withoutDeclined } from "@shared/review-scope";
import type { AnalyzedDealership, RiskParameters } from "@shared/types";
import { LLM_CONTEXT_MAX_CHARS } from "@shared/ipc-schema";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import {
  computeAccumulationClusters,
  computePML,
  dealershipHailZone,
  displayedHailVehicleSource,
  effectiveVehicleCount,
  isCountUnavailable,
  summedExposureEur,
  summedVehicles,
  summedEalEur,
} from "@shared/risk-math";

/**
 * Locations listed one per line by default; the rest is summarised. A
 * model with a small context gets fewer (`contextBudgetFor` in
 * shared/llm-capabilities.ts, from the capability probe).
 */
export const CONTEXT_MAX_LOCATIONS = 100;

/** Accumulation clusters listed, largest modelled loss first. */
const CONTEXT_MAX_CLUSTERS = 5;

export interface SessionContextOptions {
  parameters?: RiskParameters;
  /** Location selected on the map, so "this site" can be resolved. */
  selectedId?: string | null;
  /** Locations listed one per line (default CONTEXT_MAX_LOCATIONS). */
  maxLocations?: number;
  /** Characters of context at most (default LLM_CONTEXT_MAX_CHARS). */
  maxChars?: number;
}

const round = (value: number): number => Math.round(value);

function status(d: AnalyzedDealership): string {
  if (d.insured === true) return "insured";
  if (d.insured === false) return "prospect";
  return "status unknown";
}

function vehiclesField(d: AnalyzedDealership): string {
  if (isCountUnavailable(d.detection))
    return "vehicles not counted (no aerial image could be loaded)";
  const detail = d.risk?.ealBreakdown?.hailDetail;
  const total = detail?.vehicles ?? effectiveVehicleCount(d.detection);
  const parts = [`vehicles ${round(total)}`];
  if (detail) parts.push(`exposed ${round(detail.exposedVehicles)}`);
  // "estimated": lot area ÷ space per vehicle, no detection model ran.
  const source = displayedHailVehicleSource(detail?.vehicleSource, d.detection);
  parts.push(source);
  const imageDate = d.detection?.imagery?.chosen.capturedAt?.slice(0, 7);
  if (imageDate) parts.push(`image ${imageDate}`);
  return `${parts[0]} (${parts.slice(1).join(", ")})`;
}

/**
 * One compact line per location; fields are explained in the system prompt.
 * Imported texts stay inside their field, so none can pass for another
 * field or location.
 */
export function locationLine(d: AnalyzedDealership, selected: boolean): string {
  const zone = dealershipHailZone(d);
  const fields = [
    listField(d.name),
    listField(postcodeAndTown(d.address) ?? ""),
    status(d),
    zone ? `hail zone ${zone.zone} (${zone.source})` : "hail zone n/a",
    vehiclesField(d),
    d.risk?.exposureEur != null
      ? `exposure ${round(d.risk.exposureEur)} €`
      : undefined,
    !d.risk
      ? "not analysed"
      : hasEalBasis(d)
        ? `hail EAL ${round(d.risk.eal)} €`
        : "hail EAL n/a (no vehicle count)",
    d.productLimitEur != null
      ? `limit ${round(d.productLimitEur)} €`
      : undefined,
    d.boundary?.reviewRequired ? "needs review" : undefined,
    isDeclined(d) ? "declined (not in the totals)" : undefined,
    d.group ? `group ${listField(d.group)}` : undefined,
    d.salesPartner ? `partner ${listField(d.salesPartner)}` : undefined,
    selected ? "SELECTED" : undefined,
  ].filter(Boolean);
  return `- ${fields.join(" | ")}`;
}

/**
 * Portfolio context for the portfolio chat: aggregates, the
 * hail-zone distribution, the largest accumulation clusters and one line
 * per location, highest hail EAL first. Underwriting notes are never
 * included, and only postcode and town of an address.
 */
export function buildSessionContext(
  dealerships: AnalyzedDealership[],
  options: SessionContextOptions = {},
): string {
  const parameters = options.parameters ?? DEFAULT_RISK_PARAMETERS;
  const maxLocations = Math.max(
    1,
    Math.floor(options.maxLocations ?? CONTEXT_MAX_LOCATIONS),
  );
  const count = dealerships.length;
  if (count === 0) return "The portfolio is empty: no locations loaded.";

  // The totals cover the sites that are not declined, like the dashboard.
  const book = withoutDeclined(dealerships);
  const declined = count - book.length;
  const sum = (pick: (d: AnalyzedDealership) => number): number =>
    book.reduce((acc, d) => acc + pick(d), 0);
  const totalExposure = sum(summedExposureEur);
  const totalEal = sum(summedEalEur);
  const coverage = ealCoverage(book);
  const totalVehicles = sum(summedVehicles);
  const insured = dealerships.filter((d) => d.insured === true).length;
  const prospects = dealerships.filter((d) => d.insured === false).length;
  const review = dealerships.filter((d) => d.boundary?.reviewRequired).length;
  const notAnalysed = dealerships.filter((d) => !d.risk).length;
  const stress = computePML(book, 100, parameters);

  const zones = new Map<string, { n: number; eal: number }>();
  for (const d of book) {
    const key = String(dealershipHailZone(d)?.zone ?? "n/a");
    const entry = zones.get(key) ?? { n: 0, eal: 0 };
    entry.n += 1;
    entry.eal += summedEalEur(d);
    zones.set(key, entry);
  }
  const zoneLine = [...zones.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([z, e]) => `zone ${z}: ${e.n} (EAL ${round(e.eal)} €)`)
    .join("; ");

  const byId = new Map(dealerships.map((d) => [d.id, d]));
  const clusters = computeAccumulationClusters(
    dealerships,
    parameters.accumulationRadiusKm,
    parameters,
  )
    .filter((c) => c.count >= 2)
    .sort((a, b) => b.natCatKpiEur - a.natCatKpiEur)
    .slice(0, CONTEXT_MAX_CLUSTERS)
    .map(
      (c, i) =>
        `- Cluster ${i + 1}: ${c.count} locations (${c.memberIds
          .map((id) => listField(byId.get(id)?.name ?? id))
          .join(", ")}), ${c.totalVehicles} vehicles, exposure ${round(
          c.totalExposureEur,
        )} €, hail EAL ${round(c.totalEalEur)} €, loss scenario (exposure × ${Math.round(
          parameters.scenarioDamageMedium * 100,
        )}%) ${round(c.natCatKpiEur)} €`,
    );

  const sorted = [...dealerships].sort(
    (a, b) => (b.risk?.eal ?? 0) - (a.risk?.eal ?? 0),
  );
  const listed = sorted.slice(0, maxLocations);
  const selected = options.selectedId ? byId.get(options.selectedId) : null;
  // A selected location outside the top list is still listed.
  if (selected && !listed.includes(selected)) listed.push(selected);
  const rest = sorted.slice(maxLocations).filter((d) => d !== selected);

  const text = [
    `Portfolio: ${count} locations (${insured} insured, ${prospects} prospects, ${count - insured - prospects} status unknown).`,
    ...(declined > 0
      ? [
          `Declined by the underwriter: ${declined} locations. The totals, the stress figure, the hail zones and the accumulation clusters below leave them out.`,
        ]
      : []),
    `Totals: ${round(totalVehicles)} vehicles, exposure ${round(totalExposure)} € (${Math.round(estimatedExposure(book).share * 100)}% estimated from lot area or fallback boundary), hail EAL ${round(totalEal)} € per year from ${coverage.withBasis} of ${coverage.analyzed} analysed locations with a vehicle count (no vehicle count = no hail EAL).`,
    // A deterministic stress figure, no PML: no event set or return period
    // stands behind it (KR-13, AK-8).
    `Stress figure (not a PML, no return period): exposure in the densest ${stress.clusterRadiusKm}-km circle × ${Math.round(parameters.pmlDamageFraction100 * 100)}% damage share = ${round(stress.estimatedLossEur)} € across ${stress.dealershipsInScenario} locations.`,
    `Hail zones: ${zoneLine}.`,
    `Needing review: ${review}. Not yet analysed: ${notAnalysed}.`,
    selected
      ? `Selected on the map: ${listField(selected.name)}.`
      : "No location is selected on the map.",
    "",
    `Accumulation clusters (locations within ${parameters.accumulationRadiusKm} km of each other)${
      clusters.length ? ":" : ": none."
    }`,
    ...clusters,
    "",
    `Locations, highest hail EAL first${
      rest.length ? ` (top ${maxLocations} of ${count})` : ""
    }:`,
    ...listed.map((d) => locationLine(d, d === selected)),
    ...(rest.length
      ? [
          `- … ${rest.length} more locations with together hail EAL ${round(
            withoutDeclined(rest).reduce((acc, d) => acc + summedEalEur(d), 0),
          )} € (not listed${rest.some(isDeclined) ? "; declined ones not in this sum" : ""}).`,
        ]
      : []),
  ].join("\n");
  return fitContext(text, options.maxChars);
}

/** Cuts whole lines off the end so the request passes the IPC bound. */
export function fitContext(
  text: string,
  maxChars: number = LLM_CONTEXT_MAX_CHARS,
): string {
  maxChars = Math.min(maxChars, LLM_CONTEXT_MAX_CHARS);
  if (text.length <= maxChars) return text;
  const note = "\n- … list truncated (context limit).";
  const cut = text.lastIndexOf("\n", maxChars - note.length);
  return `${text.slice(0, Math.max(cut, 0))}${note}`;
}
