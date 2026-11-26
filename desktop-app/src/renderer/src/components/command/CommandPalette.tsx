import {
  Check,
  FilePlus2,
  FileUp,
  Languages,
  Layers,
  List,
  MapPin,
  MessageSquare,
  Monitor,
  Moon,
  Sun,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AnalyzedDealership, Settings } from "@shared/types";
import {
  matchLocation,
  type SearchableLocation,
} from "@renderer/lib/locationSearch";
import { notify } from "@renderer/lib/notify";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@renderer/components/ui/command";
import { Badge } from "@renderer/components/ui/badge";
import { ALL_NAV_ITEMS } from "@renderer/components/layout/navigation";
import { useTheme, type Theme } from "@renderer/components/theme/ThemeProvider";
import { usePortfolioImport } from "@renderer/components/upload/PortfolioImportDialog";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore, type MapLayers } from "@renderer/store/mapStore";

type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** Map layers the palette switches, with their Layers-panel label. */
const PALETTE_LAYERS: ReadonlyArray<{ key: keyof MapLayers; label: string }> = [
  { key: "hailZones", label: "map.layerPanel.hailZonesLayerLabel" },
  {
    key: "accumulationClusters",
    label: "map.layerPanel.accumulationClustersLayerLabel",
  },
  { key: "nearbyInsured", label: "map.layerPanel.nearbyInsuredLayerLabel" },
  { key: "boundaries", label: "map.layerPanel.boundariesLayerLabel" },
  { key: "buildings", label: "map.layerPanel.buildingsLayerLabel" },
  { key: "parcels", label: "map.layerPanel.parcelsLayerLabel" },
];

const LANGUAGES: ReadonlyArray<{ value: Settings["language"]; name: string }> =
  [
    { value: "de", name: "Deutsch" },
    { value: "en", name: "English" },
    { value: "fr", name: "Français" },
  ];

/** Words a page is also found by (e.g. "hail" finds the parameters). */
const NAV_KEYWORDS: Record<string, string> = {
  "/": "command.keywords.map",
  "/dashboard": "command.keywords.dashboard",
  "/parameters": "command.keywords.parameters",
  "/settings": "command.keywords.settings",
};

/**
 * Global Cmd/Ctrl+K palette: actions (new portfolio, import, panels, map
 * layers), navigation, appearance, language and the portfolio's locations
 * (opened on the map; listed first when they match the query best).
 */
