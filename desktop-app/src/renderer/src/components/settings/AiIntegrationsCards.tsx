import { useCallback, useEffect, useState } from "react";
import { FoldableCard } from "@renderer/components/common/FoldableCard";
import { useTranslation } from "react-i18next";
import { Copy, FileDown, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { formatDateTime, num } from "@renderer/lib/format";
import { cn } from "@renderer/lib/utils";
import { notify } from "@renderer/lib/notify";
import i18n from "@renderer/i18n";
import type { Settings } from "@shared/types";
import {
  DEFAULT_GATEWAY_SETTINGS,
  GATEWAY_TOKEN_PLACEHOLDER,
  GATEWAY_TOKEN_SLOT,
  claudeCodeCommand,
  gatewayBaseUrl,
  maskToken,
  type AgentGatewaySettings,
  type AgentGatewayStatus,
} from "@shared/agent-gateway";
import {
  MCP_CLIENT_MAX_SERVERS,
  toolApproval,
  validateMcpServerUrl,
  withToolAllowed,
  type McpRemoteTool,
  type McpServerConfig,
  type McpServerTools,
} from "@shared/mcp-client";
import {
  AI_LOG_DEFAULT_MAX_ENTRIES,
  type AiLogDetail,
  type AiLogPage,
} from "@shared/ai-log";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Checkbox } from "@renderer/components/ui/checkbox";
import { Input } from "@renderer/components/ui/input";
import { Switch } from "@renderer/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { SettingInfo } from "./SettingInfo";
import { SettingRow } from "./SettingRow";
import { agentGatewayBlock } from "@shared/policy";
import { useManagedPolicy } from "./ManagedPolicy";

type UpdateSettings = (partial: Partial<Settings>) => Promise<void>;
type CardProps = Readonly<{ settings: Settings; onUpdate: UpdateSettings }>;

/**
 * A switch with its label and hint, used by all three cards. A switch that
 * depends on another one is shown off and faded while that one is off.
 */
