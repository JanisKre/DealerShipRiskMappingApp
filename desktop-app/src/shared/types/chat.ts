/** Chat messages, stored conversations and AI dashboards. */
import { z } from "zod";
import { A2uiSurfaceSchema } from "../a2ui";
import { NUMBER_CHECK_MAX } from "../number-check";

// --- LLM agents: structured results -----------------------------------------

/** Longest single chat message (question or answer) that is stored or sent. */
export const CHAT_MESSAGE_MAX_CHARS = 200_000;

// Chat message (for portfolio chat with history)
export const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant", "system"]),
  /** Bounded: a pasted file of megabytes is not a chat message. */
  content: z.string().max(CHAT_MESSAGE_MAX_CHARS),
  /**
   * "app": the app wrote this reply itself after running a command (built a
   * dashboard, opened a location …), not the chat model.
   */
  source: z.literal("app").optional(),
  /**
   * The model that wrote an assistant answer, as the provider reported it
   * (or as configured when it reported none). Kept with the conversation
   * so an answer can be traced to its model; never sent to a provider.
   */
  model: z.string().max(200).optional(),
  /**
   * Check of the figures in an assistant answer (shared/number-check.ts),
   * kept with the answer so the warning is still there after a restart.
   * Absent when the answer states no figure; never sent to a provider.
   */
  numberCheck: z
    .object({
      /** What it was checked against: a computed query, or all data given. */
      basis: z.enum(["result", "data"]),
      /** Numbers found in none of it, as written; empty when all are. */
      unsupported: z.array(z.string().max(60)).max(NUMBER_CHECK_MAX),
    })
    .optional(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

// Persisted chat conversation (multi-thread history).
// Structure analogous to Session; `messages` stored as a JSON blob in SQLite.
export const ConversationSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().max(300),
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
  messages: z.array(ChatMessageSchema).max(5_000),
});
export type Conversation = z.infer<typeof ConversationSchema>;

// --- AI dashboards (A2UI surfaces, see shared/a2ui.ts) --------------------
// The model only composes catalog components and picks catalog functions;
// the renderer computes every value from the portfolio.

/** Persisted AI dashboard: the request it was built from and its surface. */
export const DashboardSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(120),
  createdAt: z.string(),
  updatedAt: z.string(),
  prompt: z.string().max(4000),
  surface: A2uiSurfaceSchema,
});
export type Dashboard = z.infer<typeof DashboardSchema>;
