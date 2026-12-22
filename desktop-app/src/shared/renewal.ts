import {
  CONTRACT_FIELDS,
  type AnalyzedDealership,
  type ContractField,
  type DealershipChange,
  type DealershipInput,
} from "./types";
import { addressKey, businessNameKey } from "./name-normalize";
import type { SiteAnswer } from "./site-questions";

/**
 * Renewal import ("Bestand aktualisieren"): rows of a new file are matched
 * to the sites already in the portfolio, and the matched sites get the
 * file's contract data (declared value, the site's own value per vehicle
 * where the file carries one, limit, deductible, business type, group,
 * sales partner, sub-portfolio, a deductible kept as text, the declared
 * vehicle count) and its yes/no hail-protection answers. Boundaries, vehicle counts, manual
 * corrections, notes and review decisions stay. Pure and deterministic, so
 * the preview and the import read the same result.
 *
 * Matching is explicit and shown per row, in this order:
 * 1. the same contract number / site ID (the optional import field
 *    `contractId`, a stable key from the customer's own system),
 * 2. the same id (a portfolio file or a file that carries the app's ids),
 * 3. the same normalised address (`addressKey`; ties broken by name),
 * 4. the same normalised business name (`businessNameKey`).
 * A step with several candidates matches nothing ("ambiguous"): a chain's
 * branches must not be merged by guess. Each site is matched at most once.
 */

export type RenewalMatchBy = "contractId" | "id" | "address" | "name";

export type RenewalMatch =
  | { kind: "matched"; existingId: string; by: RenewalMatchBy }
  | {
      kind: "ambiguous";
      by: Exclude<RenewalMatchBy, "id" | "contractId">;
      count: number;
    }
  | { kind: "none" };

export type ContractValue = number | boolean | string;

export interface ContractFieldChange {
  field: ContractField;
  before?: ContractValue;
  after?: ContractValue;
}

/** The address without a leading "Name, " (some imports store it so). */
function bareAddress(d: { name: string; address?: string }): string {
  const prefix = `${d.name}, `;
  return d.address?.startsWith(prefix)
    ? d.address.slice(prefix.length)
    : (d.address ?? "");
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (!k) continue;
    map.set(k, [...(map.get(k) ?? []), item]);
  }
  return map;
}

/** Contract id as a comparison key: trimmed, case-insensitive. */
function contractKey(d: { contractId?: string }): string {
  return d.contractId?.trim().toLowerCase() ?? "";
}

/** Matches every file row to at most one existing site (see above). */
export function matchRenewalRows(
  rows: DealershipInput[],
  existing: DealershipInput[],
): RenewalMatch[] {
  const claimed = new Set<string>();
  const result: RenewalMatch[] = rows.map(() => ({ kind: "none" }));
  const byId = new Map(existing.map((d) => [d.id, d]));
  const byAddress = groupBy(existing, (d) => addressKey(bareAddress(d)));
  const byName = groupBy(existing, (d) => businessNameKey(d.name));

  // Pass 0: the contract number / site ID. A key that several stored sites
  // (or several rows) share is no key: those rows fall through to the
  // next steps.
  const byContract = groupBy(existing, contractKey);
  const rowsPerContract = groupBy(rows, contractKey);
  rows.forEach((row, index) => {
    const key = contractKey(row);
    if (!key || (rowsPerContract.get(key)?.length ?? 0) > 1) return;
    const candidates = byContract.get(key) ?? [];
    if (candidates.length !== 1 || claimed.has(candidates[0].id)) return;
    claimed.add(candidates[0].id);
    result[index] = {
      kind: "matched",
      existingId: candidates[0].id,
      by: "contractId",
    };
  });

  // Pass 1: ids. Runs for every row first, so an id match is never taken
  // by an earlier row's address or name match.
  rows.forEach((row, index) => {
    if (result[index].kind === "matched") return;
    const hit = byId.get(row.id);
    if (hit && !claimed.has(hit.id)) {
      claimed.add(hit.id);
      result[index] = { kind: "matched", existingId: hit.id, by: "id" };
    }
  });

  // Pass 2: address, a tie broken by the name.
  rows.forEach((row, index) => {
    if (result[index].kind === "matched") return;
    const key = addressKey(bareAddress(row));
    if (!key) return;
    let candidates = (byAddress.get(key) ?? []).filter(
      (d) => !claimed.has(d.id),
    );
    if (candidates.length > 1) {
      const name = businessNameKey(row.name);
      const sameName = candidates.filter(
        (d) => businessNameKey(d.name) === name,
      );
      if (sameName.length > 0) candidates = sameName;
    }
    if (candidates.length === 1) {
      claimed.add(candidates[0].id);
      result[index] = {
        kind: "matched",
        existingId: candidates[0].id,
        by: "address",
      };
    } else if (candidates.length > 1) {
      result[index] = {
        kind: "ambiguous",
        by: "address",
        count: candidates.length,
      };
    }
  });

  // Pass 3: name, only where the address step found nothing at all.
  rows.forEach((row, index) => {
    if (result[index].kind !== "none") return;
    const candidates = (byName.get(businessNameKey(row.name)) ?? []).filter(
      (d) => !claimed.has(d.id),
    );
    if (candidates.length === 1) {
      claimed.add(candidates[0].id);
      result[index] = {
        kind: "matched",
        existingId: candidates[0].id,
        by: "name",
      };
    } else if (candidates.length > 1) {
      result[index] = {
        kind: "ambiguous",
        by: "name",
        count: candidates.length,
      };
    }
  });
  return result;
}