function SwitchRow({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: Readonly<{
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}>): React.JSX.Element {
  return (
    <SettingRow
      label={label}
      hint={hint}
      className={disabled ? "opacity-60" : undefined}
    >
      <Switch
        checked={checked && !disabled}
        disabled={disabled}
        onCheckedChange={onChange}
        aria-label={label}
      />
    </SettingRow>
  );
}

/**
 * The record book's name for the feature that sent a request: the IPC
 * channel ("llm:chatTools", "llm:stream:chat") as a translated label.
 */
export function aiFeatureLabel(feature: string): string {
  // A tool call another agent made through the agent gateway.
  const tool = /^gateway:[a-z-]+:(.+)$/.exec(feature)?.[1];
  if (tool) return i18n.t("aiLog.feature.gatewayTool", { tool });
  // A call of the chat to a connected MCP server.
  const external = /^mcp:(.+)$/.exec(feature)?.[1];
  if (external) return i18n.t("aiLog.feature.mcpTool", { tool: external });
  const slug = feature.replace(/^llm:/, "").replaceAll(":", "_");
  const key = `aiLog.feature.${slug}`;
  return i18n.exists(key) ? i18n.t(key) : i18n.t("aiLog.feature.other");
}

/** Entry limits offered for the record book (the default among them). */
const AI_LOG_ENTRY_OPTIONS = [
  1_000,
  AI_LOG_DEFAULT_MAX_ENTRIES,
  20_000,
  100_000,
];
/** Age limits offered, in days; "none" keeps entries regardless of age. */
const AI_LOG_DAY_OPTIONS = [90, 365, 730, 1_825];

/** How long the record book keeps entries (count and age). */
function AiLogRetentionRows({
  settings,
  onUpdate,
}: CardProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const retention = settings.aiLogRetention ?? {};
  const entries = retention.maxEntries ?? AI_LOG_DEFAULT_MAX_ENTRIES;
  const entryOptions = AI_LOG_ENTRY_OPTIONS.includes(entries)
    ? AI_LOG_ENTRY_OPTIONS
    : [...AI_LOG_ENTRY_OPTIONS, entries].sort((a, b) => a - b);
  const dayOptions =
    retention.maxDays == null || AI_LOG_DAY_OPTIONS.includes(retention.maxDays)
      ? AI_LOG_DAY_OPTIONS
      : [...AI_LOG_DAY_OPTIONS, retention.maxDays].sort((a, b) => a - b);
  return (
    <>
      <SettingRow
        label={t("aiLog.retention.entries")}
        hint={t("aiLog.retention.entriesHint")}
        labelId="ai-log-entries"
      >
        <Select
          value={String(entries)}
          onValueChange={(value) =>
            void onUpdate({
              aiLogRetention: { ...retention, maxEntries: Number(value) },
            })
          }
        >
          <SelectTrigger
            className="w-full sm:w-44"
            aria-labelledby="ai-log-entries"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {entryOptions.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n.toLocaleString(i18n.language)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>
      <SettingRow
        label={t("aiLog.retention.days")}
        hint={t("aiLog.retention.daysHint")}
        labelId="ai-log-days"
      >
        <Select
          value={retention.maxDays == null ? "none" : String(retention.maxDays)}
          onValueChange={(value) => {
            const { maxDays: _drop, ...rest } = retention;
            void onUpdate({
              aiLogRetention:
                value === "none" ? rest : { ...rest, maxDays: Number(value) },
            });
          }}
        >
          <SelectTrigger
            className="w-full sm:w-44"
            aria-labelledby="ai-log-days"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{t("aiLog.retention.noLimit")}</SelectItem>
            {dayOptions.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {t("aiLog.retention.daysValue", { count: n })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>
    </>
  );
}

/** Model, tokens, prompt and location of one record-book entry. */
function AiLogDetailFacts({
  detail,
}: Readonly<{ detail: AiLogDetail }>): React.JSX.Element | null {
  const { t } = useTranslation();
  const lines = [
    detail.resolvedModel &&
      (detail.kind === "tool"
        ? t("aiLog.caller", { caller: detail.resolvedModel })
        : t("aiLog.resolvedModel", { model: detail.resolvedModel })),
    (detail.inputTokens != null || detail.outputTokens != null) &&
      [
        t("aiLog.tokens", {
          input: detail.inputTokens ?? "–",
          output: detail.outputTokens ?? "–",
        }),
        detail.cachedInputTokens
          ? t("aiLog.tokensCached", { cached: detail.cachedInputTokens })
          : null,
      ]
        .filter(Boolean)
        .join(", "),
    (detail.promptId || detail.promptHash) &&
      t("aiLog.prompt", {
        id: [detail.promptId, detail.promptHash].filter(Boolean).join(" · "),
      }),
    detail.siteId && t("aiLog.site", { id: detail.siteId }),
    detail.runId && t("aiLog.run", { id: detail.runId }),
  ].filter((line): line is string => Boolean(line));
  if (lines.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-muted-foreground">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

// --- Agent gateway -----------------------------------------------------------

/**
 * Local agent gateway: lets other AI tools on this computer read the
 * portfolio over MCP, A2A and AG-UI and, with its own switch, operate the
 * app window over MCP. Off by default.
 */
export function AgentGatewayCard({
  settings,
  onUpdate,
}: CardProps): React.JSX.Element {
  const { t } = useTranslation();
  // IT can forbid the gateway machine-wide (policy `agentGateway: false`,
  // or AI switched off without allowing the gateway explicitly).
  const gatewayBlock = agentGatewayBlock(useManagedPolicy());
  const gatewayForbidden = gatewayBlock !== null;
  const gateway: AgentGatewaySettings = {
    ...DEFAULT_GATEWAY_SETTINGS,
    ...settings.agentGateway,
    ...(gatewayForbidden ? { enabled: false } : {}),
  };
  const [status, setStatus] = useState<AgentGatewayStatus | null>(null);
  const [port, setPort] = useState(String(gateway.port));

  const refresh = useCallback(() => {
    void window.api
      .gatewayStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);
  // The server starts asynchronously after a settings change.
  useEffect(() => {
    refresh();
    const timer = setTimeout(refresh, 600);
    return () => clearTimeout(timer);
  }, [refresh, settings.agentGateway]);
  useEffect(() => setPort(String(gateway.port)), [gateway.port]);

  const save = (partial: Partial<AgentGatewaySettings>): void =>
    void onUpdate({ agentGateway: { ...gateway, ...partial } });

  function savePort(): void {
    const value = Number(port);
    if (!Number.isInteger(value) || value < 1024 || value > 65535) {
      notify.error(t("agentGateway.portInvalid"));
      setPort(String(gateway.port));
      return;
    }
    if (value !== gateway.port) save({ port: value });
  }

  const base = gatewayBaseUrl(status?.port ?? gateway.port);
  // The window never holds the token: text is built with a placeholder
  // and the main process fills it in when it copies (gateway:copySetup).
  const token = status?.hasToken ? GATEWAY_TOKEN_PLACEHOLDER : "";
  const copySetup = (text: string): void =>
    void window.api
      .copyGatewaySetup(text)
      .then(({ ok }) =>
        ok
          ? notify.success(t("agentGateway.copied"))
          : notify.error(t("common.copyFailed")),
      )
      .catch((error: unknown) =>
        notify.error(t("common.copyFailed"), { cause: error }),
      );
  async function saveDesktopPackage(): Promise<void> {
    try {
      const { path } = await window.api.saveClaudeDesktopPackage();
      if (path) notify.exported("agentGateway.claude.desktop.saved", path);
    } catch (error) {
      notify.failed(error, t("ui.exportFailed"));
    }
  }
  const activePort = status?.port ?? gateway.port;
  const claudeCommand = claudeCodeCommand(activePort, token);
  const snippets = [
    {
      // Meant for a chat: the command in it names the place of the token,
      // never the token, so it is copied like any other text.
      key: "prompt",
      text: t("agentGateway.claudePrompt", {
        command: claudeCodeCommand(activePort, GATEWAY_TOKEN_SLOT),
        slot: GATEWAY_TOKEN_SLOT,
      }),
      copy: (text: string) => void notify.copy(text, t("agentGateway.copied")),
    },
    { key: "command", text: claudeCommand, copy: copySetup },
  ] as const;

  return (
    <FoldableCard
      title={t("agentGateway.title")}
      titleExtra={
        <SettingInfo
          topic="agentGateway"
          label={t("agentGateway.title")}
          doc="settings#agent-gateway"
        />
      }
      badge={
        gateway.enabled &&
        status && (
          <Badge variant={status.running ? "secondary" : "destructive"}>
            {status.running
              ? t("agentGateway.running", { port: status.port })
              : t("agentGateway.stopped")}
          </Badge>
        )
      }
      foldId="settings.gateway"
      // Switched on but not running needs the user.
      defaultOpen={gateway.enabled && status?.running === false}
      summary={t("agentGateway.summary")}
      // No long description under the title: the ⓘ holds it, the summary
      // line stays (FIX_RULES 6, R-SET-05).
      contentClassName="space-y-4"
    >
      <div className="divide-y">
        <SwitchRow
          label={t("agentGateway.enable")}
          hint={
            gatewayBlock === "aiOff"
              ? t("settings.managed.gatewayAiOff")
              : gatewayForbidden
                ? t("settings.managed.locked")
                : gateway.enabled
                  ? t("agentGateway.enableHint")
                  : t("agentGateway.enableFirst")
          }
          checked={gateway.enabled}
          disabled={gatewayForbidden}
          onChange={(enabled) => save({ enabled })}
        />
        <SwitchRow
          label={t("agentGateway.mcp")}
          hint={t("agentGateway.mcpHint")}
          checked={gateway.mcp}
          disabled={!gateway.enabled}
          onChange={(mcp) => save({ mcp })}
        />
        <SwitchRow
          label={t("agentGateway.control")}
          hint={t("agentGateway.controlHint")}
          checked={gateway.control}
          disabled={!gateway.enabled || !gateway.mcp}
          onChange={(control) => save({ control })}
        />
        <SwitchRow
          label={t("agentGateway.a2a")}
          hint={t("agentGateway.a2aHint")}
          checked={gateway.a2a}
          disabled={!gateway.enabled}
          onChange={(a2a) => save({ a2a })}
        />
        <SwitchRow
          label={t("agentGateway.agUi")}
          hint={t("agentGateway.agUiHint")}
          checked={gateway.agUi}
          disabled={!gateway.enabled}
          onChange={(agUi) => save({ agUi })}
        />
        <SettingRow
          label={t("agentGateway.port")}
          hint={t("agentGateway.portHint")}
        >
          <Input
            className="w-28"
            inputMode="numeric"
            value={port}
            aria-label={t("agentGateway.port")}
            onChange={(e) => setPort(e.target.value)}
            onBlur={savePort}
          />
        </SettingRow>
      </div>

      {gateway.enabled && status?.error && (
        <p className="text-sm text-destructive">
          {t("agentGateway.startFailed", { error: status.error })}
        </p>
      )}

      {gateway.enabled && status?.running && token && (
        <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-xs">
          <p className="font-medium">{t("agentGateway.connect")}</p>
          <ul className="space-y-1 font-mono">
            {gateway.mcp && <li>MCP: {base}/mcp</li>}
            {gateway.a2a && <li>A2A: {base}/.well-known/agent-card.json</li>}
            {gateway.agUi && <li>AG-UI: {base}/ag-ui</li>}
          </ul>
          <p className="text-muted-foreground">{t("agentGateway.tokenHint")}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => copySetup(GATEWAY_TOKEN_PLACEHOLDER)}
            >
              <Copy /> {t("agentGateway.copyToken")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                void window.api
                  .rotateGatewayToken()
                  .then((next) => {
                    setStatus(next);
                    notify.success(t("agentGateway.tokenRotated"), {
                      description: t("agentGateway.tokenRotatedHint"),
                    });
                  })
                  .catch((error: unknown) => notify.failed(error))
              }
            >
              <RefreshCw /> {t("agentGateway.rotateToken")}
            </Button>
          </div>
        </div>
      )}
      {gateway.enabled && gateway.mcp && status?.running && token && (
        <div className="space-y-3">
          <div>
            <p className="text-sm font-medium">
              {t("agentGateway.claude.title")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("agentGateway.claude.description")}
            </p>
          </div>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium">
                {t("agentGateway.claude.desktop.title")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("agentGateway.claude.desktop.hint")}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => void saveDesktopPackage()}
            >
              <FileDown /> {t("agentGateway.claude.desktop.save")}
            </Button>
          </div>
          {snippets.map((snippet) => (
            <div key={snippet.key} className="space-y-1.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {t(`agentGateway.claude.${snippet.key}.title`)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t(`agentGateway.claude.${snippet.key}.hint`, {
                      slot: GATEWAY_TOKEN_SLOT,
                    })}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => snippet.copy(snippet.text)}
                >
                  <Copy /> {t("aiInsight.copy")}
                </Button>
              </div>
              {/* The command shows the token hidden; its copy carries it. */}
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-2 font-mono text-xs [overflow-wrap:anywhere]">
                {maskToken(snippet.text, token)}
              </pre>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {t("agentGateway.privacy")}
      </p>
    </FoldableCard>
  );
}

// --- External MCP servers ----------------------------------------------------

function serverId(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "server";
  return `${slug}-${globalThis.crypto.randomUUID().slice(0, 6)}`;
}

/** The names of a tool's inputs, i.e. what the server can be sent. */
function inputNames(tool: McpRemoteTool): string[] {
  const properties = (tool.inputSchema as { properties?: unknown } | null)
    ?.properties;
  return typeof properties === "object" && properties !== null
    ? Object.keys(properties).slice(0, 20)
    : [];
}

/**
 * One read-only tool with its tick. A tool that is no longer what the user
 * allowed is unticked, says why, and shows its whole description.
 */
function McpToolRow({
  server,
  tool,
  onAllow,
}: Readonly<{
  server: McpServerConfig;
  tool: McpRemoteTool;
  onAllow: (allow: boolean) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const approval = toolApproval(server, tool);
  const pending = { changed: "Changed", unconfirmed: "Unconfirmed" } as const;
  const reason =
    approval === "changed" || approval === "unconfirmed"
      ? (`mcpServers.approval${pending[approval]}` as const)
      : null;
  const inputs = inputNames(tool);
  return (
    <label className="flex items-start gap-2 text-xs">
      <Checkbox
        className="mt-0.5"
        checked={approval === "allowed"}
        aria-label={t("mcpServers.allowTool", { tool: tool.name })}
        onCheckedChange={(checked) => onAllow(checked === true)}
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="font-mono">{tool.name}</span>
        {reason && (
          <Badge variant="warning" className="ml-2">
            {t(reason)}
          </Badge>
        )}
        {reason && <span className="block">{t(`${reason}Hint`)}</span>}
        {tool.description && (
          <span
            className={cn(
              "block text-muted-foreground",
              !reason && "line-clamp-3",
            )}
          >
            {tool.description}
          </span>
        )}
        {inputs.length > 0 && (
          <span className="block text-muted-foreground">
            {t("mcpServers.toolInputs", { names: inputs.join(", ") })}
          </span>
        )}
      </span>
    </label>
  );
}

/** Tools allowed before the app remembered what they looked like. */
function unconfirmedTools(server: McpServerConfig): string[] {
  return (server.allowedTools ?? []).filter(
    (name) => !server.toolDigests?.[name],
  );
}

/** External MCP servers whose read-only tools the chat may use. */
export function McpServersCard({
  settings,
  onUpdate,
}: CardProps): React.JSX.Element {
  const { t } = useTranslation();
  const servers = settings.mcpServers ?? [];
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState<string | null>(null);
  const [tools, setTools] = useState<Record<string, McpServerTools>>({});
  // Removing also deletes the stored token: confirmed first.
  const [confirmRemove, setConfirmRemove] = useState<McpServerConfig | null>(
    null,
  );

  const toConfirm = servers.some((s) => unconfirmedTools(s).length > 0);
  const urlCheck = url.trim() === "" ? null : validateMcpServerUrl(url);
  const save = (next: McpServerConfig[]): Promise<void> =>
    onUpdate({ mcpServers: next });

  async function add(): Promise<void> {
    if (!name.trim() || !urlCheck?.ok) return;
    await save([
      ...servers,
      {
        id: serverId(name),
        name: name.trim(),
        url: urlCheck.url,
        enabled: true,
      },
    ]);
    setName("");
    setUrl("");
  }

  async function test(id: string): Promise<void> {
    setTesting(id);
    try {
      const result = await window.api.mcpServerTools(id);
      setTools((current) => ({ ...current, [id]: result }));
    } catch (error) {
      notify.error(t("mcpServers.testFailed"), { cause: error });
    } finally {
      setTesting(null);
    }
  }

  async function saveToken(id: string): Promise<void> {
    try {
      await window.api.setMcpServerToken(id, tokens[id] ?? "");
      setTokens((current) => ({ ...current, [id]: "" }));
      // Re-save so the settings reload with the new `hasToken` flag.
      await save(servers);
    } catch (error) {
      notify.failed(error, t("common.saveFailed"));
    }
  }

  async function setAllowed(
    server: McpServerConfig,
    tool: McpRemoteTool,
    allow: boolean,
  ): Promise<void> {
    try {
      await save(
        servers.map((s) =>
          s.id === server.id ? withToolAllowed(s, tool, allow) : s,
        ),
      );
    } catch (error) {
      notify.failed(error, t("common.saveFailed"));
    }
  }

  async function remove(id: string): Promise<void> {
    try {
      await window.api.setMcpServerToken(id, "");
    } catch {
      // Without a keychain there is no stored token to remove.
    }
    await save(servers.filter((s) => s.id !== id));
  }

  return (
    <FoldableCard
      title={t("mcpServers.title")}
      titleExtra={
        <SettingInfo
          topic="mcp"
          label={t("mcpServers.title")}
          doc="settings#mcp"
        />
      }
      badge={
        toConfirm && (
          <Badge variant="warning">{t("mcpServers.approvalUnconfirmed")}</Badge>
        )
      }
      foldId="settings.mcp"
      // Tools wait for the user's confirmation.
      defaultOpen={toConfirm}
      summary={
        servers.length > 0
          ? servers.map((server) => server.name).join(" · ")
          : t("mcpServers.summary")
      }
      // No long description under the title: the ⓘ holds it, the summary
      // line stays (FIX_RULES 6, R-SET-05).
      contentClassName="space-y-4"
    >
      {servers.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("mcpServers.empty")}</p>
      )}
      {servers.map((server) => {
        const listed = tools[server.id];
        const readOnly = listed?.tools.filter((tool) => tool.readOnly) ?? [];
        const unconfirmed = unconfirmedTools(server);
        const allowed = (server.allowedTools ?? []).filter(
          (name) => !unconfirmed.includes(name),
        );
        return (
          <div key={server.id} className="space-y-2 rounded-md border p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{server.name}</p>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {server.url}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Switch
                  checked={server.enabled}
                  aria-label={t("mcpServers.enabled", { name: server.name })}
                  onCheckedChange={(enabled) =>
                    void save(
                      servers.map((s) =>
                        s.id === server.id ? { ...s, enabled } : s,
                      ),
                    )
                  }
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={testing !== null}
                  onClick={() => void test(server.id)}
                >
                  {testing === server.id && (
                    <Loader2 className="animate-spin" />
                  )}
                  {t("mcpServers.test")}
                </Button>
                <HintButton
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("mcpServers.remove", { name: server.name })}
                  onClick={() => setConfirmRemove(server)}
                >
                  <Trash2 />
                </HintButton>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="password"
                autoComplete="off"
                className="h-8"
                value={tokens[server.id] ?? ""}
                placeholder={
                  server.hasToken
                    ? t("mcpServers.tokenStored")
                    : t("mcpServers.tokenPlaceholder")
                }
                aria-label={t("mcpServers.tokenPlaceholder")}
                onChange={(e) =>
                  setTokens((current) => ({
                    ...current,
                    [server.id]: e.target.value,
                  }))
                }
              />
              <Button
                variant="outline"
                size="sm"
                disabled={!(tokens[server.id] ?? "").trim() && !server.hasToken}
                onClick={() => void saveToken(server.id)}
              >
                {(tokens[server.id] ?? "").trim() || !server.hasToken
                  ? t("mcpServers.tokenSave")
                  : t("mcpServers.tokenRemove")}
              </Button>
            </div>
            {listed ? (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">
                  {t("mcpServers.tools", {
                    server: listed.serverName,
                    total: listed.tools.length,
                    usable: readOnly.length,
                  })}
                </p>
                {/* The read-only mark is the server's claim; the user decides. */}
                {readOnly.map((tool) => (
                  <McpToolRow
                    key={tool.name}
                    server={server}
                    tool={tool}
                    onAllow={(allow) => void setAllowed(server, tool, allow)}
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-1 text-xs text-muted-foreground">
                {allowed.length > 0 && (
                  <p>
                    {t("mcpServers.allowedSummary", {
                      tools: allowed.join(", "),
                    })}
                  </p>
                )}
                {unconfirmed.length > 0 && (
                  <p className="text-foreground">
                    {t("mcpServers.unconfirmedSummary", {
                      tools: unconfirmed.join(", "),
                    })}
                  </p>
                )}
                {allowed.length + unconfirmed.length === 0 && (
                  <p>{t("mcpServers.noneAllowed")}</p>
                )}
              </div>
            )}
          </div>
        );
      })}

      {servers.length < MCP_CLIENT_MAX_SERVERS && (
        <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
          <Input
            value={name}
            maxLength={60}
            placeholder={t("mcpServers.namePlaceholder")}
            aria-label={t("mcpServers.namePlaceholder")}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            value={url}
            maxLength={500}
            placeholder="https://…/mcp"
            aria-label={t("mcpServers.urlLabel")}
            aria-invalid={urlCheck != null && !urlCheck.ok}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Button
            variant="outline"
            disabled={!name.trim() || !urlCheck?.ok}
            onClick={() => void add()}
          >
            <Plus /> {t("mcpServers.add")}
          </Button>
          {urlCheck && !urlCheck.ok && (
            <p className="text-sm text-destructive sm:col-span-3">
              {t(`mcpServers.urlProblem.${urlCheck.problem}`)}
            </p>
          )}
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t("mcpServers.privacy")}</p>
      <Dialog
        open={confirmRemove !== null}
        onOpenChange={(open) => !open && setConfirmRemove(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("mcpServers.removeTitle", { name: confirmRemove?.name ?? "" })}
            </DialogTitle>
            <DialogDescription>{t("mcpServers.removeText")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t("common.cancel")}</Button>
            </DialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                const server = confirmRemove;
                setConfirmRemove(null);
                if (server) void remove(server.id);
              }}
            >
              <Trash2 />
              {t("mcpServers.removeConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </FoldableCard>
  );
}

// --- AI record book ----------------------------------------------------------

/** Every request sent to an AI provider, kept locally and exportable. */
export function AiLogCard({
  settings,
  onUpdate,
}: CardProps): React.JSX.Element {
  const { t } = useTranslation();
  const [page, setPage] = useState<AiLogPage | null>(null);
  const [detail, setDetail] = useState<AiLogDetail | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const enabled = settings.aiLogEnabled !== false;

  const load = useCallback(() => {
    void window.api
      .listAiLog(0)
      .then(setPage)
      .catch(() => setPage({ entries: [], total: 0 }));
  }, []);
  useEffect(load, [load]);

  async function exportLog(format: "json" | "csv"): Promise<void> {
    try {
      const { path } = await window.api.exportAiLog(format);
      if (path) notify.exported("aiLog.exported", path);
    } catch (error) {
      notify.failed(error, t("ui.exportFailed"));
    }
  }

  async function clear(): Promise<void> {
    try {
      await window.api.clearAiLog();
      setConfirmClear(false);
      load();
    } catch (error) {
      notify.failed(error);
    }
  }

  return (
    <FoldableCard
      title={t("aiLog.title")}
      foldId="settings.aiLog"
      summary={
        !enabled
          ? t("aiLog.summaryOff")
          : page && page.total > 0
            ? t("aiLog.summaryCount", {
                count: page.total,
                total: num(page.total),
              })
            : t("aiLog.summary")
      }
      description={t("aiLog.description")}
      contentClassName="space-y-4"
    >
      {/* Rows divided like every other settings card; the rows bring
          their own padding, so no extra gap between them. */}
      <div className="divide-y">
        <SwitchRow
          label={t("aiLog.enable")}
          hint={t("aiLog.enableHint")}
          checked={enabled}
          onChange={(aiLogEnabled) => void onUpdate({ aiLogEnabled })}
        />
        <AiLogRetentionRows settings={settings} onUpdate={onUpdate} />
      </div>
      {page && page.entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("aiLog.empty")}</p>
      ) : (
        page && (
          <div className="max-h-80 overflow-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("aiLog.col.time")}</TableHead>
                  <TableHead>{t("aiLog.col.feature")}</TableHead>
                  <TableHead>{t("aiLog.col.model")}</TableHead>
                  <TableHead>{t("aiLog.col.destination")}</TableHead>
                  <TableHead>{t("aiLog.col.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.entries.map((entry) => (
                  <TableRow
                    key={entry.id}
                    tabIndex={0}
                    className="cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    onClick={() =>
                      void window.api.getAiLogEntry(entry.id).then(setDetail)
                    }
                    onKeyDown={(e) => {
                      // Enter and Space open the entry, as for a button.
                      if (e.key !== "Enter" && e.key !== " ") return;
                      e.preventDefault();
                      void window.api.getAiLogEntry(entry.id).then(setDetail);
                    }}
                  >
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatDateTime(entry.at)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {aiFeatureLabel(entry.feature)}
                    </TableCell>
                    <TableCell className="max-w-40 truncate text-xs">
                      {entry.model}
                    </TableCell>
                    <TableCell className="text-xs">
                      {entry.local ? (
                        <Badge variant="secondary">{t("aiLog.local")}</Badge>
                      ) : (
                        entry.endpointHost
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      <Badge
                        variant={
                          entry.status === "ok"
                            ? "outline"
                            : entry.status === "error"
                              ? "destructive"
                              : "secondary"
                        }
                      >
                        {t(`aiLog.status.${entry.status}`)}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )
      )}
      {page && page.total > page.entries.length && (
        <p className="text-xs text-muted-foreground">
          {t("aiLog.more", {
            shown: page.entries.length,
            total: page.total,
          })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw /> {t("aiLog.refresh")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!page || page.total === 0}
          onClick={() => void exportLog("json")}
        >
          <FileDown /> {t("aiLog.export")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!page || page.total === 0}
          onClick={() => void exportLog("csv")}
        >
          <FileDown /> {t("aiLog.exportCsv")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={!page || page.total === 0}
          onClick={() => setConfirmClear(true)}
        >
          <Trash2 /> {t("aiLog.clear")}
        </Button>
      </div>

      <Dialog
        open={detail !== null}
        onOpenChange={(o) => !o && setDetail(null)}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {detail ? aiFeatureLabel(detail.feature) : ""}
            </DialogTitle>
            <DialogDescription>
              {detail &&
                t("aiLog.detailMeta", {
                  time: formatDateTime(detail.at),
                  provider: detail.provider,
                  model: detail.model,
                  host: detail.endpointHost,
                  seconds: (detail.durationMs / 1000).toFixed(1),
                  images: detail.imageCount,
                })}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="max-h-[60vh] space-y-3 overflow-auto text-xs">
              <AiLogDetailFacts detail={detail} />
              {detail.error && (
                <p className="text-destructive">{detail.error}</p>
              )}
              <div>
                <p className="mb-1 font-medium">{t("aiLog.request")}</p>
                <pre className="whitespace-pre-wrap rounded-md border bg-muted/40 p-2">
                  {detail.request}
                </pre>
              </div>
              <div>
                <p className="mb-1 font-medium">{t("aiLog.response")}</p>
                <pre className="whitespace-pre-wrap rounded-md border bg-muted/40 p-2">
                  {detail.response || "—"}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={confirmClear} onOpenChange={setConfirmClear}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("aiLog.clearTitle")}</DialogTitle>
            <DialogDescription>{t("aiLog.clearDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t("common.cancel")}</Button>
            </DialogClose>
            <Button variant="destructive" onClick={() => void clear()}>
              {t("aiLog.clear")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </FoldableCard>
  );
}
