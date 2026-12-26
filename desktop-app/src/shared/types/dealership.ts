/**
 * Dealership input data: the imported or entered location, its contract
 * fields, change history and the underwriter's review decision.
 */
import { z } from "zod";
import {
  DEALERSHIP_HISTORY_SCHEMA_MAX,
  DEALERSHIP_NOTES_MAX_LENGTH,
  EDITOR_SHORT_NAME_MAX_LENGTH,
  REVIEW_REASON_MAX_LENGTH,
} from "../constants";
import { DealerCasesSchema } from "../dealer-case";
import { AnswerSourceSchema, SiteAnswersSchema } from "../site-questions";
import { isHttpWebsiteUrl, WEBSITE_SOURCES } from "../website";
import { NatCatAssessmentSchema } from "./evidence";

// --- Dealership (input data) ------------------------------------------

/**
 * One entry of a location's change history: what a person (or a new
 * analysis) changed, and when. Kept with the portfolio for traceability.
 */
export const DealershipChangeKindSchema = z.enum([
  "analyzed",
  "boundaryConfirmed",
  "boundaryChanged",
  "vehicleCountChanged",
  "vehiclesReviewed",
  "businessTypeChanged",
  /** The underwriter marked the location's open review points as checked. */
  "reviewed",
  /** A confirmation or "reviewed" was taken back right after ("Undo"). */
  "reviewUndone",
  /**
   * A contract field changed (by hand or by a renewal import): `field`
   * names it, `before`/`after` hold the old and new value.
   */
  "contractChanged",
  /** The underwriter's own review decision changed (`value` = new status). */
  "reviewStatusChanged",
  /**
   * The underwriter entered, changed or cleared an answer to a site
   * question: `value` = question id, `before`/`after` the answers. Answers
   * of the image model are not logged; they carry their own model and date.
   */
  "siteAnswerChanged",
  /**
   * The underwriter corrected the address or position: `before`/`after`
   * hold the addresses (or coordinates), `movedM` the distance
   * (shared/relocation.ts).
   */
  "locationChanged",
]);
export type DealershipChangeKind = z.infer<typeof DealershipChangeKindSchema>;

/**
 * `value` of a `vehicleCountChanged` entry whose detector count was
 * replaced by a count on another aerial image (or put back by its undo),
 * as opposed to a manual count, which carries no `value`.
 */
export const IMAGERY_RECOUNT = "imagery";

/**
 * Contract fields whose changes the history records (`contractChanged`).
 * `vehicleValueEur` (the site's own value per vehicle) is one of them: it
 * moves the exposure as much as the declared value does.
 */
export const CONTRACT_FIELDS = [
  "assetValue",
  "vehicleValueEur",
  "productLimitEur",
  "deductibleEur",
  "deductibleText",
  "declaredVehicles",
  "insured",
  "group",
  "salesPartner",
  "subPortfolio",
  "contractId",
] as const;
export const ContractFieldSchema = z.enum(CONTRACT_FIELDS);
export type ContractField = z.infer<typeof ContractFieldSchema>;

/** A recorded value of a contract field: an amount, a flag or a text. */
const ChangeValueSchema = z.union([
  z.number(),
  z.boolean(),
  z.string().max(200),
]);

/**
 * What a change came from. `person`: typed or clicked in the app. `rule`:
 * the app's own rules. `ai`: an AI suggestion. `agent`: another program
 * through the agent gateway. Suggestions carry the short name of whoever
 * accepted them as `editor`.
 */
export const CHANGE_ORIGINS = ["person", "rule", "ai", "agent"] as const;
export type ChangeOrigin = (typeof CHANGE_ORIGINS)[number];

