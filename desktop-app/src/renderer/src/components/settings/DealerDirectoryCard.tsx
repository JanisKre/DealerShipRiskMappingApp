import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Download, Loader2, RefreshCw, X } from "lucide-react";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { FoldableCard } from "@renderer/components/common/FoldableCard";
import { Progress } from "@renderer/components/ui/progress";
import { isoDate, num } from "@renderer/lib/format";
import { useDealerDirectoryStore } from "@renderer/store/dealerDirectoryStore";
import { SettingInfo } from "./SettingInfo";

/**
 * Downloads and refreshes the local Overture Maps car-dealer directory that
 * backs the location search next to OSM.
 */
export function DealerDirectoryCard(): React.JSX.Element {
  const { t } = useTranslation();
  const {
    status,
    update,
    running,
    progress,
    error,
    loadStatus,
    startRefresh,
    cancelRefresh,
  } = useDealerDirectoryStore();

  useEffect(() => {
    if (status === undefined) void loadStatus();
  }, [status, loadStatus]);

  const pct =
    progress && progress.totalRowGroups > 0
      ? Math.round((progress.doneRowGroups / progress.totalRowGroups) * 100)
      : 0;

  return (
    <FoldableCard
      title={t("settings.dealerDirectory.title")}
      titleExtra={
        <SettingInfo
          topic="dealerDirectory"
          label={t("settings.dealerDirectory.title")}
          doc="settings#dealer-directory"
        />
      }
      badge={
        <Badge variant="secondary">
          {!status
            ? t("settings.dealerDirectory.badgeNotLoaded")
            : update?.updateAvailable
              ? t("settings.dealerDirectory.badgeUpdate")
              : t("settings.dealerDirectory.badgeLoaded", {
                  total: num(status.count),
                })}
        </Badge>
      }
      foldId="settings.dealerDirectory"
      summary={t("settings.dealerDirectory.summary")}
      description={t("settings.dealerDirectory.description")}
      contentClassName="space-y-3 text-sm"
    >
      <p className={status ? "" : "text-muted-foreground"}>
        {status
          ? t("settings.dealerDirectory.loaded", {
              total: num(status.count),
              release: status.release,
              date: isoDate(status.retrievedAt),
            })
          : t("settings.dealerDirectory.notLoaded")}
      </p>
      {status && update && (
        <p
          className={
            update.updateAvailable
              ? "text-xs font-medium text-foreground"
              : "text-xs text-muted-foreground"
          }
        >
          {update.updateAvailable
            ? t("settings.dealerDirectory.updateAvailable", {
                release: update.latestRelease,
              })
            : t("settings.dealerDirectory.upToDate", {
                date: isoDate(update.checkedAt),
              })}
        </p>
      )}

      {running ? (
        <div className="space-y-2">
          <Progress value={pct} />
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {!progress || progress.phase === "discover"
                ? t("settings.dealerDirectory.discovering")
                : t("settings.dealerDirectory.reading", {
                    pct,
                    found: num(progress.found),
                  })}
            </span>
            <Button size="sm" variant="ghost" onClick={cancelRefresh}>
              <X />
              {t("settings.dealerDirectory.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant={update?.updateAvailable ? "default" : "outline"}
          size="sm"
          onClick={startRefresh}
        >
          {status ? <RefreshCw /> : <Download />}
          {status
            ? t("settings.dealerDirectory.refresh")
            : t("settings.dealerDirectory.download")}
        </Button>
      )}
      {running && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          {t("settings.dealerDirectory.backgroundHint")}
        </p>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}

      <p className="text-xs text-muted-foreground">
        {t("settings.dealerDirectory.attribution")}
      </p>
    </FoldableCard>
  );
}
