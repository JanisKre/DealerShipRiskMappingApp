import { z } from "zod";
import { postcodeOf, townOf } from "./address-parts";
import {
  OLLAMA_CLOUD_ORIGIN,
  isLoopbackUrl,
  isOllamaCloudModel,
  llmEndpointOrigin,
} from "./llm-config";
import type { ManagedPolicy } from "./policy";
import type { LlmSettings } from "./types";

/**
 * Repair of import rows whose address the geocoder did not find
 * (docs/ai-features.md, "Import"). First fixed rules that need no AI:
 * spacing, street abbreviations, a house number glued to the street, a
 * house-number range, postcode and town in the wrong order, and as a last
 * try umlauts written as ae/oe/ue. Only then, optionally, a model may
 * propose an address: by default only a model on this computer; a cloud
 * provider only after an explicit opt-in per run that names it. Every
 * candidate is shown as a change per row and applied only when the user
 * accepts it and the geocoder found it (renderer: upload/rowRepair.ts).
 */

export const REPAIR_FIXES = [
  "spacing",
  "abbreviation",
  "houseNumber",
  "houseNumberRange",
  "postcodeTown",
  "umlauts",
] as const;
export type RepairFix = (typeof REPAIR_FIXES)[number];

export interface AddressCandidate {
  address: string;
  fixes: RepairFix[];
}

/** Spaces, commas and a "D-" before the postcode. */
function tidy(address: string): string {
  return address
    .replace(/[\r\n\t]+/g, ", ")
    .replace(/\bD\s*-\s*(\d{5})\b/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .replace(/(,\s*)+/g, ", ")
    .replace(/^[\s,]+|[\s,]+$/g, "")
    .trim();
}

/** Abbreviations the public geocoders often miss, with their long form. */
const ABBREVIATIONS: Array<[RegExp, string]> = [
  // "Hauptstr. 5", "Hauptstr.5", "Hauptstr 5", "Lange Str. 5"
  [/(\p{L})str\.?(?=\s|\d|,|$)/gu, "$1straße"],
  [/\bStr\.?(?=\s|\d|,|$)/gu, "Straße"],
  [/(\p{L})strasse(?=\s|\d|,|$)/gu, "$1straße"],
  [/\bStrasse(?=\s|\d|,|$)/gu, "Straße"],
  [/(\p{L})pl\.(?=\s|\d|,|$)/gu, "$1platz"],
  [/\bPl\.(?=\s|\d|,|$)/gu, "Platz"],
  [/\bGew(?:erbe)?\.?\s*-?\s*[Gg]eb\.?(?=\s|\d|,|$)/gu, "Gewerbegebiet"],
  [/\bInd(?:ustrie)?\.?\s*-?\s*[Gg]eb\.?(?=\s|\d|,|$)/gu, "Industriegebiet"],
  [/\bBhf\.?(?=\s|,|$)/gu, "Bahnhof"],
  [/\ba\.\s?M\.?(?=\s|,|$)/gu, "am Main"],
  [/\ba\.\s?d\.\s?/gu, "an der "],
  [/\bi\.\s?d\.\s?OPf\.?/gu, "in der Oberpfalz"],
];

function expandAbbreviations(address: string): string {
  return ABBREVIATIONS.reduce((s, [re, long]) => s.replace(re, long), address);
}

/** "Hauptstraße12a" → "Hauptstraße 12a", "12 a" → "12a". */
function splitHouseNumber(address: string): string {
  return address
    .replace(/(\p{Ll}{2,})(\d{1,4}\s?[a-zA-Z]?)(?=\s|,|-|$)/gu, "$1 $2")
    .replace(/\b(\d{1,4})\s([a-hA-H])(?=\s*(?:,|$))/g, "$1$2")
    .replace(/\s+/g, " ");
}

/** "12-14" → "12" (the geocoders know single numbers). */
function firstOfRange(address: string): string {
  return address.replace(
    /(\p{L}[\s.]+)(\d{1,4}[a-z]?)\s*[-–/]\s*\d{1,4}[a-z]?(?=\s*(?:,|$))/gu,
    "$1$2",
  );
}

/**
 * Postcode and town in the usual order: "München 80331" and
 * "80331, München" become "80331 München".
 */
function orderPostcodeTown(address: string): string {
  const parts = address.split(", ");
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const townFirst = part.match(/^(\p{L}[\p{L}\s.()/-]*?)\s+(\d{5})$/u);
    if (townFirst && !/\d/.test(townFirst[1])) {
      out.push(`${townFirst[2]} ${townFirst[1]}`);
      continue;
    }
    const next = parts[i + 1];
    if (/^\d{5}$/.test(part) && next && /^\p{L}[^\d]*$/u.test(next)) {
      out.push(`${part} ${next}`);
      i++;
      continue;
    }
    out.push(part);
  }
  return out.join(", ");
}

/**
 * ae/oe/ue → ä/ö/ü where a consonant precedes it ("Muenchen", "Koeln",
 * "Duesseldorf"), never after a vowel or q ("Bauer", "Steuer", "Quelle").
 * Only a last try: some names are written with ae/oe on purpose (Soest,
 * Coesfeld, Kevelaer); the geocoder decides.
 */
function umlauts(address: string): string {
  const map: Record<string, string> = {
    ae: "ä",
    oe: "ö",
    ue: "ü",
    Ae: "Ä",
    Oe: "Ö",
    Ue: "Ü",
  };
  return address.replace(
    /(^|[^aeiouyqAEIOUYQ\d\s,]|[\s,])([AaOoUu]e)/g,
    (_match: string, before: string, pair: string) =>
      `${before}${map[pair] ?? pair}`,
  );
}

function sameText(a: string, b: string): boolean {
  return a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
}