/**
 * What a renewal changes at one site: every contract field the file row
 * carries a value for and that differs from the stored one. A field the
 * file leaves empty keeps the stored value (an empty cell is no removal).
 *
 * The deductible is one term in two forms, an amount or a text the app
 * cannot calculate with. A row that states only one of them replaces the
 * other: last year's 2,500 € must not stay in the net view when the file
 * now says "10 % of the loss".
 */
export function contractChanges(
  current: DealershipInput,
  row: DealershipInput,
): ContractFieldChange[] {
  const changes: ContractFieldChange[] = [];
  for (const field of CONTRACT_FIELDS) {
    const after = row[field];
    if (after === undefined || after === null) continue;
    if (typeof after === "string" && after.trim() === "") continue;
    const before = current[field];
    if (before === after) continue;
    changes.push({
      field,
      ...(before !== undefined ? { before } : {}),
      after,
    });
  }
  const amount = row.deductibleEur != null;
  const text = Boolean(row.deductibleText?.trim());
  if (amount !== text) {
    const field = amount ? "deductibleText" : "deductibleEur";
    const before = current[field];
    if (before !== undefined) changes.push({ field, before });
  }
  return changes;
}

/** The file's answers that differ from what the last import stored. */
export function importedAnswerChanges(
  current: DealershipInput,
  row: DealershipInput,
): Array<{ before?: SiteAnswer; after: SiteAnswer }> {
  return (row.siteAnswers ?? []).flatMap((after) => {
    if (after.source !== "import") return [];
    const before = current.siteAnswers?.find(
      (a) => a.source === "import" && a.question === after.question,
    );
    if (before?.value === after.value) return [];
    return [{ ...(before ? { before } : {}), after }];
  });
}

/**
 * Portfolio sites no row of the file refers to: possible departures (sold,
 * cancelled). Pass every row of the file, not only the ticked ones. A site
 * that an ambiguous row may mean is not called missing. Listed for the
 * user to decide; the renewal never removes a site on its own.
 */
export function missingSites<T extends DealershipInput>(
  rows: DealershipInput[],
  matches: RenewalMatch[],
  existing: T[],
): T[] {
  const matched = new Set<string>();
  const addresses = new Set<string>();
  const names = new Set<string>();
  rows.forEach((row, index) => {
    const match = matches[index];
    if (match.kind === "matched") matched.add(match.existingId);
    else if (match.kind === "ambiguous" && match.by === "address")
      addresses.add(addressKey(bareAddress(row)));
    else if (match.kind === "ambiguous") names.add(businessNameKey(row.name));
  });
  return existing.filter(
    (d) =>
      !matched.has(d.id) &&
      !addresses.has(addressKey(bareAddress(d))) &&
      !names.has(businessNameKey(d.name)),
  );
}

/**
 * When a renewal changed the contract data after the review decision was
 * made: the date of the newest such renewal, else null. Derived from the
 * change history, so a renewal that changed nothing at the site does not
 * show, and neither do entries the history no longer keeps.
 */