export function CommandPalette({
  open,
  onOpenChange,
}: CommandPaletteProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { setTheme } = useTheme();
  const dealerships = useAppStore((s) => s.dealerships);
  const select = useAppStore((s) => s.select);
  const newPortfolio = useAppStore((s) => s.newPortfolio);
  const layers = useMapStore((s) => s.layers);
  const toggleLayer = useMapStore((s) => s.toggleLayer);
  const locationsPanelOpen = useMapStore((s) => s.locationsPanelOpen);
  const chatPanelOpen = useMapStore((s) => s.chatPanelOpen);
  const toggleLocationsPanel = useMapStore((s) => s.toggleLocationsPanel);
  const toggleChatPanel = useMapStore((s) => s.toggleChatPanel);
  const fileRef = useRef<HTMLInputElement>(null);
  const { startImport, dialog: importDialog } = usePortfolioImport(
    () => void navigate("/"),
  );
  const byValue = useMemo(
    () => new Map(dealerships.map((d) => [locationValue(d), d])),
    [dealerships],
  );
  // The locations follow the same search rule as the map list and the
  // table; every other entry is matched by its label and keywords.
  const filter = (
    value: string,
    search: string,
    keywords?: string[],
  ): number => {
    const location = byValue.get(value);
    const match = location
      ? matchLocation(location, search)
      : matchLocation({ name: value, address: keywords?.join(" ") }, search);
    // cmdk hides 0; every match counts, the better one ranks higher.
    return match ? 0.01 + match.score : 0;
  };

  // cmdk ranks the items inside a group but does not move whole groups:
  // the first group with a match takes the selection. So the locations come
  // first only when one matches better than any command, page, layer,
  // theme or language by its label; "Deutsch" selects the language, not a
  // location found by its address "…, Deutschland" (R-SHELL-03).
  const [search, setSearch] = useState("");
  // The input starts empty on every opening; so does the order.
  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);
  const commandLabels = [
    t("shell.portfolioSwitcher.newPortfolio"),
    t("command.importPortfolio"),
    t("shell.toggleLocationsDock"),
    t("shell.toggleChatDock"),
    ...ALL_NAV_ITEMS.map(({ labelKey }) => t(labelKey)),
    ...PALETTE_LAYERS.map(({ label }) => t(label)),
    t("settings.appearance.light"),
    t("settings.appearance.dark"),
    t("settings.appearance.system"),
    ...LANGUAGES.map(({ name }) => name),
  ];
  const locationsFirst =
    search.trim() !== "" &&
    bestScore(dealerships, search) >
      bestScore(
        commandLabels.map((name) => ({ name })),
        search,
      );

  const locationsGroup = dealerships.length > 0 && (
    <>
      {!locationsFirst && <CommandSeparator />}
      <CommandGroup heading={t("dashboard.locations")}>
        {dealerships.map((d) => (
          <CommandItem
            key={d.id}
            // Unique per site; the filter looks the site up by it.
            value={locationValue(d)}
            onSelect={() =>
              run(() => {
                select(d.id);
                navigate("/");
              })
            }
          >
            <MapPin />
            <span className="min-w-0 truncate">{d.name}</span>
            {d.address && (
              <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">
                {d.address}
              </span>
            )}
          </CommandItem>
        ))}
      </CommandGroup>
      {locationsFirst && <CommandSeparator />}
    </>
  );

  const run = (fn: () => void): void => {
    onOpenChange(false);
    fn();
  };

  async function changeLanguage(language: Settings["language"]): Promise<void> {
    try {
      await window.api.setSettings({ language });
      await i18n.changeLanguage(language);
    } catch (error) {
      notify.error(i18n.t("command.languageFailed"), { cause: error });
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
    <>
      <CommandDialog
        open={open}
        onOpenChange={onOpenChange}
        title={t("command.title")}
        description={t("command.placeholder")}
        filter={filter}
      >
        <CommandInput
          placeholder={t("command.placeholder")}
          onValueChange={setSearch}
        />
        <CommandList>
          <CommandEmpty>{t("command.empty")}</CommandEmpty>
          {locationsFirst && locationsGroup}
          <CommandGroup heading={t("command.actions")}>
            <CommandItem
              value={t("shell.portfolioSwitcher.newPortfolio")}
              onSelect={() =>
                run(() => {
                  void newPortfolio().then(() => navigate("/"));
                })
              }
            >
              <FilePlus2 />
              <span>{t("shell.portfolioSwitcher.newPortfolio")}</span>
            </CommandItem>
            <CommandItem
              value={t("command.importPortfolio")}
              keywords={["csv", "xlsx", "excel"]}
              onSelect={() => run(() => fileRef.current?.click())}
            >
              <FileUp />
              <span>{t("command.importPortfolio")}</span>
            </CommandItem>
            <CommandItem
              value={t("shell.toggleLocationsDock")}
              onSelect={() =>
                run(() => {
                  navigate("/");
                  toggleLocationsPanel();
                })
              }
            >
              <List />
              <span>{t("shell.toggleLocationsDock")}</span>
              <OnBadge on={locationsPanelOpen} />
            </CommandItem>
            <CommandItem
              value={t("shell.toggleChatDock")}
              onSelect={() =>
                run(() => {
                  navigate("/");
                  toggleChatPanel();
                })
              }
            >
              <MessageSquare />
              <span>{t("shell.toggleChatDock")}</span>
              <OnBadge on={chatPanelOpen} />
            </CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading={t("command.navigation")}>
            {ALL_NAV_ITEMS.map(({ to, labelKey, icon: Icon }) => (
              <CommandItem
                key={to}
                value={`${t(labelKey)} ${to}`}
                keywords={NAV_KEYWORDS[to] ? [t(NAV_KEYWORDS[to])] : undefined}
                onSelect={() => run(() => navigate(to))}
              >
                <Icon />
                <span>{t(labelKey)}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading={t("command.layers")}>
            {PALETTE_LAYERS.map(({ key, label }) => (
              <CommandItem
                key={key}
                value={`${t(label)} layer:${key}`}
                keywords={[t("command.layers")]}
                onSelect={() =>
                  run(() => {
                    navigate("/");
                    toggleLayer(key);
                  })
                }
              >
                <Layers />
                <span>{t(label)}</span>
                <OnBadge on={layers[key]} />
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading={t("command.theme")}>
            {themeOptions.map(({ value, label, icon: Icon }) => (
              <CommandItem
                key={value}
                value={`${t("command.toggleTheme")} ${label}`}
                onSelect={() => run(() => setTheme(value))}
              >
                <Icon />
                <span>{label}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading={t("settings.language")}>
            {LANGUAGES.map(({ value, name }) => (
              <CommandItem
                key={value}
                value={`${t("settings.language")} ${name}`}
                onSelect={() => run(() => void changeLanguage(value))}
              >
                <Languages />
                <span>{name}</span>
                {i18n.language === value && <Check className="ml-auto" />}
              </CommandItem>
            ))}
          </CommandGroup>
          {!locationsFirst && locationsGroup}
        </CommandList>
      </CommandDialog>
      {/* The palette's own file picker for "Import portfolio". */}
      <input
        ref={fileRef}
        type="file"
        accept=".csv,.tsv,.txt,.xlsx"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void startImport(file);
        }}
      />
      {importDialog}
    </>
  );
}

/** "On" next to a panel or layer that is shown now. */
function OnBadge({ on }: Readonly<{ on: boolean }>): React.JSX.Element | null {
  const { t } = useTranslation();
  if (!on) return null;
  return (
    <Badge variant="secondary" className="ml-auto">
      {t("command.on")}
    </Badge>
  );
}

/** The best search score among `items` (0 when none matches). */
function bestScore(
  items: ReadonlyArray<SearchableLocation>,
  search: string,
): number {
  let best = 0;
  for (const item of items) {
    const match = matchLocation(item, search);
    if (match && match.score > best) best = match.score;
  }
  return best;
}

/** The palette value of a location: unique, and the key the filter reads. */
function locationValue(d: AnalyzedDealership): string {
  return `location:${d.id}`;
}