/**
 * Candidate repairs of an address, safest first, each different from the
 * original and from the others. Empty when no rule changes anything.
 */
export function repairAddress(address: string): AddressCandidate[] {
  const fixes: RepairFix[] = [];
  let base = address;
  const step = (fix: RepairFix, fn: (s: string) => string): void => {
    const next = fn(base);
    if (next !== base) {
      fixes.push(fix);
      base = next;
    }
  };
  step("spacing", tidy);
  step("abbreviation", expandAbbreviations);
  step("houseNumber", splitHouseNumber);
  step("postcodeTown", orderPostcodeTown);
  step("spacing", tidy);

  const candidates: AddressCandidate[] = [];
  const add = (candidate: string, used: RepairFix[]): void => {
    if (
      !sameText(candidate, address) &&
      !candidates.some((c) => sameText(c.address, candidate))
    ) {
      candidates.push({ address: candidate, fixes: [...new Set(used)] });
    }
  };
  add(base, fixes);
  const range = firstOfRange(base);
  if (range !== base) add(range, [...fixes, "houseNumberRange"]);
  const umlaut = umlauts(range);
  if (umlaut !== range) {
    add(umlaut, [
      ...fixes,
      ...(range !== base ? (["houseNumberRange"] as const) : []),
      "umlauts",
    ]);
  }
  return candidates;
}

// --- Optional AI suggestion ------------------------------------------------

/** Rows per AI request. */
export const ADDRESS_REPAIR_MAX_ROWS = 50;
export const ADDRESS_MAX_CHARS = 300;

export const AddressRepairRowSchema = z.object({
  /** Opaque row id of the import preview. */
  id: z.string().min(1).max(100),
  address: z.string().trim().min(1).max(ADDRESS_MAX_CHARS),
});
export type AddressRepairRow = z.infer<typeof AddressRepairRowSchema>;

/** What the model answers, before `cleanRepairSuggestions`. */
export const AddressRepairAnswerSchema = z.object({
  repairs: z
    .array(z.object({ id: z.string(), address: z.string() }))
    .max(ADDRESS_REPAIR_MAX_ROWS * 2),
});

/** The thrown message (prefix) when a cloud run lacks its opt-in. */
export const ADDRESS_REPAIR_CONSENT_REQUIRED =
  "ADDRESS_REPAIR_CONSENT_REQUIRED";

/**
 * Where an AI repair would go. "local": a model on this computer, allowed
 * by default. "cloud": a provider elsewhere, or a cloud model a local
 * Ollama forwards to, allowed only with the per-run opt-in that names
 * `origin`. "off": no provider, or the machine-wide
 * policy forbids AI or allows only local models and the provider is not.
 */
export type AiRepairRoute =
  | { kind: "off" }
  | { kind: "local" }
  | { kind: "cloud"; provider: LlmSettings["provider"]; origin: string };

export function aiRepairRoute(
  llm: LlmSettings | undefined,
  policy: ManagedPolicy,
  /** Where a local server forwards the model, as the server reported it. */
  remoteOrigin?: string | null,
): AiRepairRoute {
  if (!llm?.model.trim() || policy.ai?.mode === "off") return { kind: "off" };
  const origin =
    llm.provider === "local"
      ? "http://localhost"
      : llmEndpointOrigin(llm.provider, llm.baseUrl);
  if (!origin) return { kind: "off" };
  if (llm.provider === "local" || isLoopbackUrl(origin)) {
    const remote =
      remoteOrigin ??
      (isOllamaCloudModel(llm.model) ? OLLAMA_CLOUD_ORIGIN : null);
    if (!remote) return { kind: "local" };
    if (policy.ai?.mode === "local-only") return { kind: "off" };
    return { kind: "cloud", provider: llm.provider, origin: remote };
  }
  if (policy.ai?.mode === "local-only") return { kind: "off" };
  return { kind: "cloud", provider: llm.provider, origin };
}

/**
 * Whether a run may send addresses: always to a local model, to a cloud
 * provider only with an opt-in for exactly its origin.
 */
export function aiRepairAllowed(
  route: AiRepairRoute,
  consentOrigin: string | undefined,
): boolean {
  if (route.kind === "local") return true;
  if (route.kind === "cloud") return consentOrigin === route.origin;
  return false;
}

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .split(/[^\p{L}]+/u)
      .filter((w) => w.length >= 4),
  );
}

/**
 * A suggestion must stay with the row: it keeps the postcode when the
 * original has one, else shares the town or at least one longer word with
 * it. A model that answers with another place is dropped.
 */
export function plausibleRepair(original: string, suggestion: string): boolean {
  const postcode = postcodeOf(original);
  if (postcode) return postcodeOf(suggestion) === postcode;
  const town = townOf(original);
  if (town && words(suggestion).has([...words(town)][0] ?? "")) return true;
  const before = words(original);
  return [...words(suggestion)].some((w) => before.has(w));
}

/**
 * The model's answer, cleaned: known ids only, the first answer per id,
 * trimmed and shortened, different from the original and plausible.
 */
export function cleanRepairSuggestions(
  rows: readonly AddressRepairRow[],
  repairs: ReadonlyArray<{ id: string; address: string }>,
): AddressRepairRow[] {
  const byId = new Map(rows.map((r) => [r.id, r.address]));
  const seen = new Set<string>();
  const out: AddressRepairRow[] = [];
  for (const repair of repairs) {
    const original = byId.get(repair.id);
    if (original == null || seen.has(repair.id)) continue;
    const address = repair.address
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    seen.add(repair.id);
    if (
      !address ||
      address.length > ADDRESS_MAX_CHARS ||
      sameText(address, original) ||
      !plausibleRepair(original, address)
    ) {
      continue;
    }
    out.push({ id: repair.id, address });
  }
  return out;
}
