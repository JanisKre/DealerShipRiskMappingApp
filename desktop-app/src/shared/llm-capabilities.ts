import { z } from "zod";

/**
 * What the configured AI model can serve, found by the capability probe
 * that "Test connection" runs (llm.service.ts): how much context it takes,
 * whether it reads images and whether it answers in JSON. The app sizes the
 * chat's portfolio context from it and hides the AI features the model
 * cannot serve. Every feature works without AI, so a hidden AI button only
 * means the fixed result stays.
 */

export const CapabilitySchema = z.enum(["yes", "no", "unknown"]);
export type Capability = z.infer<typeof CapabilitySchema>;

export const LlmCapabilitiesSchema = z.object({
  /** Provider, model and endpoint the probe ran against. */
  provider: z.string().max(40),
  model: z.string().max(200),
  baseUrl: z.string().max(2_000).optional(),
  /** ISO time of the probe. */
  checkedAt: z.string().max(40),
  /** Tokens of context the model works with; see `contextSource`. */
  contextTokens: z.number().int().positive(),
  /**
   * `reported`: read from the server (Ollama `/api/ps` and `/api/show`, LM
   * Studio `/api/v1/models` or the older `/api/v0/models`, llama.cpp `/props`, Anthropic `/v1/models`, Google `/v1beta/models`).
   * `default`: not reported; a conservative value for the provider.
   */
  contextSource: z.enum(["reported", "default"]),
  /**
   * Set when the local server runs the model elsewhere: an Ollama cloud
   * model, forwarded to this origin. The data then leaves this computer.
   */
  remoteOrigin: z.string().max(300).optional(),
  /** Answered a question about a small test image correctly. */
  vision: CapabilitySchema,
  /** Answered with a valid JSON object when asked to. */
  json: CapabilitySchema,
});
export type LlmCapabilities = z.infer<typeof LlmCapabilitiesSchema>;

/**
 * Context assumed when the server reports none. LM Studio loads a model
 * with a 4 096-token window unless the user set more, Ollama does so below
 * 24 GiB of graphics memory (more memory, larger window); a custom
 * endpoint may be anything; the official clouds serve far larger windows.
 */
export const DEFAULT_CONTEXT_TOKENS = {
  local: 4_096,
  custom: 8_192,
  openai: 128_000,
  claude: 200_000,
  gemini: 128_000,
} as const;

/** What a request needs besides the portfolio data, in tokens. */
const RESERVED_TOKENS = {
  /** System rules of the chat (portfolioChatSystemPrompt) and the lookups. */
  prompt: 2_500,
  /** The recent conversation the chat sends along. */
  history: 1_500,
  /** The answer (CHAT_MAX_TOKENS). */
  answer: 1_024,
};

/**
 * Characters per token for the context estimate. German text with numbers
 * and place names runs at about three; lower is safer.
 */
const CHARS_PER_TOKEN = 3;

/** One location line of the session context is about this long. */
const CHARS_PER_LOCATION = 170;

/** Fixed part of the session context (totals, zones, clusters). */
const CONTEXT_HEAD_CHARS = 2_000;

export interface ContextBudget {
  /** Most characters of portfolio context to send. */
  maxChars: number;
  /** Most locations to list one per line; the rest is summarised. */
  maxLocations: number;
}

/** Upper bounds that hold for any model (IPC limit, 100 listed sites). */
export const CONTEXT_BUDGET_CAP: ContextBudget = {
  maxChars: 60_000,
  maxLocations: 100,
};

/** Smallest context worth sending: the totals and the top locations. */
const CONTEXT_BUDGET_FLOOR: ContextBudget = {
  maxChars: 3_000,
  maxLocations: 5,
};

/**
 * How much portfolio context the chat may send to a model with
 * `contextTokens` of context. Without a probe result the full cap applies,
 * as before (the probe runs with "Test connection").
 */
export function contextBudgetFor(contextTokens?: number | null): ContextBudget {
  if (contextTokens == null || !Number.isFinite(contextTokens)) {
    return CONTEXT_BUDGET_CAP;
  }
  const reserved =
    RESERVED_TOKENS.prompt + RESERVED_TOKENS.history + RESERVED_TOKENS.answer;
  const maxChars = Math.min(
    CONTEXT_BUDGET_CAP.maxChars,
    Math.max(
      CONTEXT_BUDGET_FLOOR.maxChars,
      Math.floor((contextTokens - reserved) * CHARS_PER_TOKEN),
    ),
  );
  const maxLocations = Math.min(
    CONTEXT_BUDGET_CAP.maxLocations,
    Math.max(
      CONTEXT_BUDGET_FLOOR.maxLocations,
      Math.floor((maxChars - CONTEXT_HEAD_CHARS) / CHARS_PER_LOCATION),
    ),
  );
  return { maxChars, maxLocations };
}

/** What an AI feature needs from the model. */
export type ModelNeed = "vision" | "json";

/**
 * The probe result that applies to the configured model, or null when the
 * model changed since (or was never probed).
 */
export function capabilitiesFor(
  capabilities: LlmCapabilities | undefined,
  llm: { provider: string; model: string; baseUrl?: string } | undefined,
): LlmCapabilities | null {
  if (!capabilities || !llm) return null;
  return capabilities.provider === llm.provider &&
    capabilities.model === llm.model.trim() &&
    (capabilities.baseUrl ?? "") === (llm.baseUrl?.trim() ?? "")
    ? capabilities
    : null;
}

/**
 * Whether a feature with `need` is offered. Only a probe that found the
 * model unable hides it; unknown (no probe, or no clear answer) keeps it,
 * and the request then reports its own error.
 */
export function modelServes(
  capabilities: LlmCapabilities | null,
  need: ModelNeed,
): boolean {
  return capabilities?.[need] !== "no";
}
