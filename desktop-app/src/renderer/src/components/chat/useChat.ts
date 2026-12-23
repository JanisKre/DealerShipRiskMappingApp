import { useEffect, useEffectEvent, useRef, useState } from "react";
import { LLM_CONTEXT_MAX_CHARS } from "@shared/ipc-schema";
import { CHAT_TOOL_RESULTS_MAX_CHARS } from "@shared/chat-tools";
import type { ChatMessage } from "@shared/types";
import { condenseHistory } from "@renderer/lib/chatAssist";
import {
  mayNeedLookups,
  plannerLocations,
  runChatLookups,
  type LookupRun,
} from "@renderer/lib/chatLookups";
import { buildSessionContext } from "@renderer/lib/sessionContext";
import {
  CONTEXT_BUDGET_CAP,
  capabilitiesFor,
  contextBudgetFor,
  type ContextBudget,
} from "@shared/llm-capabilities";

/** How much portfolio context the configured model takes. */
async function contextBudget(): Promise<ContextBudget> {
  try {
    const settings = await window.api.getSettings();
    return contextBudgetFor(
      capabilitiesFor(settings.llmCapabilities, settings.llm)?.contextTokens,
    );
  } catch {
    return CONTEXT_BUDGET_CAP;
  }
}
import { useLlmStream } from "@renderer/lib/useLlmStream";
import { filterValues, townValues } from "@shared/a2ui-data";
import { checkChatAnswer } from "@shared/number-check";
import {
  checkPortfolioAnswer,
  evaluatePortfolioQuery,
  mayBePortfolioQuery,
  portfolioQueryFacts,
  portfolioQueryNumbers,
} from "@shared/portfolio-query";
import type { ComputedPortfolioQuery } from "@renderer/components/ai/PortfolioQueryResult";
import { useAppStore } from "@renderer/store/appStore";
import { useConversationStore } from "@renderer/store/conversationStore";

interface AnswerSources {
  /** Numbers of the computed portfolio query; null when none ran. */
  allowed: number[] | null;
  /** Texts the answer may take figures from. */
  texts: string[];
}

/** The figures of a finished answer checked, as stored with the message. */
function numberCheckOf(
  answer: string,
  { allowed, texts }: AnswerSources,
): Pick<ChatMessage, "numberCheck"> {
  const inTexts = checkChatAnswer(answer, texts);
  if (inTexts === null) return {};
  if (!allowed) return { numberCheck: { basis: "data", unsupported: inTexts } };
  // Backed by the computed result, or by a lookup made beside it.
  const inResult = new Set(checkPortfolioAnswer(answer, allowed));
  return {
    numberCheck: {
      basis: "result",
      unsupported: inTexts.filter((raw) => inResult.has(raw)),
    },
  };
}

/** One tool call on an external MCP server. */
export interface ExternalLookup {
  server: string;
  tool: string;
  ok: boolean;
}

export interface UseChat {
  messages: ChatMessage[];
  activeId: string | null;
  streamingText: string;
  /** True while lookups run or the answer streams. */
  streaming: boolean;
  /** The provider reported that the model is reasoning before it answers. */
  thinking: boolean;
  /** True while the optional lookups for the question run. */
  lookingUp: boolean;
  /** Lookups behind the latest answer; null when none ran. */
  lookups: LookupRun["done"] | null;
  /** Tools of connected MCP servers used for the latest answer. */
  externalLookups: ExternalLookup[];
  /** Tools of such servers that wait for a new allowance in the settings. */
  toolsToApprove: Array<{ server: string; tool: string }>;
  /**
   * The portfolio question the app computed over all sites for the latest
   * answer (filter, matched count, figures); null when none.
   */
  portfolioQuery: ComputedPortfolioQuery | null;
  error: string | null;
  send: (question: string) => void;
  /** Asks the last question again, replacing the answer after it. */
  regenerate: () => void;
  /** Stops the running answer; the text so far is kept. */
  stop: () => void;
  /** Answers the last user message, which the caller already appended. */
  respond: () => void;
}

/**
 * Encapsulates the chat send/stream logic (previously in `ChatArea`): starts
 * an LLM stream for the active conversation and commits the finished answer
 * exactly once into {@link useConversationStore}, including persistence.
 */
