import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { validateOverpassUrl } from "@shared/overpass-url";
import { useSearchParams } from "react-router-dom";
import {
  Database,
  Loader2,
  Monitor,
  Moon,
  Settings2,
  Sparkles,
  Sun,
} from "lucide-react";
import { errorReason, notify } from "@renderer/lib/notify";
import { markAutosaved } from "@renderer/lib/autosave";
import type { Settings } from "@shared/types";
import i18n from "@renderer/i18n";
import { useTheme, type Theme } from "@renderer/components/theme/ThemeProvider";
import { FoldableCard } from "@renderer/components/common/FoldableCard";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@renderer/components/ui/tabs";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import {
  AgentGatewayCard,
  AiLogCard,
  McpServersCard,
} from "./AiIntegrationsCards";
import { AppSupportCard } from "./AppSupportCard";
import { DealerDirectoryCard } from "./DealerDirectoryCard";
import { DetectionDisplayCard } from "./DetectionDisplayCard";
import { EditorShortNameRow } from "./EditorShortNameRow";
import { DetectionModelCard } from "./DetectionModelCard";
import { ImagerySourceCard } from "./ImagerySourceCard";
import { LlmSettingsCard } from "./LlmSettingsCard";
import { NatCatSettingsCard } from "./NatCatSettingsCard";
import { SiteQuestionsSettingsCard } from "./SiteQuestionsSettingsCard";
import { SettingInfo } from "./SettingInfo";
import { SettingRow } from "./SettingRow";
import { AiPolicyNotice, PolicyInvalidNotice } from "./ManagedPolicy";
import { BackupCard } from "./BackupCard";
import { WeatherServiceCard } from "./WeatherServiceCard";

/**
 * The settings are split into three tabs instead of one long page. Each tab
 * opens on its lead card (General, AI assistant, Hail data source); the rest
 * is folded to a title, a status badge and the current value. A card whose
 * state needs the user (no detection model, a waiting update) opens too.
 */
const SECTIONS = ["general", "ai", "data"] as const;
type Section = (typeof SECTIONS)[number];

function isSection(value: string | null): value is Section {
  return (SECTIONS as readonly string[]).includes(value ?? "");
}

const LANGUAGE_NAMES: Record<Settings["language"], string> = {
  de: "Deutsch",
  en: "English",
  fr: "Français",
};