export const DealershipChangeSchema = z.object({
  at: z.string().max(40),
  kind: DealershipChangeKindSchema,
  /** Boundary provider/source, or "existing"/"new" for the business type. */
  value: z.string().max(80).optional(),
  /** Boundary area in m². */
  area: z.number().nonnegative().optional(),
  /** Vehicle count before and after. */
  from: z.number().int().nonnegative().optional(),
  to: z.number().int().nonnegative().optional(),
  /**
   * For a count made on another aerial image (`vehicleCountChanged` with
   * `value` "imagery"): the date of the image now counted on (capture
   * date, or the archive version's date when the capture date is unknown).
   */
  imageDate: z.string().max(40).optional(),
  /** The contract field a `contractChanged` entry is about. */
  field: ContractFieldSchema.optional(),
  /** Contract value before and after (absent = not set). */
  before: ChangeValueSchema.optional(),
  after: ChangeValueSchema.optional(),
  /** Metres between the old and the corrected point (`locationChanged`). */
  movedM: z.number().int().nonnegative().optional(),
  /** Whose answer a `siteAnswerChanged` entry is about. */
  answerSource: AnswerSourceSchema.optional(),
  /**
   * Short name of whoever made the change (the "Kürzel" from the settings;
   * the app is single-user and has no identity of its own).
   */
  editor: z.string().max(EDITOR_SHORT_NAME_MAX_LENGTH).optional(),
  /** Why, when the underwriter gave a reason. */
  reason: z.string().max(REVIEW_REASON_MAX_LENGTH).optional(),
  /** Absent: see `changeOrigin`. */
  origin: z.enum(CHANGE_ORIGINS).optional(),
  /** The run and the accepted proposal behind it (shared/proposals.ts). */
  runId: z.string().max(80).optional(),
  proposalId: z.string().max(80).optional(),
  /** `reviewed`: the review points that were open then. */
  openPoints: z.array(z.string().max(40)).max(20).optional(),
});
export type DealershipChange = z.infer<typeof DealershipChangeSchema>;

/**
 * Where a change came from. Without a mark it is a person's: every entry
 * but the analysis itself was written by an action in the app, also before
 * the mark existed (December 2026).
 */
export function changeOrigin(
  change: Pick<DealershipChange, "kind" | "origin">,
): ChangeOrigin {
  return change.origin ?? (change.kind === "analyzed" ? "rule" : "person");
}

/**
 * The underwriter's review status of a site: still open, write it, write
 * it with conditions, decline. The app never sets it on its own.
 */
export const REVIEW_STATUSES = [
  "open",
  "write",
  "conditions",
  "decline",
] as const;
export const ReviewStatusSchema = z.enum(REVIEW_STATUSES);
export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

export const ReviewDecisionSchema = z.object({
  status: ReviewStatusSchema,
  reason: z.string().max(REVIEW_REASON_MAX_LENGTH).optional(),
  editor: z.string().max(EDITOR_SHORT_NAME_MAX_LENGTH).optional(),
  /** ISO timestamp of the decision. */
  at: z.string().max(40),
});
export type ReviewDecision = z.infer<typeof ReviewDecisionSchema>;

/** Origin of a stored dealership website (see `WEBSITE_SOURCES`). */
export const WebsiteSourceSchema = z.enum(WEBSITE_SOURCES);

