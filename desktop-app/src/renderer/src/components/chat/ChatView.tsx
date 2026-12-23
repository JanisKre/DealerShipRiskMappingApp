import { savedPortfolioId } from "@renderer/lib/savedPortfolio";
import { exportLocale } from "@renderer/lib/format";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Database, MessageSquare, Plus, X } from "lucide-react";
import { errorReason, fileNameOf } from "@renderer/lib/notify";
import { RISK_MODEL_VERSION } from "@shared/constants";
import { defaultDashboardSurface } from "@shared/a2ui";
import { emptySelection, townValues, unappliedTowns } from "@shared/a2ui-data";
import {
  LlmErrorMessage,
  LlmSetupNotice,
} from "@renderer/components/ai/LlmSetupNotice";
import { AiWaiting } from "@renderer/components/ai/AiWaiting";
import { LocationLinkContext } from "@renderer/components/ai/Markdown";
import { TileInfo } from "@renderer/components/dashboard/TileInfo";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Omnibox } from "@renderer/components/upload/Omnibox";
import {
  linkifyLocations,
  mentionsDashboard,
  parseChatAction,
  type ChatAction,
} from "@renderer/lib/chatAssist";
import { useLlmReady } from "@renderer/lib/useLlmReady";
import { useAppStore } from "@renderer/store/appStore";
import { useConversationStore } from "@renderer/store/conversationStore";
import { useDashboardStore } from "@renderer/store/dashboardStore";
import { useMapStore } from "@renderer/store/mapStore";
import { ConversationPicker } from "./ConversationPicker";
import { MessageBubble } from "./MessageBubble";
import { PortfolioQueryResult } from "@renderer/components/ai/PortfolioQueryResult";
import { useChat } from "./useChat";
import { portfolioName } from "@renderer/lib/portfolioName";

/** Earlier threads shown in the picker. */
const RECENT_THREADS = 12;

/**
 * The portfolio chat, identical on the map and the dashboard: thread picker,
 * a line stating what the AI sees, the transcript with clickable locations,
 * provenance, copy and regenerate, context-aware example prompts, local
 * commands ("öffne …", "zeige … auf der Karte", "exportiere …") and a stop
 * button while an answer streams. Files are imported only through the
 * locations list, not through the chat.
 */
