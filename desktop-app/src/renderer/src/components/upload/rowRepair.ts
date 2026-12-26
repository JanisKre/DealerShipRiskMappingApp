import {
  ADDRESS_REPAIR_MAX_ROWS,
  repairAddress,
  type AddressRepairRow,
  type RepairFix,
} from "@shared/address-repair";
import { postcodeOf } from "@shared/address-parts";
import { geocodePrecision } from "./importPreview";

/**
 * Row repair in the import preview (shared/address-repair.ts): for a row
 * the geocoder did not find, the fixed rules first, then optionally a
 * model. A suggestion is kept only when the geocoder finds the corrected
 * address, and it changes the row only when the user accepts it.
 */

/** A corrected address the geocoder found, waiting for the user. */
export interface RowRepair {
  from: string;
  to: string;
  /** The geocoder's hit for `to`. */
  label: string;
  source: "rules" | "ai";
  /** Rules that changed the address (empty for a model's suggestion). */
  fixes: RepairFix[];
}

/** The first hit's label for a query, or null when nothing was found. */
export type GeocodeLabel = (query: string) => Promise<string | null>;

/**
 * Whether the geocoder confirms a corrected address: it found it, and not
 * under another postcode than the one written.
 */
export function confirmsAddress(
  address: string,
  label: string | null,
): boolean {
  return (
    label != null && geocodePrecision(address, label).kind !== "postcodeDiffers"
  );
}

/**
 * Whether a suggestion may be accepted together with others in one click: a
 * fixed rule changed only the spelling, and the geocoder found the house
 * itself under the postcode as written. A range cut to its first number, a
 * hit on the street alone, a missing postcode and every suggestion of a
 * model are decided row by row.
 */
export function acceptableInGroup(repair: RowRepair): boolean {
  if (repair.source !== "rules" || repair.fixes.includes("houseNumberRange"))
    return false;
  const postcode = postcodeOf(repair.to);
  return (
    postcode != null &&
    postcode === postcodeOf(repair.from) &&
    new RegExp(`\\b${postcode}\\b`).test(repair.label) &&
    geocodePrecision(repair.to, repair.label).kind === "exact"
  );
}

/**
 * The rule candidates of an address, tried in order; the first one the
 * geocoder confirms is the suggestion. Null when no rule applies or the
 * geocoder finds none of them.
 */
export async function ruleRepair(
  address: string,
  geocode: GeocodeLabel,
  cancelled: () => boolean = () => false,
): Promise<RowRepair | null> {
  for (const candidate of repairAddress(address)) {
    if (cancelled()) return null;
    const label = await geocode(candidate.address);
    if (confirmsAddress(candidate.address, label)) {
      return {
        from: address,
        to: candidate.address,
        label: label!,
        source: "rules",
        fixes: candidate.fixes,
      };
    }
  }
  return null;
}

/**
 * Asks the model for the rows (at most ADDRESS_REPAIR_MAX_ROWS) and keeps
 * the suggestions the geocoder confirms, by row id.
 */
export async function aiRepairs(
  rows: readonly AddressRepairRow[],
  ask: (rows: AddressRepairRow[]) => Promise<AddressRepairRow[]>,
  geocode: GeocodeLabel,
  cancelled: () => boolean = () => false,
): Promise<Record<string, RowRepair>> {
  const batch = rows.slice(0, ADDRESS_REPAIR_MAX_ROWS);
  if (batch.length === 0) return {};
  const original = new Map(batch.map((r) => [r.id, r.address]));
  const out: Record<string, RowRepair> = {};
  for (const suggestion of await ask(batch)) {
    if (cancelled()) break;
    const from = original.get(suggestion.id);
    if (from == null) continue;
    const label = await geocode(suggestion.address);
    if (!confirmsAddress(suggestion.address, label)) continue;
    out[suggestion.id] = {
      from,
      to: suggestion.address,
      label: label!,
      source: "ai",
      fixes: [],
    };
  }
  return out;
}
