import { z } from "zod";
import { ContractFieldSchema, type ContractField } from "./types/dealership";
import type { AnalyzedDealership, DealershipInput } from "./types";
import { RunIdSchema } from "./agent-runs";
import {
  SiteQuestionIdSchema,
  isValidValue,
  resolveAnswer,
} from "./site-questions";

/**
 * Proposed changes (docs/agentic-workflows.md): a rule of the app, the AI or
 * another program may suggest a change, only a person puts it into force. A
 * proposal names the value it was made for; when that value has changed
 * since, the proposal is out of date and can no longer be accepted.
 *
 * Never a proposal: the underwriting decision, "reviewed", parameters and
 * deleting a location. Lot boundaries and vehicle counts are decided on the
 * image (BoundarySheetDialog), not in this list.
 */
export const PROPOSAL_SOURCES = ["rule", "ai", "agent"] as const;
export const PROPOSAL_STATUSES = [
  "open",
  "accepted",
  "rejected",
  "undone",
] as const;

const Text = z.string().trim().min(1).max(300);

export const ProposalChangeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("address"),
    address: Text,
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    /** Hit on the house itself; a street or place is only near it. */
    exact: z.boolean(),
  }),
  z.object({
    kind: z.literal("contract"),
    field: ContractFieldSchema,
    value: z.union([z.number(), z.string().max(200), z.boolean()]),
  }),
  z.object({
    kind: z.literal("dealerAnswer"),
    question: SiteQuestionIdSchema,
    value: z.string().max(20),
    /** The dealer's own words the value was read from. */
    quote: z.string().max(500).optional(),
  }),
  z.object({ kind: z.literal("reanalyse") }),
]);
export type ProposalChange = z.infer<typeof ProposalChangeSchema>;

export const ProposalSchema = z.object({
  id: z.string().min(1).max(80),
  runId: RunIdSchema.optional(),
  siteId: z.string().min(1).max(200),
  at: z.string().max(40),
  source: z.enum(PROPOSAL_SOURCES),
  /** The model or the calling program, as it names itself. */
  by: z.string().max(200).optional(),
  change: ProposalChangeSchema,
  /** Why, in the words of whoever proposed it. Shown, never acted on. */
  reason: z.string().max(300).optional(),
  /** The current value the proposal was made for (`proposalBasis`). */
  basis: z.string().max(500),
  status: z.enum(PROPOSAL_STATUSES),
  decidedAt: z.string().max(40).optional(),
  /** Short name of whoever decided. */
  editor: z.string().max(40).optional(),
  /** The value before it was accepted, for the undo. */
  before: z
    .object({
      value: z.union([z.number(), z.string().max(300), z.boolean()]).nullable(),
      lat: z.number().optional(),
      lon: z.number().optional(),
    })
    .optional(),
});
export type Proposal = z.infer<typeof ProposalSchema>;

/** Kept with a portfolio; open ones are never dropped for older decided ones. */
export const PROPOSALS_MAX = 2_000;

type Target = AnalyzedDealership | DealershipInput;

/** The value a change replaces, as a text two states can be compared by. */
export function proposalBasis(change: ProposalChange, target: Target): string {
  const value = ((): unknown => {
    switch (change.kind) {
      case "address":
        return [target.address ?? null, target.lat ?? null, target.lon ?? null];
      case "contract":
        return target[change.field] ?? null;
      case "dealerAnswer":
        return (
          target.siteAnswers?.find(
            (a) => a.question === change.question && a.source === "dealer",
          )?.value ?? null
        );
      case "reanalyse":
        return "risk" in target ? (target.risk?.computedAt ?? null) : null;
    }
  })();
  return JSON.stringify(value).slice(0, 500);
}

/** True when the value the proposal was made for is no longer there. */
export function isStale(
  proposal: Pick<Proposal, "change" | "basis">,
  target: Target | undefined,
): boolean {
  return !target || proposalBasis(proposal.change, target) !== proposal.basis;
}

const TEXT_FIELDS: ReadonlySet<ContractField> = new Set([
  "deductibleText",
  "group",
  "salesPartner",
  "subPortfolio",
  "contractId",
]);

/** Whether the value fits its field; the schema only knows the types. */
export function isValidChange(change: ProposalChange): boolean {
  if (change.kind === "dealerAnswer")
    return isValidValue(change.question, change.value);
  if (change.kind !== "contract") return true;
  if (change.field === "insured") return typeof change.value === "boolean";
  if (TEXT_FIELDS.has(change.field))
    return typeof change.value === "string" && change.value.trim() !== "";
  if (typeof change.value !== "number" || !Number.isFinite(change.value))
    return false;
  return change.field === "declaredVehicles"
    ? Number.isInteger(change.value) && change.value >= 0
    : change.value >= 0;
}

/**
 * Whether proposals of this kind may be accepted together. Only what the
 * app's own rules found with certainty, and a new analysis, which keeps every
 * correction made by hand. What the AI or another program suggests is
 * decided one by one: how often it is right has not been measured.
 */
export function acceptableTogether(
  p: Pick<Proposal, "source" | "change">,
): boolean {
  if (p.change.kind === "reanalyse") return true;
  return p.source === "rule" && p.change.kind === "address" && p.change.exact;
}

/** A new analysis replaces the result; there is nothing to put back. */
export function canUndo(
  p: Pick<Proposal, "status" | "change" | "before">,
): boolean {
  return (
    p.status === "accepted" &&
    p.change.kind !== "reanalyse" &&
    p.before !== undefined
  );
}

/**
 * Adds proposals. One for the same change to the same location replaces an
 * open older one, a suggestion the user rejected does not come back while
 * its basis is the same, and one that would change nothing is left out.
 */
export function withProposals(
  existing: readonly Proposal[],
  incoming: readonly Proposal[],
): Proposal[] {
  const slot = (p: Proposal): string => {
    const c = p.change;
    const part =
      c.kind === "contract"
        ? c.field
        : c.kind === "dealerAnswer"
          ? c.question
          : "";
    return `${p.siteId}|${c.kind}|${part}`;
  };
  const same = (a: Proposal, b: Proposal): boolean =>
    slot(a) === slot(b) &&
    a.basis === b.basis &&
    JSON.stringify(a.change) === JSON.stringify(b.change);
  let next = [...existing];
  for (const p of incoming) {
    if (!isValidChange(p.change)) continue;
    if (next.some((o) => o.status === "rejected" && same(o, p))) continue;
    next = next.filter((o) => o.status !== "open" || slot(o) !== slot(p));
    next.push(p);
  }
  let surplus = next.length - PROPOSALS_MAX;
  if (surplus <= 0) return next;
  return next.filter((p) => p.status === "open" || surplus-- <= 0);
}

/** What the location says today, for showing old → new. */
export function currentValue(
  change: ProposalChange,
  target: Target,
): string | number | boolean | null {
  switch (change.kind) {
    case "address":
      return target.address ?? null;
    case "contract":
      return target[change.field] ?? null;
    case "dealerAnswer":
      return resolveAnswer(target.siteAnswers, change.question).value;
    case "reanalyse":
      return null;
  }
}