export const DealershipInputSchema = z.object({
  // Bounded: a 200 000-character name or id reached the services before.
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(2_000),
  address: z.string().max(2_000).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  /**
   * The position is only near the address: the geocoder knew the street or
   * the town, not the house number. Set by the analysis, which looks the
   * address up again next time; gone once a user places the site.
   */
  positionImprecise: z.boolean().optional(),
  /**
   * Declared value (sum insured, "Versicherungssumme") of the vehicles on
   * site, EUR. Sets the exposure only while no vehicle count exists (see
   * `exposureSource`); with a count it is compared with the counted
   * exposure (`declaredVsCounted`).
   */
  assetValue: z.number().nonnegative().optional(),
  /**
   * Mean value per vehicle at this site (EUR). Overrides the portfolio's
   * `vehicleValueCarEur` for this site's exposure and severity cap
   * (`siteRiskParameters`); unset uses the parameter.
   */
  vehicleValueEur: z.number().positive().max(10_000_000).optional(),
  // --- Portfolio membership (underwriting) --------------------------------
  /** Already insured / part of the book (vs. new customer/prospect). */
  insured: z.boolean().optional(),
  /** Sales partner / agency through which the contract runs. */
  salesPartner: z.string().optional(),
  /** Sub-portfolio / segment for grouping & filtering. */
  subPortfolio: z.string().optional(),
  /** Group/corporate membership (multiple locations of one customer). */
  group: z.string().optional(),
  /**
   * Contract number or site id from the customer's own system (optional
   * import field). A stable key: a renewal file is matched by it first.
   */
  contractId: z.string().trim().max(80).optional(),
  /**
   * Product limit / maximum indemnity (EUR) — hard coverage cap per
   * location.
   */
  productLimitEur: z.number().nonnegative().optional(),
  /**
   * Deductible per loss event (EUR). The screening EAL stays gross; the
   * net view (`siteNetHail`) subtracts it per event before the maximum
   * indemnity caps the loss.
   */
  deductibleEur: z.number().nonnegative().optional(),
  /**
   * A deductible the app cannot calculate with, as stated in the file
   * ("10 % des Schadens, min. 2.500 €"). Shown and exported, never used in
   * the net calculation.
   */
  deductibleText: z.string().max(120).optional(),
  /**
   * Vehicle count reported by the broker. Shown and exported next to the
   * count from the aerial image, not used in the EAL.
   */
  declaredVehicles: z.number().int().nonnegative().optional(),
  /**
   * Free-text underwriting notes (observations, follow-ups). Never sent to
   * the LLM; exports include them only when the user opts in.
   */
  notes: z.string().max(DEALERSHIP_NOTES_MAX_LENGTH).optional(),
  /** ISO timestamp of the last notes change. */
  notesUpdatedAt: z.string().optional(),
  /**
   * The underwriter's own review decision for this site. A record of a
   * human decision, not a recommendation of the app; never sent to the LLM.
   */
  review: ReviewDecisionSchema.optional(),
  /**
   * Change history, oldest first. The store keeps the last
   * DEALERSHIP_HISTORY_MAX entries; the schema allows more so an older or
   * hand-edited portfolio still loads.
   */
  history: z
    .array(DealershipChangeSchema)
    .max(DEALERSHIP_HISTORY_SCHEMA_MAX)
    .optional(),
  /** Dealership website (absolute http(s) URL). */
  website: z
    .string()
    .refine(isHttpWebsiteUrl, "Website must be an http(s) URL")
    .optional(),
  /**
   * Where `website` came from: found automatically via OpenStreetMap,
   * entered by the underwriter ("manual"), or read from the imported
   * portfolio file ("import"). Manual and imported links are never
   * overwritten by an automatic lookup.
   */
  websiteSource: WebsiteSourceSchema.optional(),
  /** Hail assessment of the NatCat source chosen in the settings, if any. */
  natCat: NatCatAssessmentSchema.optional(),
  /**
   * Further addresses of the same site, added by a user in the boundary
   * editor ("Kirchstraße 4"). Every later analysis treats parcels carrying
   * one of them as the dealer's own (docs/boundary-editing.md).
   */
  siteAddresses: z.array(z.string().min(1).max(300)).max(20).optional(),
  /**
   * Answers to the site questions (shared/site-questions.ts) from the
   * underwriter, the dealer, the imported file and image models. An input
   * field, so answers from an imported file survive the wait for the
   * analysis. Observations: they change neither the count, the boundary
   * nor the hail EAL.
   */
  siteAnswers: SiteAnswersSchema.optional(),
  /**
   * Messages to the dealership and its replies (shared/dealer-case.ts).
   * Working material like the notes: not part of any AI context, and in a
   * portfolio file only together with the notes.
   */
  dealerCases: DealerCasesSchema.optional(),
});
export type DealershipInput = z.infer<typeof DealershipInputSchema>;
