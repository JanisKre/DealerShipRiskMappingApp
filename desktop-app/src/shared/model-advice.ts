import {
  OFFICIAL_LLM_BASE_URLS,
  isOpenAiApiUrl,
  urlOrigin,
} from "./llm-config";
import type { LlmProvider } from "./types";

/**
 * Advice for choosing a cloud model: which of the listed ones suits the
 * app, and which a vendor has switched off or will. Read from the vendors'
 * model and deprecation pages on 23 December 2026; the tables age, so a
 * recommendation is only made for a model the provider lists right now.
 *
 * Sources: developers.openai.com/api/docs/deprecations,
 * platform.claude.com/docs/en/about-claude/model-deprecations,
 * ai.google.dev/gemini-api/docs/deprecations.
 */

type CloudProvider = keyof typeof OFFICIAL_LLM_BASE_URLS;

/**
 * Current models that read images, the lighter ones first: the app asks for
 * short answers and brief texts. Judged by the vendors' descriptions, not
 * by a comparison of the app's own.
 */
const RECOMMENDED: Record<CloudProvider, readonly string[]> = {
  openai: ["gpt-6-luna", "gpt-6.2-sol"],
  claude: ["claude-sonnet-5-6", "claude-sonnet-5-5"],
  gemini: ["gemini-helium", "gemini-4-neon"],
};

export interface ModelShutdown {
  /** Day the vendor switches the model off (ISO date). */
  date: string;
  /** What the vendor recommends instead. */
  replacement: string;
  /**
   * `off`: requests fail from that day. `rerouted`: the vendor answers them
   * with the replacement instead.
   */
  effect: "off" | "rerouted";
}

type ShutdownRow = [
  ids: readonly string[],
  date: string,
  replacement: string,
  effect?: "rerouted",
];

/** A dated snapshot ("gpt-4o-2024-08-06") follows the entry of its alias. */
const SHUTDOWNS: Record<CloudProvider, readonly ShutdownRow[]> = {
  openai: [
    [
      ["gpt-3.5-turbo", "gpt-3.5-turbo-0125", "gpt-4", "gpt-4-0613"],
      "2026-10-23",
      "gpt-6-luna",
    ],
    [
      [
        "gpt-4-1106-preview",
        "gpt-4-turbo",
        "gpt-4.1-nano",
        "gpt-4o-2024-05-13",
      ],
      "2026-10-23",
      "gpt-6-luna",
    ],
    [["o1", "o1-pro", "o3-mini", "o4-mini"], "2026-10-23", "gpt-6-luna"],
    [
      ["gpt-5", "gpt-5-mini", "gpt-5-nano", "gpt-5-pro", "o3", "o3-pro"],
      "2026-12-11",
      "gpt-6-luna",
    ],
    [
      ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini"],
      "2027-01-14",
      "gpt-6-luna",
    ],
    [["gpt-5.4-nano"], "2027-04-01", "gpt-6-luna"],
    [["gpt-5.1", "gpt-5.3-codex"], "2027-04-01", "gpt-6.2-sol"],
  ],
  claude: [
    [["claude-3-5-sonnet"], "2025-10-28", "claude-sonnet-5-5"],
    [["claude-3-opus"], "2026-01-05", "claude-opus-4-8"],
    [["claude-3-7-sonnet"], "2026-02-19", "claude-sonnet-5-5"],
    [["claude-3-5-haiku"], "2026-02-19", "claude-haiku-4-5-20251001"],
    [["claude-3-haiku"], "2026-04-20", "claude-haiku-4-5-20251001"],
    [["claude-sonnet-4"], "2026-06-15", "claude-sonnet-5-5"],
    [["claude-opus-4"], "2026-06-15", "claude-opus-4-8"],
    [["claude-opus-4-1"], "2026-08-05", "claude-opus-4-8"],
    [["claude-sonnet-4-5"], "2026-11-30", "claude-sonnet-5-6"],
    [["claude-opus-4-5"], "2027-01-22", "claude-opus-5-6"],
  ],
  gemini: [
    [
      ["gemini-2.0-flash", "gemini-2.0-flash-001"],
      "2026-06-01",
      "gemini-3.6-flash",
    ],
    [
      ["gemini-2.0-flash-lite", "gemini-2.0-flash-lite-001"],
      "2026-06-01",
      "gemini-3.1-flash-lite",
    ],
    [["gemini-3-pro-preview"], "2026-03-09", "gemini-3.1-pro-preview"],
    [["gemini-2.5-pro"], "2026-12-01", "gemini-3.8-flash", "rerouted"],
    [["gemini-2.5-flash"], "2026-12-01", "gemini-3.5-flash-lite", "rerouted"],
    [["gemini-4-argon"], "2026-12-15", "gemini-4-carbon", "rerouted"],
    [["gemini-3.1-flash-lite"], "2027-05-07", "gemini-3.5-flash-lite"],
  ],
};

/** The provider whose tables apply: its own API, not a proxy or a cloud host. */
function cloudProvider(
  provider: LlmProvider,
  baseUrl: string | undefined,
): CloudProvider | null {
  if (provider === "custom" || provider === "local") return null;
  if (!baseUrl?.trim()) return provider;
  const own =
    provider === "openai"
      ? isOpenAiApiUrl(baseUrl)
      : urlOrigin(baseUrl) === urlOrigin(OFFICIAL_LLM_BASE_URLS[provider]);
  return own ? provider : null;
}

/** When the vendor switches `model` off, or null when nothing is announced. */
export function modelShutdown(
  provider: LlmProvider,
  model: string,
  baseUrl?: string,
): ModelShutdown | null {
  const cloud = cloudProvider(provider, baseUrl);
  if (!cloud) return null;
  const id = model.trim();
  const alias = id.replace(/-(?:\d{8}|\d{4}-\d{2}-\d{2})$/, "");
  const find = (name: string): ShutdownRow | undefined =>
    SHUTDOWNS[cloud].find(([ids]) => ids.includes(name));
  const row = find(id) ?? find(alias);
  if (!row) return null;
  const [, date, replacement, effect = "off"] = row;
  return { date, replacement, effect };
}

/** Whether the day has come (dates in UTC, like the vendors' lists). */
export function isPast(shutdown: ModelShutdown, now = new Date()): boolean {
  return now.toISOString().slice(0, 10) >= shutdown.date;
}

/** The model to suggest from those the provider lists right now, or null. */
export function recommendedModel(
  provider: LlmProvider,
  listed: readonly string[],
  baseUrl?: string,
): string | null {
  const cloud = cloudProvider(provider, baseUrl);
  if (!cloud) return null;
  return RECOMMENDED[cloud].find((id) => listed.includes(id)) ?? null;
}