export function useChat(): UseChat {
  const dealerships = useAppStore((s) => s.dealerships);
  const parameters = useAppStore((s) => s.parameters);
  const selectedId = useAppStore((s) => s.selectedId);
  const messages = useConversationStore((s) => s.messages);
  const activeId = useConversationStore((s) => s.activeId);
  const { text, streaming, thinking, error, start, cancel, model } =
    useLlmStream();
  const committedRef = useRef(true);
  const [lookingUp, setLookingUp] = useState(false);
  const [lookups, setLookups] = useState<LookupRun["done"] | null>(null);
  const [externalLookups, setExternalLookups] = useState<ExternalLookup[]>([]);
  const [toolsToApprove, setToolsToApprove] = useState<
    UseChat["toolsToApprove"]
  >([]);
  const [portfolioQuery, setPortfolioQuery] =
    useState<ComputedPortfolioQuery | null>(null);
  /** Request id of a running portfolio translation, for the stop button. */
  const queryRequest = useRef<string | null>(null);
  /** Bumped by stop/new requests so a finished lookup does not start a stale answer. */
  const requestRef = useRef(0);
  /**
   * Conversation the running answer belongs to; `id` is null until an
   * unsaved conversation gets its id with the first save.
   */
  const answerFor = useRef<{ id: string | null } | null>(null);
  /** What the figures of the running answer are checked against. */
  const checkAgainst = useRef<AnswerSources>({ allowed: null, texts: [] });

  // Another conversation was opened (or a new one started) while an answer
  // was on its way: stop it. It was written into whichever conversation was
  // on screen when it ended. The lookup line belongs to the old one too.
  const conversationOpened = useEffectEvent(() => {
    const running = answerFor.current;
    if (running && running.id === null) {
      // The conversation was saved for the first time: same conversation.
      running.id = activeId;
    } else if (running && running.id !== activeId) {
      answerFor.current = null;
      committedRef.current = true;
      requestRef.current++;
      setLookingUp(false);
      cancel();
    }
    setLookups(null);
    setExternalLookups([]);
    setToolsToApprove([]);
    setPortfolioQuery(null);
  });
  useEffect(() => {
    conversationOpened();
  }, [activeId]);

  // Commit the finished (or stopped) stream answer exactly once + persist it.
  useEffect(() => {
    if (!streaming && text && !committedRef.current) {
      committedRef.current = true;
      const store = useConversationStore.getState();
      // Only into the conversation the question was asked in.
      const running = answerFor.current;
      answerFor.current = null;
      if (running && running.id !== null && running.id !== store.activeId)
        return;
      // The model that answered stays with the answer (traceability).
      store.appendMessage({
        role: "assistant",
        content: text,
        ...(model ? { model } : {}),
        ...numberCheckOf(text, checkAgainst.current),
      });
      void store.persistActive();
    }
  }, [streaming, text, model]);

  /**
   * Optional lookups before the answer: only with an AI provider (the chat
   * needs one anyway) and only when the question can refer to a location.
   * Any failure means an answer from the portfolio context alone.
   */
  async function lookUp(question: string): Promise<string | undefined> {
    if (!mayNeedLookups(question, dealerships, selectedId)) return undefined;
    try {
      const { calls } = await window.api.planChatTools({
        question: question.slice(0, 2_000),
        locations: plannerLocations(dealerships, selectedId),
        selectedId,
      });
      if (calls.length === 0) return undefined;
      const run = await runChatLookups(calls, dealerships, window.api);
      setLookups(run.done);
      return run.results || undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Optional lookups on external MCP servers. The main process returns
   * nothing unless a server is connected and switched on.
   */
  async function lookUpExternal(question: string): Promise<string | undefined> {
    try {
      const { results, used, needsApproval } = await window.api.mcpChatLookup(
        question.slice(0, 2_000),
      );
      // Shown above the answer: text from a connected server is an
      // external source, as the settings promise.
      setExternalLookups(used);
      setToolsToApprove(needsApproval);
      return results || undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * A question over the whole portfolio: the model translates it into a
   * validated query, the app computes the result over every site and hands
   * it to the answer as a lookup. Any failure means the ordinary answer
   * from the portfolio context.
   */
  async function queryPortfolio(
    question: string,
  ): Promise<{ facts: string; allowed: number[] } | undefined> {
    if (!mayBePortfolioQuery(question) || dealerships.length === 0)
      return undefined;
    const requestId = crypto.randomUUID();
    queryRequest.current = requestId;
    try {
      const { query } = await window.api.translatePortfolioQuery({
        question: question.slice(0, 2_000),
        context: {
          locationCount: dealerships.length,
          salesPartners: filterValues(dealerships, "salesPartner"),
          subPortfolios: filterValues(dealerships, "subPortfolio"),
          groups: filterValues(dealerships, "group"),
          towns: townValues(dealerships),
        },
        requestId,
      });
      if (!query || queryRequest.current !== requestId) return undefined;
      const result = evaluatePortfolioQuery(dealerships, query);
      setPortfolioQuery({ query, result });
      return {
        facts: portfolioQueryFacts(query, result),
        allowed: portfolioQueryNumbers(question, query, result),
      };
    } catch {
      return undefined;
    } finally {
      if (queryRequest.current === requestId) queryRequest.current = null;
    }
  }

  /** Streams an answer to the conversation as it stands in the store. */
  async function stream(): Promise<void> {
    const request = ++requestRef.current;
    answerFor.current = { id: useConversationStore.getState().activeId };
    setLookups(null);
    setExternalLookups([]);
    setToolsToApprove([]);
    setPortfolioQuery(null);
    const question = [...useConversationStore.getState().messages]
      .reverse()
      .find((m) => m.role === "user")?.content;
    let toolResults: string | undefined;
    let allowed: number[] | null = null;
    const found: string[] = [];
    if (question) {
      setLookingUp(true);
      try {
        // Computed over all sites first: it is the most reliable lookup.
        const computed = await queryPortfolio(question);
        if (request !== requestRef.current) return;
        allowed = computed?.allowed ?? null;
        const looked = await lookUp(question);
        if (looked) found.push(looked);
        toolResults =
          [computed?.facts, looked]
            .filter(Boolean)
            .join("\n\n")
            .slice(0, CHAT_TOOL_RESULTS_MAX_CHARS) || undefined;
        // Read-only tools of MCP servers the user connected (none: no call).
        const external = await lookUpExternal(question);
        if (external) {
          found.push(external);
          toolResults = [toolResults, external]
            .filter(Boolean)
            .join("\n\n")
            .slice(0, CHAT_TOOL_RESULTS_MAX_CHARS);
        }
      } finally {
        setLookingUp(false);
      }
    }
    if (request !== requestRef.current) return;
    committedRef.current = false;
    // The request carries at most 20 messages; older turns travel as a
    // condensed note inside the (data-only) portfolio context instead of
    // being dropped.
    const { recent, note } = condenseHistory(
      useConversationStore.getState().messages,
    );
    // Sized to the model's context (capability probe); without a probe
    // result the full context as before.
    const budget = await contextBudget();
    if (request !== requestRef.current) return;
    const portfolio = buildSessionContext(dealerships, {
      parameters,
      selectedId,
      maxLocations: budget.maxLocations,
      maxChars: budget.maxChars,
    });
    // Not the earlier answers: a wrong figure must not vouch for itself.
    checkAgainst.current = {
      allowed,
      texts: allowed
        ? found
        : [
            portfolio,
            ...found,
            ...useConversationStore
              .getState()
              .messages.filter((m) => m.role === "user" || m.source === "app")
              .map((m) => m.content),
          ],
    };
    const memory = note
      ? `\n\nEarlier part of this conversation (condensed, oldest first):\n${note}`
      : "";
    start({
      kind: "chat",
      messages: recent,
      sessionContext: (portfolio + memory).slice(
        0,
        // The condensed history may add a quarter of the budget.
        Math.min(
          LLM_CONTEXT_MAX_CHARS,
          budget.maxChars + Math.min(memory.length, budget.maxChars / 4),
        ),
      ),
      toolResults,
    });
  }

  const busy = streaming || lookingUp;

  function send(question: string): void {
    const q = question.trim();
    if (!q || busy) return;
    const store = useConversationStore.getState();
    if (!store.activeId) store.newConversation();
    store.appendMessage({ role: "user", content: q });
    void stream();
    // Persist the user message immediately -> conversation appears in the list.
    void store.persistActive();
  }

  function respond(): void {
    if (busy) return;
    void stream();
    void useConversationStore.getState().persistActive();
  }

  function regenerate(): void {
    if (busy) return;
    const store = useConversationStore.getState();
    if (!store.messages.some((m) => m.role === "user")) return;
    store.truncateAfterLastUser();
    void stream();
  }

  return {
    messages,
    activeId,
    streamingText: text,
    streaming: busy,
    thinking,
    lookingUp,
    lookups,
    externalLookups,
    toolsToApprove,
    portfolioQuery,
    error,
    send,
    regenerate,
    respond,
    stop: () => {
      requestRef.current++;
      const running = queryRequest.current;
      queryRequest.current = null;
      if (running)
        void window.api.cancelLlmRequest(running).catch(() => undefined);
      setLookingUp(false);
      cancel();
    },
  };
}
