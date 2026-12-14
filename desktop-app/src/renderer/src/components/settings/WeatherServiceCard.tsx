import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { notify } from "@renderer/lib/notify";
import type { Settings } from "@shared/types";
import { FoldableCard } from "@renderer/components/common/FoldableCard";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { Switch } from "@renderer/components/ui/switch";
import { ManagedLock, useManagedPolicy } from "./ManagedPolicy";
import { SettingRow } from "./SettingRow";

/**
 * Open-Meteo, the weather service behind the hail proxy for sites without
 * a postcode hail zone: on/off and the key of the commercial customer API.
 * The machine-wide policy (`openMeteo`) can switch it off or require the
 * customer API; the switch then shows as locked.
 */
export function WeatherServiceCard({
  settings,
  onUpdate,
}: Readonly<{
  settings: Settings;
  onUpdate: (partial: Partial<Settings>) => Promise<void>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const policy = useManagedPolicy().openMeteo ?? "allowed";
  const [draftKey, setDraftKey] = useState("");
  const [saving, setSaving] = useState(false);

  const hasKey = settings.weather?.hasApiKey === true;
  const userOn = settings.weather?.openMeteo !== false;
  const active =
    policy === "off" ? false : policy === "commercial-only" ? hasKey : userOn;
  const badge = !active
    ? t("settings.weather.badgeOff")
    : hasKey
      ? t("settings.weather.badgeCommercial")
      : t("settings.weather.badgeFree");

  async function saveKey(value: string): Promise<void> {
    setSaving(true);
    try {
      await window.api.setWeatherApiKey(value);
      setDraftKey("");
      // Reload so the computed key flag is current.
      await onUpdate({});
      notify.success(
        value
          ? t("settings.weather.keySaved")
          : t("settings.weather.keyRemoved"),
      );
    } catch (error) {
      notify.failed(error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <FoldableCard
      title={t("settings.weather.title")}
      badge={<Badge variant="secondary">{badge}</Badge>}
      foldId="settings.weather"
      summary={t("settings.weather.summary")}
      description={t("settings.weather.description")}
      contentClassName="divide-y text-sm"
    >
      <SettingRow
        label={t("settings.weather.enabled")}
        hint={
          policy === "commercial-only"
            ? t("settings.weather.commercialOnly")
            : t("settings.weather.enabledHint")
        }
        labelId="open-meteo-label"
      >
        <ManagedLock locked={policy !== "allowed"}>
          <Switch
            aria-labelledby="open-meteo-label"
            checked={active}
            disabled={policy !== "allowed"}
            onCheckedChange={(checked) =>
              void onUpdate({
                weather: { ...settings.weather, openMeteo: checked },
              })
            }
          />
        </ManagedLock>
      </SettingRow>

      <form
        className="space-y-2 pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (draftKey.trim()) void saveKey(draftKey.trim());
        }}
      >
        <label htmlFor="open-meteo-key" className="text-sm font-medium">
          {t("settings.weather.apiKey")}
        </label>
        <Input
          id="open-meteo-key"
          type="password"
          autoComplete="off"
          value={draftKey}
          disabled={policy === "off"}
          placeholder={
            hasKey
              ? t("settings.weather.keySet")
              : t("settings.weather.keyUnset")
          }
          onChange={(event) => setDraftKey(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          {t("settings.weather.apiKeyHint")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            size="sm"
            disabled={saving || !draftKey.trim() || policy === "off"}
          >
            {saving && <Loader2 className="animate-spin" />}
            {t("settings.weather.saveKey")}
          </Button>
          {hasKey && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => void saveKey("")}
            >
              {t("settings.weather.removeKey")}
            </Button>
          )}
        </div>
      </form>
    </FoldableCard>
  );
}
