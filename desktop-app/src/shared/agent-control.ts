import { z } from "zod";
import { SiteQuestionIdSchema } from "./site-questions";
import { ContractFieldSchema } from "./types/dealership";

/**
 * Remote control of the app window through the agent gateway's MCP server
 * (docs/agent-protocols.md). Off by default and switched on separately from
 * the read-only tools.
 *
 * A command names something the user can do with a click: open a saved
 * portfolio, show a location, change the page, start or stop an analysis.
 * It carries ids and enum values only: no file path, no URL, no free text
 * that ends up in the data. The one exception is a proposed change
 * (shared/proposals.ts): its value and reason are kept beside the data and
 * shown to the user, who alone can accept them. The main process validates a command before it
 * reaches the window and the window's answer before it leaves the app.
 */

export const APP_VIEWS = [
  "map",
  "dashboard",
  "parameters",
  "settings",
] as const;
export type AppView = (typeof APP_VIEWS)[number];

/** Route of each view (router config in the renderer's `App.tsx`). */
export const APP_VIEW_ROUTES: Record<AppView, string> = {
  map: "/",
  dashboard: "/dashboard",
  parameters: "/parameters",
  settings: "/settings",
};

export function viewOfRoute(pathname: string): AppView {
  const match = (Object.entries(APP_VIEW_ROUTES) as Array<[AppView, string]>)
    .filter(([, route]) => route !== "/")
    .find(([, route]) => pathname.startsWith(route));
  return match?.[0] ?? "map";
}

/** Locations one analysis command may name. */
export const CONTROL_MAX_LOCATIONS = 500;

const Ref = z.string().trim().min(1).max(200);

/**
 * A change another program may propose. An address comes without a place:
 * the app looks it up itself instead of trusting somebody's coordinates.
 */
export const ProposedChangeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("address"),
    address: z.string().trim().min(3).max(300),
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
    quote: z.string().trim().min(1).max(500),
  }),
  z.object({ kind: z.literal("reanalyse") }),
]);
export type ProposedChange = z.infer<typeof ProposedChangeSchema>;

export const ANALYSIS_SCOPES = ["unanalysed", "all"] as const;

export const AgentCommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("getState") }),
  z.object({ type: z.literal("openPortfolio"), portfolioId: Ref }),
  z.object({
    type: z.literal("showLocation"),
    /** Location id, or its exact name when that is unique. */
    location: Ref,
    /** Also open the detail dialog (evidence, sources, limitations). */
    details: z.boolean(),
  }),
  z.object({ type: z.literal("openView"), view: z.enum(APP_VIEWS) }),
  z.object({
    type: z.literal("startAnalysis"),
    /** Ids or exact names; omitted, `scope` picks the locations. */
    locations: z.array(Ref).min(1).max(CONTROL_MAX_LOCATIONS).optional(),
    scope: z.enum(ANALYSIS_SCOPES),
  }),
  z.object({ type: z.literal("stopAnalysis") }),
  z.object({
    /**
     * The screening run (shared/screening-run.ts): analysis, optional AI
     * site questions, review queue, summary. Stopped by `stopAnalysis`.
     */
    type: z.literal("runScreening"),
    siteQuestions: z.boolean(),
  }),
  z.object({
    /** Puts a change on the user's list; it takes no effect by itself. */
    type: z.literal("proposeChange"),
    location: Ref,
    change: ProposedChangeSchema,
    reason: z.string().trim().max(300).optional(),
    /** The calling program as it names itself. */
    by: z.string().max(200).optional(),
  }),
]);
export type AgentCommand = z.infer<typeof AgentCommandSchema>;

