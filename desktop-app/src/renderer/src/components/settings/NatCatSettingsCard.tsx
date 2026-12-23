import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  PlugZap,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { errorReason, notify } from "@renderer/lib/notify";
import { markAutosaved } from "@renderer/lib/autosave";
import type { NatCatConnectorTest } from "@shared/ipc-schema";
import {
  NAT_CAT_CATALOG,
  sourceLabel,
  type NatCatCatalogEntry,
} from "@shared/natcat-catalog";
import { urlOrigin } from "@shared/llm-config";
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
import { Disclosure } from "@renderer/components/common/Disclosure";
import { FoldableCard } from "@renderer/components/common/FoldableCard";
import { TileInfo } from "@renderer/components/dashboard/TileInfo";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import { SettingInfo } from "./SettingInfo";
import { SettingRow } from "./SettingRow";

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

  /** False when the settings could not be saved (the user was told). */
  async function save(partial: Partial<NatCatSettings>): Promise<boolean> {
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
      markAutosaved();
      return true;
    } catch (err) {
      console.error("Saving NatCat settings failed:", err);
      notify.failed(err, t("common.saveFailed"));
      return false;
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
    <FoldableCard
      title={t("settings.natCat.title")}
      titleExtra={
        <SettingInfo
          topic="hailSource"
          label={t("settings.natCat.title")}
          doc="settings#hail-source"
        />
      }
      badge={
        <Badge variant="secondary">
          {t(
            isDefault
              ? "settings.natCat.statusDefault"
              : "settings.natCat.statusLicensed",
          )}
        </Badge>
      }
      // The Data tab's lead card: where the hail score comes from.
      defaultOpen
      foldId="settings.natCat"
      summary={t("settings.natCat.summary")}
      description={t("settings.natCat.intro")}
      contentClassName="space-y-6"
    >
      <HailSourceSelect
        routing={routing}
        connected={connected}
        onChange={(primary) => void save({ primary })}
      />
      {!isDefault && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {t("settings.natCat.resetHint")}
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void save({ ...DEFAULT_NAT_CAT_ROUTING })}
          >
            <RotateCcw />
            {t("settings.natCat.reset")}
          </Button>
        </div>
      )}

      {/* The provider list is detail: one row says how many are connected. */}
      <Disclosure
        title={t("settings.natCat.catalog.title")}
        titleExtra={
          <TileInfo
            text={t("settings.natCat.catalog.description")}
            label={t("settings.natCat.catalog.title")}
          />
        }
        summary={
          connected.length > 0
            ? t("settings.natCat.catalog.connected", {
                count: connected.length,
              })
            : t("settings.natCat.catalog.connectedNone")
        }
        contentClassName="p-0"
      >
        <ul className="divide-y">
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
                // The address first: the key is stored for it and is
                // sent nowhere else.
                const saved = await save({
                  connectors: {
                    ...routing.connectors,
                    [provider]: { endpoint },
                  },
                });
                if (!saved || !apiKey) return;
                try {
                  await window.api.setNatCatApiKey(provider, apiKey);
                  // The settings say which providers have a key.
                  onSettingsChange(await window.api.getSettings());
                } catch (err) {
                  notify.failed(err, t("common.saveFailed"));
                }
              }}
              onDisconnect={(provider) => void disconnect(provider)}
            />
          ))}
        </ul>
      </Disclosure>
    </FoldableCard>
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
  // Only the screening to choose from: say how to get a second option.
  const nothingToChoose = connected.length === 0 && value === "screening";
  return (
    <SettingRow
      label={t("settings.natCat.routing.primary")}
      htmlFor={selectId}
      info={
        <TileInfo
          text={`${t("settings.natCat.routing.order")} ${t("settings.natCat.routing.applies")}`}
          label={t("settings.natCat.routing.primary")}
        />
      }
      hint={
        nothingToChoose
          ? t("settings.natCat.routing.connectFirst")
          : t("settings.natCat.routing.hint")
      }
    >
      <Select
        value={value}
        disabled={nothingToChoose}
        onValueChange={(v) => onChange(v as NatCatRouting["primary"])}
      >
        <SelectTrigger id={selectId} className="w-full sm:w-72">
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
    </SettingRow>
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
      ? { label: t("settings.natCat.catalog.status.builtin"), on: true }
      : isConnected
        ? { label: t("settings.natCat.catalog.status.connected"), on: true }
        : { label: t("settings.natCat.catalog.status.available"), on: false };
  // Why "Save" is not available yet, said next to the button.
  const typedEndpoint = draftEndpoint.trim();
  const liveProblem = typedEndpoint ? endpointProblem(typedEndpoint) : null;
  const saveBlocked = !typedEndpoint
    ? t("settings.natCat.connector.needEndpoint")
    : liveProblem
      ? t("settings.natCat.connector.fixEndpoint")
      : !hasApiKey && !draftKey.trim()
        ? t("settings.natCat.connector.needKey")
        : null;
  // A stored key stays with the address it was saved for.
  const keyHost =
    hasApiKey && endpoint && typedEndpoint && !liveProblem && !draftKey.trim()
      ? hostOfOtherOrigin(endpoint, typedEndpoint)
      : null;
  const shownEndpointError =
    endpointError ??
    (liveProblem ? t(`settings.natCat.connector.${liveProblem}`) : null);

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
          </div>
          <p className="text-xs text-muted-foreground">
            {t(`settings.natCat.catalog.notes.${entry.noteKey}`)}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Badge variant="secondary">
              {t(`settings.natCat.catalog.license.${entry.license}`)}
            </Badge>
            {/* Where the vendor publishes one; a text link, not an icon. */}
            {entry.website && (
              <Button variant="link" size="xs" className="px-0" asChild>
                <a href={entry.website} target="_blank" rel="noreferrer">
                  {t("settings.natCat.catalog.website")}
                  <ExternalLink className="size-3" />
                </a>
              </Button>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* Status, not a control: a filled badge, unlike the outline
              "Connect" button next to it (R-SET-04). */}
          <Badge
            variant="secondary"
            className={status.on ? undefined : "text-muted-foreground"}
          >
            {status.label}
          </Badge>
          {isApi && (
            <Button
              size="xs"
              variant="outline"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
            >
              {t(
                open
                  ? "common.close"
                  : isConnected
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
          <div className="space-y-1">
            <div className="flex items-center gap-1">
              <label htmlFor={endpointId} className="text-xs font-medium">
                {t("settings.natCat.connector.endpoint")}
              </label>
              {/* The interface format is for IT: behind the ⓘ. */}
              <TileInfo
                text={t("settings.natCat.connector.contract")}
                label={t("settings.natCat.connector.endpoint")}
              />
            </div>
            <Input
              id={endpointId}
              value={draftEndpoint}
              placeholder="https://…"
              aria-invalid={shownEndpointError ? true : undefined}
              onChange={(e) => {
                setDraftEndpoint(e.target.value);
                setEndpointError(null);
              }}
            />
            {shownEndpointError && (
              <p role="alert" className="text-sm text-destructive">
                {shownEndpointError}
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
                hasApiKey && !keyHost
                  ? t("settings.natCat.keySet")
                  : t("settings.natCat.keyUnset")
              }
              onChange={(e) => setDraftKey(e.target.value)}
            />
            {keyHost && (
              <p className="text-xs text-muted-foreground">
                {t("settings.natCat.connector.keyOtherAddress", {
                  host: keyHost,
                })}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={saving || saveBlocked != null}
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
                  onClick={() => void runTest()}
                >
                  {testing ? <Loader2 className="animate-spin" /> : <PlugZap />}
                  {t("settings.natCat.connector.test")}
                </Button>
                {endpointEdited && (
                  <span className="text-xs text-muted-foreground">
                    {t("settings.natCat.connector.saveBeforeTest")}
                  </span>
                )}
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
            {saveBlocked && (
              <span className="text-xs text-muted-foreground">
                {saveBlocked}
              </span>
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
              <p className="flex items-start gap-1.5 text-sm text-destructive">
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

/** The host of `saved` when `typed` is on another origin, else null. */
function hostOfOtherOrigin(saved: string, typed: string): string | null {
  const from = urlOrigin(saved);
  return from && from !== urlOrigin(typed) ? new URL(saved).host : null;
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