export function SettingsPage(): React.JSX.Element {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();
  const [settings, setSettings] = useState<Settings | null>(null);
  // The AI assistant card's verdict (a rejected key counts as not set up).
  const [llmReady, setLlmReady] = useState<boolean | undefined>(undefined);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  // Local draft for text fields — persist only onBlur (no toast per keystroke).
  const [overpassUrl, setOverpassUrl] = useState("");
  // `?section=…` picks the tab. A link to `?section=ai` (the AI setup
  // prompt) also highlights the AI card; picking the tab here doesn't, so
  // tab clicks add `via=tab`.
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionParam = searchParams.get("section");
  const section: Section = isSection(sectionParam) ? sectionParam : "general";
  const focusAi = sectionParam === "ai" && searchParams.get("via") !== "tab";
  const aiCardRef = useRef<HTMLDivElement>(null);
  function selectSection(next: string): void {
    if (!isSection(next)) return;
    setSearchParams({ section: next, via: "tab" }, { replace: true });
  }

  useEffect(() => {
    let cancelled = false;
    window.api
      .getSettings()
      .then((next) => {
        if (!cancelled) {
          setSettings(next);
          setSettingsError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled)
          setSettingsError(
            errorReason(err) || i18n.t("common.operationFailed"),
          );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync the draft with the persisted value (only when it changes externally).
  useEffect(() => {
    setOverpassUrl(settings?.overpassUrl ?? "");
  }, [settings?.overpassUrl]);
  // Checked as the user types; only a valid address (or none) is saved.
  const overpassCheck =
    overpassUrl.trim() === "" ? null : validateOverpassUrl(overpassUrl);

  const settingsLoaded = settings !== null;
  useEffect(() => {
    if (focusAi && settingsLoaded)
      aiCardRef.current?.scrollIntoView({ block: "start" });
  }, [focusAi, settingsLoaded]);

  if (!settings) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        {settingsError ? (
          <>
            <p className="text-destructive text-sm">{settingsError}</p>
            <Button onClick={() => window.location.reload()} size="sm">
              {t("common.retry")}
            </Button>
          </>
        ) : (
          <Loader2 className="animate-spin" />
        )}
      </div>
    );
  }

  async function update(partial: Partial<Settings>): Promise<void> {
    try {
      const next = await window.api.setSettings(partial);
      setSettings(next);
      if (partial.language) await i18n.changeLanguage(partial.language);
      markAutosaved();
    } catch (err) {
      console.error("Saving settings failed:", err);
      notify.failed(err, i18n.t("common.saveFailed"));
    }
  }

  const themeOptions: Array<{ value: Theme; label: string; icon: typeof Sun }> =
    [
      { value: "light", label: t("settings.appearance.light"), icon: Sun },
      { value: "dark", label: t("settings.appearance.dark"), icon: Moon },
      {
        value: "system",
        label: t("settings.appearance.system"),
        icon: Monitor,
      },
    ];

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-8">
      {/* Same page header as Parameters: title and one intro line. */}
      <header className="space-y-1">
        <h2 className="text-lg font-semibold">{t("settings.title")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("settings.subtitle")}
        </p>
      </header>

      {/* Above the tabs: an ignored policy file affects every tab. */}
      <PolicyInvalidNotice />

      <Tabs value={section} onValueChange={selectSection}>
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="general" className="gap-2">
            <Settings2 className="size-4" />
            {t("settings.tabs.general")}
          </TabsTrigger>
          <TabsTrigger value="ai" className="gap-2">
            <Sparkles className="size-4" />
            {t("settings.tabs.ai")}
          </TabsTrigger>
          <TabsTrigger value="data" className="gap-2">
            <Database className="size-4" />
            {t("settings.tabs.data")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="general" className="mt-6 space-y-6">
          {/* The essentials: the one card that starts open. */}
          <FoldableCard
            title={t("settings.tabs.general")}
            summary={t("settings.general.summary", {
              language: LANGUAGE_NAMES[settings.language],
              theme: themeOptions.find((o) => o.value === theme)?.label ?? "",
            })}
            description={t("settings.general.description")}
            defaultOpen
            foldId="settings.general"
            contentClassName="divide-y"
          >
            <SettingRow
              label={t("settings.appearance.title")}
              hint={t("settings.appearance.description")}
            >
              <ToggleGroup
                type="single"
                variant="outline"
                value={theme}
                onValueChange={(v) => v && setTheme(v as Theme)}
              >
                {themeOptions.map(({ value, label, icon: Icon }) => (
                  <ToggleGroupItem
                    key={value}
                    value={value}
                    className="gap-2 px-3"
                  >
                    <Icon className="size-4" />
                    {label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </SettingRow>
            <SettingRow
              label={t("settings.language")}
              hint={t("settings.general.languageHint")}
            >
              <ToggleGroup
                type="single"
                variant="outline"
                value={settings.language}
                onValueChange={(v) =>
                  v && update({ language: v as Settings["language"] })
                }
              >
                {(["de", "en", "fr"] as const).map((lng) => (
                  <ToggleGroupItem key={lng} value={lng} className="px-3">
                    {LANGUAGE_NAMES[lng]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </SettingRow>
            <EditorShortNameRow />
          </FoldableCard>
          <DetectionDisplayCard />
          <AppSupportCard settings={settings} onUpdateSettings={update} />
        </TabsContent>

        <TabsContent value="ai" className="mt-6 space-y-6">
          <AiPolicyNotice />
          <LlmSettingsCard
            ref={aiCardRef}
            settings={settings}
            onSettingsChange={setSettings}
            highlight={focusAi}
            onReadyChange={setLlmReady}
          />
          <SiteQuestionsSettingsCard
            settings={settings}
            onUpdate={update}
            llmReady={llmReady}
          />
          <AiLogCard settings={settings} onUpdate={update} />
          <McpServersCard settings={settings} onUpdate={update} />
          <AgentGatewayCard settings={settings} onUpdate={update} />
        </TabsContent>

        <TabsContent value="data" className="mt-6 space-y-6">
          <p className="text-sm text-muted-foreground">
            {t("settings.data.description")}
          </p>

          <NatCatSettingsCard
            settings={settings}
            onSettingsChange={setSettings}
          />

          <ImagerySourceCard settings={settings} onUpdate={update} />

          <DetectionModelCard />

          <DealerDirectoryCard />

          <WeatherServiceCard settings={settings} onUpdate={update} />

          <BackupCard />

          <FoldableCard
            title={t("settings.osmSource.title")}
            titleExtra={
              <SettingInfo
                topic="osm"
                label={t("settings.osmSource.title")}
                doc="settings#openstreetmap"
              />
            }
            badge={
              <Badge variant="secondary">
                {settings.overpassUrl
                  ? t("settings.osmSource.badgeOwn")
                  : t("settings.osmSource.badgePublic")}
              </Badge>
            }
            foldId="settings.osm"
            summary={t("settings.osmSource.summary")}
            description={t("settings.osmSource.description")}
            contentClassName="space-y-1"
          >
            <label htmlFor="overpass-url" className="text-sm font-medium">
              {t("settings.osmSource.urlLabel")}
            </label>
            <Input
              id="overpass-url"
              value={overpassUrl}
              placeholder="http://localhost:12345/api/interpreter"
              aria-invalid={overpassCheck?.ok === false}
              onChange={(e) => setOverpassUrl(e.target.value)}
              onBlur={() => {
                if (overpassCheck?.ok === false) return;
                const next = overpassCheck?.ok ? overpassCheck.url : "";
                if (next !== (settings.overpassUrl ?? ""))
                  void update({ overpassUrl: next });
              }}
            />
            {overpassCheck?.ok === false && (
              <p className="text-sm text-destructive">
                {t(`settings.osmSource.errors.${overpassCheck.problem}`)}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {settings.overpassUrl
                ? t("settings.osmSource.statusOwn")
                : t("settings.osmSource.statusPublic")}
            </p>
          </FoldableCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