/** What the window shows right now. No notes, addresses or coordinates. */
export const AppStateSchema = z.object({
  view: z.enum(APP_VIEWS),
  portfolio: z.object({
    /** null: a new portfolio that has not been saved yet. */
    id: z.string().max(200).nullable(),
    name: z.string().max(300),
    locations: z.number().int().nonnegative(),
    analyzed: z.number().int().nonnegative(),
    /** False while changes wait for the automatic save. */
    saved: z.boolean(),
  }),
  selectedLocation: z
    .object({ id: z.string().max(200), name: z.string().max(300) })
    .nullable(),
  /** Location whose detail dialog is open. */
  detailsOpenFor: z.string().max(200).nullable(),
  analysis: z.object({
    running: z.boolean(),
    done: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    /** Imported rows of an interrupted run that still wait. */
    waiting: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    /**
     * Start of the running or last run (epoch ms); 0 when the open
     * portfolio has had none. Tells one run from the next.
     */
    startedAt: z.number().int().nonnegative(),
  }),
  /** The screening run; missing in windows that have none. */
  screening: z
    .object({
      running: z.boolean(),
      phase: z.enum(["analysis", "ai", "review"]).nullable(),
      done: z.number().int().nonnegative(),
      total: z.number().int().nonnegative(),
      /** Summary of the last finished run (counts only, no names). */
      last: z
        .object({
          finishedAt: z.number().int().nonnegative(),
          stopped: z.boolean(),
          analysed: z.number().int().nonnegative(),
          analysisFailed: z.number().int().nonnegative(),
          /** Why the AI step ended, or why it did not run. */
          ai: z.string().max(40),
          aiAnswered: z.number().int().nonnegative(),
          /** Locations with open review points: the human's work. */
          needsReview: z.number().int().nonnegative(),
        })
        .nullable(),
    })
    .optional(),
});
export type AppState = z.infer<typeof AppStateSchema>;

export const AGENT_COMMAND_ERRORS = [
  "unknownPortfolio",
  "unknownLocation",
  /** Several locations carry the name; the id is needed. */
  "ambiguousLocation",
  "analysisRunning",
  "nothingToAnalyse",
  "noAnalysisRunning",
  /** The value does not fit the field, or is there already. */
  "invalidChange",
  /** The address lookup found nothing for the proposed address. */
  "addressNotFound",
  /** The window did not answer in time (closed, busy or still loading). */
  "noAnswer",
  "failed",
] as const;
export type AgentCommandError = (typeof AGENT_COMMAND_ERRORS)[number];

export const AgentCommandResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    /** The window after the command. */
    state: AppStateSchema,
    /** Locations an analysis was started for. */
    started: z.number().int().nonnegative().optional(),
    /** Changes put on the list; 0 when the user rejected the same before. */
    proposed: z.number().int().nonnegative().optional(),
  }),
  z.object({
    ok: z.literal(false),
    error: z.enum(AGENT_COMMAND_ERRORS),
    /** The reference that was not found, or a short technical message. */
    detail: z.string().max(300).optional(),
  }),
]);
export type AgentCommandResult = z.infer<typeof AgentCommandResultSchema>;

/** A command on its way to the window (`agent:command`, main → renderer). */
export const AgentCommandRequestSchema = z.object({
  id: z.string().uuid(),
  command: AgentCommandSchema,
});
export type AgentCommandRequest = z.infer<typeof AgentCommandRequestSchema>;

/**
 * The location a reference means: its id, else the one location with
 * exactly this name (case and surrounding spaces ignored). Models pass
 * names as readily as ids.
 */
export function resolveLocationRef<T extends { id: string; name: string }>(
  locations: readonly T[],
  ref: string,
): { found: T } | { error: "unknownLocation" | "ambiguousLocation" } {
  const byId = locations.find((l) => l.id === ref);
  if (byId) return { found: byId };
  const wanted = ref.trim().toLowerCase();
  const byName = locations.filter(
    (l) => l.name.trim().toLowerCase() === wanted,
  );
  if (byName.length === 1) return { found: byName[0] };
  return { error: byName.length > 1 ? "ambiguousLocation" : "unknownLocation" };
}
