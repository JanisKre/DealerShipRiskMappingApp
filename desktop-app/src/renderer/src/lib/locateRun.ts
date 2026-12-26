import { create } from "zustand";
import { NO_USAGE, type RunRecord } from "@shared/agent-runs";
import { postcodeOf, townOf } from "@shared/address-parts";
import {
  proposalBasis,
  type Proposal,
  type ProposalChange,
} from "@shared/proposals";
import type { DealershipInput } from "@shared/types";
import { unlocatedRows } from "@shared/unlocated-rows";
import {
  acceptableInGroup,
  ruleRepair,
  type RowRepair,
} from "@renderer/components/upload/rowRepair";
import { useAppStore } from "@renderer/store/appStore";
import { portfolioGeneration } from "@renderer/store/app/runtime";

/**
 * Finds places for imported rows whose address was not found
 * (docs/agentic-workflows.md, "Clearing addresses"). Fixed rules only: the
 * repair rules of the import preview, then the business by its name in the
 * town of the file. Every hit becomes a proposal; no row changes here. The AI
 * may be asked afterwards for what is left, with its own consent.
 */

interface LocateRunState {
  running: boolean;
  done: number;
  total: number;
  stopRequested: boolean;
}
export const useLocateRunStore = create<LocateRunState>(() => ({
  running: false,
  done: 0,
  total: 0,
  stopRequested: false,
}));

export interface PlaceHit {
  label: string;
  lat: number;
  lon: number;
}
export type FindPlaces = (query: string, name?: string) => Promise<PlaceHit[]>;

/** Rows that say nothing about which business it is. */
const GENERIC = new Set([
  "auto",
  "autohaus",
  "autohandel",
  "automobile",
  "autozentrum",
  "gmbh",
  "gruppe",
  "center",
  "kraftfahrzeuge",
  "motors",
]);

function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^\p{L}\d]+/u)
    .filter((w) => w.length >= 4 && !GENERIC.has(w));
}

/**
 * Whether a hit found by name is this business: every telling word of the
 * name is in the hit's own name, and the postcode of the file, when there is
 * one, is the hit's.
 */
export function isNamedHit(row: DealershipInput, label: string): boolean {
  const words = nameWords(row.name);
  const [title = ""] = label.toLowerCase().split(",");
  const postcode = postcodeOf(row.address);
  return (
    words.length > 0 &&
    words.every((w) => title.includes(w)) &&
    (!postcode || label.includes(postcode))
  );
}

export interface PlaceFound {
  change: Extract<ProposalChange, { kind: "address" }>;
  /** What found it, as a code the list words. */
  how: "rules" | "name" | "ai";
}

/** The place of a repair the geocoder confirmed. */
function placeOf(
  repair: RowRepair,
  hits: ReadonlyMap<string, PlaceHit>,
): PlaceFound["change"] | null {
  const hit = hits.get(repair.to);
  if (!hit) return null;
  return {
    kind: "address",
    address: repair.to.slice(0, 300),
    lat: hit.lat,
    lon: hit.lon,
    exact: acceptableInGroup(repair),
  };
}

export async function findPlace(
  row: DealershipInput,
  find: FindPlaces,
  cancelled: () => boolean = () => false,
): Promise<PlaceFound | null> {
  const address = row.address?.trim();
  const hits = new Map<string, PlaceHit>();
  if (address) {
    const repair = await ruleRepair(
      address,
      async (query) => {
        const [hit] = await find(query, row.name);
        if (hit) hits.set(query, hit);
        return hit?.label ?? null;
      },
      cancelled,
    );
    const change = repair && placeOf(repair, hits);
    if (change) return { change, how: "rules" };
  }
  if (cancelled()) return null;
  const town = townOf(row.address);
  const postcode = postcodeOf(row.address);
  // The analysis already searched name and address together; without the
  // street, a business that moved or is mapped under its name is found.
  if (!town && !postcode) return null;
  const where = [postcode, town].filter(Boolean).join(" ");
  const [hit] = await find(`${row.name}, ${where}`, row.name);
  if (!hit || !isNamedHit(row, hit.label)) return null;
  return {
    change: {
      kind: "address",
      address: hit.label.slice(0, 300),
      lat: hit.lat,
      lon: hit.lon,
      // The same name in the same town, but not the address of the file.
      exact: false,
    },
    how: "name",
  };
}