export function ChatView({
  onClose,
  onOpenLocation,
  onShowLocation,
  onCommand,
  isCommand,
  extraPrompts = [],
  dashboardPage = false,
  draft,
}: Readonly<{
  /** Close button in the header (dashboard side panel). */
  onClose?: () => void;
  /** Opens the detail dialog of a location. */
  onOpenLocation: (id: string) => void;
  /** Shows a location on the map. */
  onShowLocation: (id: string) => void;
  /** Page-specific local commands (dashboard tiles); returns the reply. */
  onCommand?: (prompt: string) => string | null;
  /** Recognises those page commands without running them. */
  isCommand?: (prompt: string) => boolean;
  /** Page-specific example prompts shown before the general ones. */
  extraPrompts?: string[];
  /**
   * On the dashboard page, changes ("wechsle zu Zone 2") apply to the AI
   * dashboard on screen; elsewhere only new dashboards can be requested.
   */
  dashboardPage?: boolean;
  /** Sentence start to put into the composer (see Omnibox `draft`). */
  draft?: { text: string; key: number };
}>): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dealerships = useAppStore((s) => s.dealerships);
  const sessionName = useAppStore((s) => s.sessionName);
  const selectedId = useAppStore((s) => s.selectedId);
  const list = useConversationStore((s) => s.list);
  const activeName = useConversationStore((s) => s.activeName);
  const loadList = useConversationStore((s) => s.loadList);
  const selectConversation = useConversationStore((s) => s.selectConversation);
  const newConversation = useConversationStore((s) => s.newConversation);
  const renameConversation = useConversationStore((s) => s.renameConversation);
  const deleteConversation = useConversationStore((s) => s.deleteConversation);
  const {
    messages,
    activeId,
    streamingText,
    streaming,
    thinking,
    lookingUp,
    lookups,
    externalLookups,
    toolsToApprove,
    portfolioQuery,
    error,
    send,
    regenerate,
    stop,
    respond,
  } = useChat();
  const llmReady = useLlmReady();
  const scrollRef = useRef<HTMLDivElement>(null);
  /** A local action (e.g. building a dashboard) is still running. */
  const [actionPending, setActionPending] = useState(false);
  /** A question was sent without an AI provider (inline hint, see `submit`). */
  const [needsAi, setNeedsAi] = useState(false);
  const showNeedsAi = needsAi && llmReady === false;
  const shownDashboard = useDashboardStore((s) =>
    dashboardPage ? (s.active?.name ?? null) : null,
  );
  const canEditDashboard = shownDashboard != null;
  const dashboardBuilding = useDashboardStore((s) => s.building);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, streamingText, actionPending]);

  const locations = useMemo(
    () => dealerships.map((d) => ({ id: d.id, name: d.name })),
    [dealerships],
  );
  const selected = dealerships.find((d) => d.id === selectedId) ?? null;

  // Context-aware starters: about the selected location, else the portfolio.
  // Without an AI provider only commands the app runs itself are offered
  // (see `parseChatAction`), so every chip works.
  const prompts = [
    ...extraPrompts,
    ...(llmReady === false
      ? [
          ...(selected
            ? [t("chat.commandPrompts.open", { name: selected.name })]
            : []),
          // Map and report commands need locations to act on.
          ...(dealerships.length > 0
            ? [
                t("chat.commandPrompts.clusters"),
                t("chat.commandPrompts.hailZones"),
                t("chat.commandPrompts.exportPdf"),
              ]
            : []),
        ]
      : selected
        ? [
            t("chat.prompts.whyLocation", { name: selected.name }),
            t("chat.prompts.compareNeighbours", { name: selected.name }),
          ]
        : [t("chat.prompts.topEal"), t("chat.prompts.summary")]),
  ];

  async function runAction(action: ChatAction): Promise<string> {
    switch (action.type) {
      case "open":
        onOpenLocation(action.id);
        return t("chat.actions.opened", { name: action.name });
      case "showOnMap":
        onShowLocation(action.id);
        return t("chat.actions.shown", { name: action.name });
      case "layer":
        useMapStore.getState().setLayers({ [action.layer]: true });
        void navigate("/");
        return t(`chat.actions.layer.${action.layer}`);
      case "dashboard":
        return buildDashboard(action.prompt, action.mode);
      case "export": {
        const { path } = await window.api.exportReport(
          await savedPortfolioId(),
          action.format,
          exportLocale(),
        );
        return path
          ? t("chat.actions.exported", { path: fileNameOf(path) })
          : t("chat.actions.exportCancelled");
      }
    }
  }

  /**
   * Builds or changes an AI dashboard and shows it. Without an AI provider
   * a new request gets the starter template, which the AI can adapt later.
   */
  async function buildDashboard(
    prompt: string,
    mode: "create" | "edit",
  ): Promise<string> {
    const dashboards = useDashboardStore.getState();
    if (llmReady === false) {
      if (mode === "edit") return t("chat.actions.dashboardNeedsAi");
      const surface = defaultDashboardSurface(
        {
          title: t("a2ui.template.title"),
          count: t("a2ui.measure.count"),
          eal: t("a2ui.measure.eal"),
          exposure: t("a2ui.measure.exposure"),
          vehicles: t("a2ui.measure.vehicles"),
          byZone: t("a2ui.template.byZone"),
          topEal: t("a2ui.template.topEal"),
          table: t("a2ui.template.table"),
        },
        crypto.randomUUID(),
      );
      // Saved without the request: the template does not follow it ("ab
      // Zone 4" still shows every location), so it must not be quoted
      // above the figures.
      const dashboard = await dashboards.saveNew(surface, "");
      void navigate("/dashboard");
      return t("chat.actions.dashboardTemplate", { name: dashboard.name });
    }
    const outcome = await dashboards.build(prompt, mode);
    if (!outcome.ok)
      return t("chat.actions.dashboardFailed", {
        count: outcome.issues.length,
        detail: outcome.issues
          .slice(0, 2)
          .map((i) => i.message)
          .join("; "),
      });
    void navigate("/dashboard");
    const done = t(
      outcome.created
        ? "chat.actions.dashboardCreated"
        : "chat.actions.dashboardUpdated",
      { name: outcome.dashboard.name },
    );
    const { surface } = outcome.dashboard;
    if (emptySelection(surface, dealerships))
      return `${done} ${t("chat.actions.dashboardEmpty")}`;
    // Computed, not asked of the model: a town the request names that no
    // figure, chart or table is limited to.
    const unfiltered = unappliedTowns(prompt, townValues(dealerships), surface);
    return unfiltered.length > 0
      ? `${done} ${t("chat.actions.dashboardPlaceUnfiltered", {
          count: unfiltered.length,
          places: unfiltered.join(", "),
        })}`
      : done;
  }

  /**
   * Local commands answer instantly; everything else goes to the AI.
   * Returns false when the message was not taken (the composer keeps it).
   */
  function submit(prompt: string): boolean {
    const text = prompt.trim();
    if (!text || streaming || actionPending) return false;
    setNeedsAi(false);
    const commandReply = onCommand?.(text) ?? null;
    const action = commandReply
      ? null
      : parseChatAction(text, locations, { canEditDashboard });
    const appendUser = (): void => {
      const store = useConversationStore.getState();
      if (!store.activeId) store.newConversation();
      store.appendMessage({ role: "user", content: text });
    };
    if (commandReply || action) {
      appendUser();
      reply(
        commandReply
          ? Promise.resolve(commandReply)
          : runAction(action as ChatAction),
      );
      return true;
    }
    if (llmReady === false) {
      // Said once, under the composer: the setup card above already offers
      // "Set up AI", a toast repeated it (R-SHELL-10). The draft stays.
      setNeedsAi(true);
      return false;
    }
    // Wording alone was not clear: with a dashboard on screen (or when the
    // message is about dashboards) a short AI call decides whether it asks
    // for a new dashboard, a change, or is an ordinary question.
    if (canEditDashboard || mentionsDashboard(text)) {
      appendUser();
      setActionPending(true);
      void window.api
        .classifyChatIntent({ message: text, dashboardTitle: shownDashboard })
        .catch(() => ({ intent: "chat" as const }))
        .then(({ intent }) => {
          if (intent === "chat") {
            setActionPending(false);
            respond();
          } else {
            reply(buildDashboard(text, intent));
          }
        });
      return true;
    }
    send(text);
    return true;
  }

  /** Shows an app reply (command, action) once it is ready. */
  function reply(content: Promise<string>): void {
    setActionPending(true);
    void content
      .catch((err: unknown) =>
        t("chat.actions.failed", { error: errorReason(err) }),
      )
      .then((text) => {
        useConversationStore
          .getState()
          .appendMessage({ role: "assistant", content: text, source: "app" });
        void useConversationStore.getState().persistActive();
      })
      .finally(() => setActionPending(false));
  }

  const lastAssistant = messages.map((m) => m.role).lastIndexOf("assistant");
  /** Replies to local commands are app messages, not AI answers: there is
      nothing to regenerate. */
  function answersCommand(index: number): boolean {
    if (messages[index]?.source === "app") return true;
    // Conversations saved before replies were tagged: judge by the question.
    for (let i = index - 1; i >= 0; i--) {
      if (messages[i].role !== "user") continue;
      const q = messages[i].content;
      return (
        parseChatAction(q, locations, { canEditDashboard: true }) !== null ||
        (isCommand?.(q) ?? false)
      );
    }
    return true;
  }
  const empty = messages.length === 0 && !streaming && !actionPending;
  const contextLine = [
    t("chat.context", {
      portfolio: portfolioName(sessionName, t),
      count: dealerships.length,
    }),
    ...(selected ? [t("chat.contextSelected", { name: selected.name })] : []),
  ].join(" · ");
  const promptChips = (
    <div className="flex max-w-full flex-wrap justify-center gap-1.5">
      {prompts.map((prompt) => (
        // Suggestion chips: outline buttons, wrapping instead of cut off.
        <Button
          key={prompt}
          type="button"
          variant="outline"
          size="xs"
          className="h-auto max-w-full whitespace-normal rounded-full py-1 text-left font-normal text-muted-foreground"
          onClick={() => submit(prompt)}
        >
          {prompt}
        </Button>
      ))}
    </div>
  );

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden border-l bg-card">
      <div className="flex min-w-0 shrink-0 items-center gap-1 border-b px-3 py-2">
        <ConversationPicker
          conversations={list.slice(0, RECENT_THREADS)}
          activeId={activeId}
          activeName={activeName}
          onSelect={(id) => void selectConversation(id)}
          onRename={(id, name) => void renameConversation(id, name)}
          onDelete={(id) => void deleteConversation(id)}
        />
        <HintButton
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={newConversation}
          aria-label={t("ui.newChatThread")}
        >
          <Plus />
        </HintButton>
        {onClose && (
          <HintButton
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label={t("dashboard.closeAssistant")}
          >
            <X />
          </HintButton>
        )}
      </div>

      {/* What the AI sees, and — once, behind the ⓘ — what its answers rest
          on and what they are not, instead of a note under every answer. */}
      <div className="flex shrink-0 items-start gap-1.5 border-b bg-muted/30 px-3 py-1.5 text-xs leading-snug text-muted-foreground">
        <Database className="mt-px size-3.5 shrink-0" />
        {/* Long portfolio or site names are clamped, in full on hover. */}
        <Tooltip delayDuration={300}>
          <TooltipTrigger asChild>
            <span className="line-clamp-2 min-w-0 flex-1 break-words">
              {contextLine}
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-72">
            {contextLine}
          </TooltipContent>
        </Tooltip>
        <span className="-my-1 shrink-0">
          <TileInfo
            align="end"
            label={t("chat.provenanceTopic")}
            text={t("chat.provenance", { model: RISK_MODEL_VERSION })}
          />
        </span>
      </div>

      {/* A column, so the empty state fills the rest below the setup card
          instead of a full height of its own that pushed the card away. */}
      <div
        ref={scrollRef}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        {llmReady === false && (
          <div className="shrink-0 px-4 pt-4">
            <LlmSetupNotice />
          </div>
        )}
        {empty && llmReady === false ? (
          // No AI: the setup card is the empty state; only offer commands
          // the app runs without it.
          <div className="flex flex-col items-center gap-2 px-4 py-4 text-center">
            <p className="text-xs text-muted-foreground">
              {t("chat.commandsWithoutAi")}
            </p>
            {promptChips}
          </div>
        ) : empty ? (
          <EmptyState
            compact
            icon={MessageSquare}
            title={t("chat.emptyTitle")}
            description={t("chat.emptyChat")}
            action={promptChips}
            className="flex-1"
          />
        ) : (
          <LocationLinkContext.Provider value={onOpenLocation}>
            {/* A chat log: new answers are announced once complete
                (aria-busy holds them back while tokens stream in). */}
            <div
              role="log"
              aria-live="polite"
              aria-relevant="additions"
              aria-busy={streaming || actionPending}
              className="space-y-4 px-4 py-4"
            >
              {messages.map((m, i) => (
                <MessageBubble
                  key={`${activeId}-${i}-${m.role}`}
                  role={m.role}
                  content={
                    m.role === "assistant"
                      ? linkifyLocations(m.content, locations)
                      : m.content
                  }
                  numberCheck={m.numberCheck}
                  latest={i === lastAssistant}
                  onRegenerate={
                    i === lastAssistant &&
                    !streaming &&
                    llmReady !== false &&
                    !answersCommand(i)
                      ? regenerate
                      : undefined
                  }
                />
              ))}
              {actionPending && (
                <MessageBubble
                  role="assistant"
                  content=""
                  pending
                  pendingLabel={
                    dashboardBuilding
                      ? shownDashboard
                        ? t("a2ui.updating")
                        : t("a2ui.building")
                      : undefined
                  }
                />
              )}
              {portfolioQuery && (
                <PortfolioQueryResult computed={portfolioQuery} />
              )}
              {lookups && lookups.length > 0 && (
                <p className="flex items-start gap-1.5 px-1 text-xs text-muted-foreground">
                  <Database className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    {t("chat.lookups.used")}{" "}
                    {lookups
                      .map(
                        (l) =>
                          `${t(`chat.lookups.tool.${l.tool}`)} – ${l.name}${l.ok ? "" : ` (${t("chat.lookups.failed")})`}`,
                      )
                      .join(" · ")}
                  </span>
                </p>
              )}
              {externalLookups.length > 0 && (
                <p className="flex items-start gap-1.5 px-1 text-xs text-muted-foreground">
                  <Database className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    {t("chat.lookups.external")}{" "}
                    {externalLookups
                      .map(
                        (l) =>
                          `${l.server} – ${l.tool}${l.ok ? "" : ` (${t("chat.lookups.failed")})`}`,
                      )
                      .join(" · ")}
                  </span>
                </p>
              )}
              {toolsToApprove.length > 0 && (
                <p className="flex items-start gap-1.5 px-1 text-xs text-muted-foreground">
                  <Database className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    {t("chat.lookups.needsApproval", {
                      tools: toolsToApprove
                        .map((tool) => `${tool.server} – ${tool.tool}`)
                        .join(" · "),
                    })}
                  </span>
                </p>
              )}
              {streaming && (
                <MessageBubble
                  role="assistant"
                  content={
                    lookingUp ? "" : linkifyLocations(streamingText, locations)
                  }
                  pending
                  pendingLabel={
                    lookingUp ? (
                      t("chat.lookups.running")
                    ) : (
                      <AiWaiting thinking={thinking} />
                    )
                  }
                />
              )}
              {error && <LlmErrorMessage error={error} />}
            </div>
            {/* Without AI the offline commands stay at hand after the first
                one ran (UW-26). */}
            {llmReady === false && !streaming && !actionPending && (
              <div className="flex flex-col items-center gap-2 px-4 pb-4 text-center">
                <p className="text-xs text-muted-foreground">
                  {t("chat.commandsWithoutAi")}
                </p>
                {promptChips}
              </div>
            )}
          </LocationLinkContext.Provider>
        )}
      </div>

      <div className="shrink-0 border-t bg-background px-3 py-3">
        <Omnibox
          modes={["chat"]}
          onPickAddress={() => undefined}
          onAskQuestion={submit}
          disabled={streaming || actionPending}
          onStop={streaming ? stop : undefined}
          draft={draft}
          compact
        />
        {showNeedsAi && (
          <p
            className="mt-1.5 px-1 text-xs text-muted-foreground"
            role="status"
          >
            {t("chat.needsAi")}
          </p>
        )}
      </div>
    </div>
  );
}
