import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ArchiveRestore, DatabaseBackup, Eraser, Loader2 } from "lucide-react";
import { notify } from "@renderer/lib/notify";
import { FoldableCard } from "@renderer/components/common/FoldableCard";
import { Button } from "@renderer/components/ui/button";
import { useManagedPolicy } from "./ManagedPolicy";
import { SettingRow } from "./SettingRow";

/** Days geocoding answers stay cached without a policy (cache.service TTL). */
const DEFAULT_GEOCODING_CACHE_DAYS = 30;

/**
 * Backup and restore of the local database, and emptying the geocoding
 * cache (addresses and dealership names sent to the geocoders). The restore
 * asks once more in a native dialog of the main process, which the page
 * cannot click for the user, and restarts the app.
 */
export function BackupCard(): React.JSX.Element {
  const { t } = useTranslation();
  const cacheDays =
    useManagedPolicy().geocoding?.cacheDays ?? DEFAULT_GEOCODING_CACHE_DAYS;
  const [busy, setBusy] = useState<"backup" | "restore" | "cache" | null>(null);

  async function createBackup(): Promise<void> {
    setBusy("backup");
    try {
      const { path } = await window.api.createBackup();
      if (path) notify.exported("settings.backup.create.saved", path);
    } catch (error) {
      notify.failed(error, t("settings.backup.create.failed"));
    } finally {
      setBusy(null);
    }
  }

  async function restoreBackup(): Promise<void> {
    setBusy("restore");
    try {
      const result = await window.api.restoreBackup();
      // Confirmed: the app restarts; keep the button busy until it does.
      if (result.state === "restarting") return;
      if (result.state === "rejected") {
        notify.error(t("settings.backup.restore.rejected"), {
          description: t(`settings.backup.restore.problems.${result.problem}`),
        });
      }
    } catch (error) {
      notify.failed(error, t("settings.backup.restore.failed"));
    }
    setBusy(null);
  }

  async function clearGeocodingCache(): Promise<void> {
    setBusy("cache");
    try {
      const { removed } = await window.api.clearGeocodingCache();
      notify.success(
        t("settings.backup.geocodingCache.cleared", { count: removed }),
      );
    } catch (error) {
      notify.failed(error);
    } finally {
      setBusy(null);
    }
  }

  return (
    <FoldableCard
      title={t("settings.backup.title")}
      foldId="settings.backup"
      summary={t("settings.backup.summary")}
      description={t("settings.backup.description")}
      contentClassName="divide-y text-sm"
    >
      <SettingRow
        label={t("settings.backup.create.title")}
        hint={t("settings.backup.create.hint")}
      >
        <Button
          size="sm"
          variant="outline"
          disabled={busy !== null}
          onClick={() => void createBackup()}
        >
          {busy === "backup" ? (
            <Loader2 className="animate-spin" />
          ) : (
            <DatabaseBackup />
          )}
          {t("settings.backup.create.button")}
        </Button>
      </SettingRow>

      <SettingRow
        label={t("settings.backup.restore.title")}
        hint={t("settings.backup.restore.hint")}
      >
        <Button
          size="sm"
          variant="destructive"
          disabled={busy !== null}
          onClick={() => void restoreBackup()}
        >
          {busy === "restore" ? (
            <Loader2 className="animate-spin" />
          ) : (
            <ArchiveRestore />
          )}
          {t("settings.backup.restore.button")}
        </Button>
      </SettingRow>

      <SettingRow
        label={t("settings.backup.geocodingCache.title")}
        hint={t("settings.backup.geocodingCache.hint", { days: cacheDays })}
      >
        <Button
          size="sm"
          variant="outline"
          disabled={busy !== null}
          onClick={() => void clearGeocodingCache()}
        >
          {busy === "cache" ? <Loader2 className="animate-spin" /> : <Eraser />}
          {t("settings.backup.geocodingCache.button")}
        </Button>
      </SettingRow>
    </FoldableCard>
  );
}
