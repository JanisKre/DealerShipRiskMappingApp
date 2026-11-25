import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  PlugZap,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { errorReason, notify } from "@renderer/lib/notify";
import type { NatCatConnectorTest } from "@shared/ipc-schema";
import {
  NAT_CAT_CATALOG,
  sourceLabel,
  type NatCatCatalogEntry,
} from "@shared/natcat-catalog";
import {
  DEFAULT_NAT_CAT_ROUTING,
  effectiveNatCatRouting,
  isDefaultRouting,
  type NatCatRouting,
} from "@shared/natcat-routing";
import {
  NAT_CAT_API_PROVIDERS,
  type NatCatApiProvider,
  type NatCatSettings,
  type Settings,
} from "@shared/types";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@renderer/components/ui/card";
import { Input } from "@renderer/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import { cn } from "@renderer/lib/utils";
import { SettingInfo } from "./SettingInfo";

function isApiProvider(id: string): id is NatCatApiProvider {
  return (NAT_CAT_API_PROVIDERS as readonly string[]).includes(id);
}

/**
 * Hail data source: screening or a connected provider, a reset to the
 * screening default, and a catalog of providers with their connectors.
 */
export function NatCatSettingsCard({
  settings,
  onSettingsChange,
}: Readonly<{
  settings: Settings;
  onSettingsChange: (next: Settings) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const routing = effectiveNatCatRouting(settings.natCat);
  const connected = NAT_CAT_API_PROVIDERS.filter(
    (p) => routing.connectors[p]?.endpoint,
  );
  const isDefault = isDefaultRouting(routing);

  async function save(partial: Partial<NatCatSettings>): Promise<void> {
    try {
      const next = await window.api.setSettings({
        natCat: {
          ...settings.natCat,
          // Persist the effective routing so legacy CatNet fields migrate.
          provider: settings.natCat?.provider ?? "screening",
          primary: routing.primary,
          connectors: routing.connectors,
          ...partial,
        },
      });
      onSettingsChange(next);
      notify.success(t("common.saved"));
    } catch (err) {
      console.error("Saving NatCat settings failed:", err);
      notify.failed(err, t("common.saveFailed"));
    }
  }

  async function disconnect(provider: NatCatApiProvider): Promise<void> {
    const connectors = { ...routing.connectors };
    delete connectors[provider];
    try {
      await window.api.deleteNatCatApiKey(provider);
    } catch (err) {
      console.error("Deleting NatCat API key failed:", err);
    }
    await save({
      connectors,
      // Nothing may keep pointing at a source that no longer exists.
      primary: routing.primary === provider ? "screening" : routing.primary,
      ...(provider === "swissre-catnet"
        ? { catnetEndpoint: undefined, provider: "screening" }
        : {}),
    });
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-1.5 text-base">
            {t("settings.natCat.title")}
            <SettingInfo
              topic="hailSource"
              label={t("settings.natCat.title")}
              doc="settings#hail-source"
            />
          </CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant={isDefault ? "outline" : "secondary"}>
              {t(
                isDefault
                  ? "settings.natCat.statusDefault"
                  : "settings.natCat.statusLicensed",
              )}
            </Badge>
            <Button
              size="sm"
              variant="outline"
              disabled={isDefault}
              onClick={() => void save({ ...DEFAULT_NAT_CAT_ROUTING })}
              title={t("settings.natCat.resetHint")}
            >
              <RotateCcw />
              {t("settings.natCat.reset")}
            </Button>
          </div>
        </div>
        <CardDescription>{t("settings.natCat.intro")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <HailSourceSelect
          routing={routing}
          connected={connected}
          onChange={(primary) => void save({ primary })}
        />

        <section className="space-y-3">
          <h3 className="text-sm font-medium">
            {t("settings.natCat.catalog.title")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("settings.natCat.catalog.description")}
          </p>
          <ul className="divide-y rounded-md border">
            {NAT_CAT_CATALOG.map((entry) => (
              <CatalogRow
                key={entry.id}
                entry={entry}
                endpoint={
                  isApiProvider(entry.id)
                    ? routing.connectors[entry.id]?.endpoint
                    : undefined
                }
                hasApiKey={
                  isApiProvider(entry.id)
                    ? Boolean(
                        entry.id === "swissre-catnet"
                          ? (routing.connectors[entry.id]?.hasApiKey ??
                              settings.natCat?.catnetHasApiKey)
                          : routing.connectors[entry.id]?.hasApiKey,
                      )
                    : false
                }
                onSave={async (provider, endpoint, apiKey) => {
                  if (apiKey) {
                    try {
                      await window.api.setNatCatApiKey(provider, apiKey);
                    } catch (err) {
                      notify.failed(err, t("common.saveFailed"));
                      return;
                    }
                  }
                  await save({
                    connectors: {
                      ...routing.connectors,
                      [provider]: { endpoint },
                    },
                  });
                }}
                onDisconnect={(provider) => void disconnect(provider)}
              />
            ))}
          </ul>
        </section>
      </CardContent>
    </Card>
  );
}

function HailSourceSelect({
  routing,
  connected,
  onChange,
}: Readonly<{
  routing: NatCatRouting;
  connected: NatCatApiProvider[];
  onChange: (primary: NatCatRouting["primary"]) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const value = routing.primary;
  const selectId = useId();
  return (
    <section className="space-y-3">
      <div className="grid items-center gap-x-3 gap-y-2 sm:grid-cols-[10rem_1fr]">
        <label htmlFor={selectId} className="text-sm font-medium">
          {t("settings.natCat.routing.primary")}
        </label>
        <Select
          value={value}
          onValueChange={(v) => onChange(v as NatCatRouting["primary"])}
        >
          <SelectTrigger id={selectId} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="screening">
              {t("settings.natCat.screeningDefault")}
            </SelectItem>
            {connected.map((p) => (
              <SelectItem key={p} value={p}>
                {p === "custom-api"
                  ? t("settings.natCat.catalog.customName")
                  : sourceLabel(p)}
              </SelectItem>
            ))}
            {/* Keep a saved choice visible after its connector was removed. */}
            {value !== "screening" && !connected.includes(value) && (
              <SelectItem value={value} disabled>
                {value === "custom-api"
                  ? t("settings.natCat.catalog.customName")
                  : sourceLabel(value)}{" "}
                ({t("settings.natCat.notConnected")})
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("settings.natCat.routing.order")}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("settings.natCat.routing.applies")}
      </p>
    </section>
  );
}

function CatalogRow({
  entry,
  endpoint,
  hasApiKey,
  onSave,
  onDisconnect,
}: Readonly<{
  entry: NatCatCatalogEntry;
  endpoint: string | undefined;
  hasApiKey: boolean;
  onSave: (
    provider: NatCatApiProvider,
    endpoint: string,
    apiKey: string,
  ) => Promise<void>;
  onDisconnect: (provider: NatCatApiProvider) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draftEndpoint, setDraftEndpoint] = useState(endpoint ?? "");
  const [draftKey, setDraftKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<NatCatConnectorTest | null>(null);
  const [endpointError, setEndpointError] = useState<string | null>(null);
  const endpointId = useId();
  const keyId = useId();
  /** The field differs from the saved address: the test would check the saved one. */
  const endpointEdited = draftEndpoint.trim() !== (endpoint ?? "");
  const provider = isApiProvider(entry.id) ? entry.id : null;
  const isApi = provider !== null;
  const isConnected = Boolean(endpoint);

  const status =
    entry.kind === "builtin"
      ? { label: t("settings.natCat.catalog.status.builtin"), tone: "ok" }
      : isConnected
        ? { label: t("settings.natCat.catalog.status.connected"), tone: "ok" }
        : {
            label: t("settings.natCat.catalog.status.available"),
            tone: "muted",
          };

  async function submit(): Promise<void> {
    if (!provider) return;
    // Checked here, before the key is stored: the main process refused a
    // bad address only after the key was saved, with its schema text.
    const problem = endpointProblem(draftEndpoint.trim());
    setEndpointError(
      problem ? t(`settings.natCat.connector.${problem}`) : null,
    );
    if (problem) return;
    setSaving(true);
    setTest(null);
    try {
      await onSave(provider, draftEndpoint.trim(), draftKey.trim());
      setDraftKey("");
    } finally {
      setSaving(false);
    }
  }

  async function runTest(): Promise<void> {
    if (!provider) return;
    setTesting(true);
    try {
      setTest(await window.api.testNatCatConnector(provider));
    } catch (err) {
      setTest({
        ok: false,
        perils: [],
        message: errorReason(err),
        latencyMs: 0,
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <li className="space-y-2 px-3 py-2.5">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-medium">
              {entry.kind === "builtin"
                ? t("settings.natCat.catalog.screeningName")
                : entry.vendor === "—"
                  ? t("settings.natCat.catalog.customName")
                  : `${entry.vendor} ${entry.name}`}
            </span>
            {entry.website && (
              <a
                href={entry.website}
                target="_blank"
                rel="noreferrer"
                className="text-muted-foreground hover:text-foreground"
                aria-label={t("settings.natCat.catalog.website")}
              >
                <ExternalLink className="size-3.5" />
              </a>
            )}
          </div>
          {(!isApi || open) && (
            <>
              <p className="text-xs text-muted-foreground">
                {t(`settings.natCat.catalog.notes.${entry.noteKey}`)}
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                <Badge variant="secondary" className="text-[10px]">
                  {t(`settings.natCat.catalog.license.${entry.license}`)}
                </Badge>
              </div>
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              "text-xs",
              status.tone === "ok" && "text-success",
              status.tone === "muted" && "text-muted-foreground",
            )}
          >
            {status.label}
          </span>
          {isApi && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 gap-1 px-2 text-xs"
              onClick={() => setOpen((v) => !v)}
            >
              {open ? (
                <ChevronDown className="size-3.5" />
              ) : (
                <ChevronRight className="size-3.5" />
              )}
              {t(
                isConnected
                  ? "settings.natCat.connector.edit"
                  : "settings.natCat.connector.connect",
              )}
            </Button>
          )}
        </div>
      </div>

      {isApi && open && (
        <form
          className="space-y-2 rounded-md bg-muted/40 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p className="text-xs text-muted-foreground">
            {t("settings.natCat.connector.contract")}
          </p>
          <div className="space-y-1">
            <label htmlFor={endpointId} className="text-xs font-medium">
              {t("settings.natCat.connector.endpoint")}
            </label>
            <Input
              id={endpointId}
              value={draftEndpoint}
              placeholder="https://…"
              aria-invalid={endpointError ? true : undefined}
              onChange={(e) => {
                setDraftEndpoint(e.target.value);
                setEndpointError(null);
              }}
            />
            {endpointError && (
              <p role="alert" className="text-xs text-destructive">
                {endpointError}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <label htmlFor={keyId} className="text-xs font-medium">
              {t("settings.natCat.connector.key")}
            </label>
            <Input
              id={keyId}
              type="password"
              value={draftKey}
              placeholder={
                hasApiKey
                  ? t("settings.natCat.keySet")
                  : t("settings.natCat.keyUnset")
              }
              onChange={(e) => setDraftKey(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={
                saving ||
                !draftEndpoint.trim() ||
                (!hasApiKey && !draftKey.trim())
              }
            >
              {saving && <Loader2 className="animate-spin" />}
              {t("settings.natCat.connector.save")}
            </Button>
            {isConnected && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  // The test checks the saved address; save an edit first.
                  disabled={testing || endpointEdited}
                  title={
                    endpointEdited
                      ? t("settings.natCat.connector.saveBeforeTest")
                      : undefined
                  }
                  onClick={() => void runTest()}
                >
                  {testing ? <Loader2 className="animate-spin" /> : <PlugZap />}
                  {t("settings.natCat.connector.test")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  onClick={() => provider && onDisconnect(provider)}
                >
                  {t("settings.natCat.connector.disconnect")}
                </Button>
              </>
            )}
          </div>
          {test &&
            (test.ok ? (
              <p className="flex items-center gap-1.5 text-xs text-success">
                <CheckCircle2 className="size-3.5 shrink-0" />
                {t("settings.natCat.connector.testOk", {
                  perils: test.perils.join(", "),
                  ms: test.latencyMs,
                })}
              </p>
            ) : (
              <p className="flex items-start gap-1.5 text-xs text-destructive">
                <XCircle className="mt-0.5 size-3.5 shrink-0" />
                {t("settings.natCat.connector.testFailed", {
                  error: test.message ?? "",
                })}
              </p>
            ))}
        </form>
      )}
    </li>
  );
}

/** Why an endpoint cannot be used, as a text key; null when it can. */
function endpointProblem(
  value: string,
): "invalidUrl" | "httpsOnly" | "noCredentials" | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "invalidUrl";
  }
  if (url.protocol !== "https:") return "httpsOnly";
  if (url.username || url.password) return "noCredentials";
  return null;
}