export function renewedAfterReview(
  d: Pick<DealershipInput, "review" | "history">,
): string | null {
  const review = d.review;
  if (!review || review.status === "open") return null;
  const decided = Date.parse(review.at);
  return (
    d.history?.findLast(
      (entry) =>
        entry.kind === "contractChanged" &&
        entry.value === "renewal" &&
        Date.parse(entry.at) > decided,
    )?.at ?? null
  );
}

/** The change-history entries of a renewal (one per changed field). */
export function renewalHistory(
  changes: ContractFieldChange[],
): Array<Omit<DealershipChange, "at">> {
  return changes.map((change) => ({
    kind: "contractChanged",
    field: change.field,
    value: "renewal",
    ...(change.before !== undefined ? { before: change.before } : {}),
    ...(change.after !== undefined ? { after: change.after } : {}),
  }));
}

/**
 * Applies the contract changes to a stored site. Everything else (id,
 * name, address, coordinates, boundary, detection, risk, notes, review,
 * history) is left as it is; the caller appends the history entries and
 * rescores when the declared value changed.
 */
export function applyContractChanges<T extends DealershipInput>(
  current: T,
  changes: ContractFieldChange[],
): T {
  if (changes.length === 0) return current;
  const next = { ...current } as Record<string, unknown>;
  for (const change of changes) next[change.field] = change.after;
  return next as T;
}

/** Whether a change needs the hail EAL recomputed (exposure basis). */
export function changesExposure(changes: ContractFieldChange[]): boolean {
  return changes.some(
    (change) =>
      change.field === "assetValue" || change.field === "vehicleValueEur",
  );
}

export interface RenewalPlan {
  /** Existing sites with their changes (possibly none). */
  updates: Array<{
    existing: AnalyzedDealership;
    row: DealershipInput;
    by: RenewalMatchBy;
    changes: ContractFieldChange[];
  }>;
  /** Rows without a match: added as new sites. */
  fresh: DealershipInput[];
  /** Rows matching several sites: left out, listed in the preview. */
  ambiguous: DealershipInput[];
}

/**
 * Splits the ticked rows of a renewal into updates, new sites and ties.
 * `confirmed` (row id → site id) carries the matches the preview showed, so
 * the import updates exactly those sites even when unticked rows changed
 * what a fresh match would find; rows not in it count as new.
 */
export function planRenewal(
  rows: DealershipInput[],
  existing: AnalyzedDealership[],
  confirmed?: Record<string, { existingId: string; by: RenewalMatchBy }>,
): RenewalPlan {
  const byId = new Map(existing.map((d) => [d.id, d]));
  const matches: RenewalMatch[] = confirmed
    ? rows.map((row) => {
        const match = confirmed[row.id];
        return match && byId.has(match.existingId)
          ? { kind: "matched", ...match }
          : { kind: "none" };
      })
    : matchRenewalRows(rows, existing);
  const plan: RenewalPlan = { updates: [], fresh: [], ambiguous: [] };
  rows.forEach((row, index) => {
    const match = matches[index];
    if (match.kind === "matched") {
      const site = byId.get(match.existingId);
      if (!site) return;
      plan.updates.push({
        existing: site,
        row,
        by: match.by,
        changes: contractChanges(site, row),
      });
    } else if (match.kind === "ambiguous") {
      plan.ambiguous.push(row);
    } else {
      plan.fresh.push(row);
    }
  });
  return plan;
}

/**
 * History entries of a manual edit of contract fields: every field in the
 * patch whose value differs, a cleared field included. The business type
 * keeps its own entry kind (`businessTypeChanged`).
 */
export function editHistory(
  current: DealershipInput,
  patch: Partial<DealershipInput>,
): Array<Omit<DealershipChange, "at">> {
  const entries: Array<Omit<DealershipChange, "at">> = [];
  for (const field of CONTRACT_FIELDS) {
    if (field === "insured" || !(field in patch)) continue;
    const before = current[field];
    const after = patch[field];
    if (before === after) continue;
    entries.push({
      kind: "contractChanged",
      field,
      ...(before !== undefined ? { before } : {}),
      ...(after !== undefined ? { after } : {}),
    });
  }
  return entries;
}