export function addressProposal(
  row: DealershipInput,
  found: PlaceFound,
  runId?: string,
): Proposal {
  return {
    id: crypto.randomUUID(),
    ...(runId ? { runId } : {}),
    siteId: row.id,
    at: new Date().toISOString(),
    source: found.how === "ai" ? "ai" : "rule",
    change: found.change,
    reason: found.how,
    basis: proposalBasis(found.change, row),
    status: "open",
  };
}

/**
 * Rows whose address was not found and that have no open proposal yet;
 * `only` limits them to these ids.
 */
export function rowsToLocate(only?: readonly string[]): DealershipInput[] {
  const s = useAppStore.getState();
  const proposed = new Set(
    s.proposals.filter((p) => p.status === "open").map((p) => p.siteId),
  );
  return unlocatedRows({
    dealerships: s.dealerships,
    pendingAnalysis: s.pendingAnalysis,
    pendingErrors: s.analysisErrors,
  }).flatMap(({ input, reason }) =>
    reason === "notFound" &&
    !proposed.has(input.id) &&
    (!only || only.includes(input.id))
      ? [input]
      : [],
  );
}

export function stopLocateRun(): void {
  if (useLocateRunStore.getState().running)
    useLocateRunStore.setState({ stopRequested: true });
}

/**
 * Runs the search over the open rows; resolves to the number of proposals.
 * A resumed run keeps its id: rows with a proposal are not searched again.
 */
export async function startLocateRun(
  resume?: RunRecord,
  find: FindPlaces = (query, name) => window.api.geocode(query, name),
  only?: readonly string[],
): Promise<number> {
  const store = useLocateRunStore;
  if (store.getState().running) return 0;
  const rows = rowsToLocate(only);
  if (rows.length === 0) return 0;
  const generation = portfolioGeneration();
  const app = useAppStore.getState;
  const now = (): string => new Date().toISOString();
  const start = now();
  let run: RunRecord = resume
    ? { ...resume, status: "running", total: resume.done + rows.length }
    : {
        id: crypto.randomUUID(),
        kind: "locate",
        status: "running",
        startedAt: start,
        updatedAt: start,
        startedBy: "person",
        ai: false,
        done: 0,
        total: rows.length,
        usage: NO_USAGE,
      };
  const current = (): boolean => generation === portfolioGeneration();
  const update = (patch: Partial<RunRecord>): void => {
    if (!current()) return;
    run = { ...run, ...patch, updatedAt: now() };
    app().recordRun(run);
  };
  update({});
  store.setState({
    running: true,
    done: 0,
    total: rows.length,
    stopRequested: false,
  });
  let found = 0;
  let failed = 0;
  let stopped = false;
  try {
    for (const row of rows) {
      if (store.getState().stopRequested) {
        stopped = true;
        break;
      }
      if (!current()) return found;
      try {
        const place = await findPlace(
          row,
          find,
          () => store.getState().stopRequested,
        );
        if (place && current())
          found += await app().addProposals([
            addressProposal(row, place, run.id),
          ]);
      } catch (error) {
        // One search that failed (network) must not end the others.
        failed++;
        console.error(`Searching a place for ${row.id} failed:`, error);
      }
      store.setState((s) => ({ done: s.done + 1 }));
      update({ done: run.done + 1 });
    }
    update({
      status: stopped ? "paused" : "finished",
      ...(stopped ? {} : { finishedAt: now() }),
      result: {
        found: (run.result?.found ?? 0) + found,
        failed: (run.result?.failed ?? 0) + failed,
      },
    });
    if (current()) await app().saveSession();
    return found;
  } finally {
    store.setState({ running: false, stopRequested: false });
  }
}
