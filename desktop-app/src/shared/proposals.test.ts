import { describe, expect, it } from "vitest";
import {
  PROPOSALS_MAX,
  ProposalChangeSchema,
  acceptableTogether,
  canUndo,
  currentValue,
  isStale,
  isValidChange,
  proposalBasis,
  withProposals,
  type Proposal,
  type ProposalChange,
} from "./proposals";
import type { AnalyzedDealership } from "./types";

const site = {
  id: "s",
  name: "S",
  address: "Alte Str. 1",
  lat: 48,
  lon: 11,
  deductibleEur: 1000,
  risk: { computedAt: "2026-12-01T00:00:00Z" },
} as unknown as AnalyzedDealership;

const address: ProposalChange = {
  kind: "address",
  address: "Alte Straße 1",
  lat: 48.1,
  lon: 11.1,
  exact: true,
};
const contract = (value: number | string | boolean): ProposalChange => ({
  kind: "contract",
  field: "deductibleEur",
  value,
});

const proposal = (
  id: string,
  change: ProposalChange,
  extra: Partial<Proposal> = {},
): Proposal => ({
  id,
  siteId: "s",
  at: "2026-12-02T00:00:00Z",
  source: "agent",
  change,
  basis: proposalBasis(change, site),
  status: "open",
  ...extra,
});

describe("proposed changes", () => {
  it("has no kind for a decision, a review, parameters or deleting", () => {
    for (const kind of ["reviewed", "decision", "parameters", "delete"])
      expect(ProposalChangeSchema.safeParse({ kind }).success).toBe(false);
    expect(
      ProposalChangeSchema.safeParse({
        kind: "contract",
        field: "reviewDecision",
        value: "accept",
      }).success,
    ).toBe(false);
  });

  it("is out of date once the value it was made for has changed", () => {
    const p = proposal("p", contract(500));
    expect(isStale(p, site)).toBe(false);
    expect(isStale(p, { ...site, deductibleEur: 750 })).toBe(true);
    expect(isStale(p, { ...site, address: "elsewhere" })).toBe(false);
    expect(isStale(p, undefined)).toBe(true);
  });

  it("checks a value against its field", () => {
    expect(isValidChange(contract(500))).toBe(true);
    expect(isValidChange(contract(-1))).toBe(false);
    expect(isValidChange(contract("500"))).toBe(false);
    expect(
      isValidChange({
        kind: "contract",
        field: "declaredVehicles",
        value: 1.5,
      }),
    ).toBe(false);
    expect(
      isValidChange({ kind: "contract", field: "insured", value: true }),
    ).toBe(true);
    expect(
      isValidChange({ kind: "contract", field: "group", value: " " }),
    ).toBe(false);
  });

  it("lets only certain rule hits and new analyses be accepted together", () => {
    const by = (
      source: Proposal["source"],
      change: ProposalChange,
    ): Pick<Proposal, "source" | "change"> => ({ source, change });
    expect(acceptableTogether(by("rule", address))).toBe(true);
    expect(acceptableTogether(by("rule", { ...address, exact: false }))).toBe(
      false,
    );
    expect(acceptableTogether(by("ai", address))).toBe(false);
    expect(acceptableTogether(by("agent", contract(1)))).toBe(false);
    expect(acceptableTogether(by("ai", { kind: "reanalyse" }))).toBe(true);
  });

  it("replaces an open one and does not bring back a rejected one", () => {
    const first = proposal("1", contract(500));
    const second = proposal("2", contract(600));
    expect(withProposals([first], [second]).map((p) => p.id)).toEqual(["2"]);
    const rejected = { ...first, status: "rejected" as const };
    expect(withProposals([rejected], [proposal("3", contract(500))])).toEqual([
      rejected,
    ]);
    // For a changed value it is a new question.
    expect(
      withProposals(
        [rejected],
        [proposal("4", contract(500), { basis: "other" })],
      ),
    ).toHaveLength(2);
    expect(withProposals([], [proposal("5", contract(-5))])).toEqual([]);
  });

  it("drops decided ones beyond the limit, never open ones", () => {
    const old = Array.from({ length: PROPOSALS_MAX }, (_, i) =>
      proposal(`o${i}`, contract(i), {
        siteId: `s${i}`,
        status: i === 0 ? "open" : "accepted",
      }),
    );
    const next = withProposals(old, [proposal("new", contract(1))]);
    expect(next).toHaveLength(PROPOSALS_MAX);
    expect(next[0].id).toBe("o0");
    expect(next[1].id).toBe("o2");
  });

  it("offers an undo only where something can be put back", () => {
    expect(
      canUndo(
        proposal("p", contract(1), {
          status: "accepted",
          before: { value: null },
        }),
      ),
    ).toBe(true);
    expect(
      canUndo(proposal("p", { kind: "reanalyse" }, { status: "accepted" })),
    ).toBe(false);
  });

  it("shows today's value", () => {
    expect(currentValue(contract(1), site)).toBe(1000);
    expect(currentValue(address, site)).toBe("Alte Str. 1");
    expect(currentValue({ kind: "reanalyse" }, site)).toBeNull();
  });
});
