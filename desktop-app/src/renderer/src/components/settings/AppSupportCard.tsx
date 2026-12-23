import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Download,
  ExternalLink,
  FileDown,
  FolderOpen,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { notify } from "@renderer/lib/notify";
import { formatDateTime } from "@renderer/lib/format";
import { FoldableCard } from "@renderer/components/common/FoldableCard";
import type { UpdateStatus } from "@shared/ipc-schema";
import type { Settings } from "@shared/types";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Progress } from "@renderer/components/ui/progress";
import { Switch } from "@renderer/components/ui/switch";
import { SettingRow } from "./SettingRow";
import { ManagedLock, useManagedPolicy } from "./ManagedPolicy";

/** An update the user can act on: offered, or downloaded and waiting. */
export function isUpdateWaiting(status: UpdateStatus | null): boolean {
  return status?.state === "available" || status?.state === "ready";
}

/** Live update status: initial value from main, then pushed changes. */
export function useUpdateStatus(): UpdateStatus | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    let cancelled = false;
    void window.api
      .updateStatus()
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch(() => {});
    const unsubscribe = window.api.onUpdateStatus(setStatus);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);
  return status;
}

/**
 * App version and updates, the support diagnostics export and "delete all
 * data" — the maintenance actions an administrator or support desk needs.
 */
export function AppSupportCard({
  settings,
  onUpdateSettings,
}: Readonly<{
  settings: Settings;
  onUpdateSettings: (partial: Partial<Settings>) => Promise<void>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const status = useUpdateStatus();
  // IT may fix the update check machine-wide (policy `updateChecks`).
  const managedUpdates = useManagedPolicy().updateChecks;
  const [exporting, setExporting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  const supported = status !== null && status.state !== "unsupported";
  const busy = status?.state === "checking" || status?.state === "downloading";
  const updateWaiting = isUpdateWaiting(status);
  // Windows installs by itself, macOS downloads a disk image to install.
  const canDownload = Boolean(status?.canAutoInstall || status?.canDownload);

  async function run(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (error) {
      notify.failed(error);
    }
  }

  async function exportDiagnostics(): Promise<void> {
    setExporting(true);
    try {
      const { path } = await window.api.exportDiagnostics();
      if (path) notify.exported("settings.support.diagnosticsSaved", path);
    } catch (error) {
      notify.failed(error, t("ui.exportFailed"));
    } finally {
      setExporting(false);
    }
  }

  async function resetAllData(): Promise<void> {
    setResetting(true);
    try {
      const { ok } = await window.api.resetAllData();
      // Confirmed: the app restarts. Cancelled in the native dialog: stay.
      if (!ok) setResetting(false);
    } catch (error) {
      setResetting(false);
      notify.failed(error);
    }
  }

  function statusText(): string {
    if (!status) return "";
    switch (status.state) {
      case "unsupported":
        return t("settings.support.update.unsupported");
      case "checking":
        return t("settings.support.update.checking");
      case "up-to-date":
        return t("settings.support.update.upToDate", {
          date: status.checkedAt ? formatDateTime(status.checkedAt) : "",
        });
      case "available":
        if (status.canAutoInstall)
          return t("settings.support.update.availableInstall", {
            version: status.latestVersion,
          });
        return status.canDownload
          ? t("settings.support.update.availableDownload", {
              version: status.latestVersion,
            })
          : t("settings.support.update.availableManual", {
              version: status.latestVersion,
            });
      case "downloading":
        return t("settings.support.update.downloading", {
          pct: Math.round((status.progress ?? 0) * 100),
        });
      case "ready":
        return status.canAutoInstall
          ? t("settings.support.update.ready", {
              version: status.latestVersion,
            })
          : t("settings.support.update.readyManual", {
              version: status.latestVersion,
            });
      case "error":
        if (status.problem === "not-signed-yet")
          return t("settings.support.update.notSignedYet");
        return t("settings.support.update.error", {
          message: status.message ?? "",
        });
      default:
        return t("settings.support.update.idle");
    }
  }

  return (
    <FoldableCard
      title={t("settings.support.title")}
      badge={
        // Build version, as in the sidebar: app.getVersion() reads the
        // Electron version when started unpackaged from out/.
        <Badge variant="secondary">
          {t("settings.support.version", { version: __APP_VERSION__ })}
        </Badge>
      }
      foldId="settings.support"
      // A waiting update is the one thing here that needs the user.
      defaultOpen={updateWaiting}
      summary={updateWaiting ? statusText() : t("settings.support.summary")}
      description={t("settings.support.description")}
      contentClassName="divide-y text-sm"
    >
      <div className="space-y-3 pb-4">
        <SettingRow
          label={t("settings.support.update.autoCheck")}
          hint={t("settings.support.update.autoCheckHint")}
          labelId="auto-update-label"
        >
          <ManagedLock locked={managedUpdates !== undefined}>
            <Switch
              aria-labelledby="auto-update-label"
              checked={managedUpdates ?? settings.autoUpdateCheck !== false}
              disabled={!supported || managedUpdates !== undefined}
              onCheckedChange={(checked) =>
                void onUpdateSettings({ autoUpdateCheck: checked })
              }
            />
          </ManagedLock>
        </SettingRow>

        <p
          role="status"
          className={
            status?.state === "error" && !status.problem
              ? "text-sm text-destructive"
              : updateWaiting
                ? "text-xs font-medium"
                : "text-xs text-muted-foreground"
          }
        >
          {statusText()}
        </p>
        {status?.state === "downloading" && (
          <Progress
            value={Math.round((status.progress ?? 0) * 100)}
            aria-label={t("settings.support.update.progressLabel")}
          />
        )}

        <div className="flex flex-wrap gap-2">
          <ManagedLock locked={managedUpdates === false}>
            <Button
              size="sm"
              variant="outline"
              disabled={
                !supported ||
                busy ||
                status?.state === "ready" ||
                managedUpdates === false
              }
              onClick={() => void run(() => window.api.checkForUpdates())}
            >
              {status?.state === "checking" ? (
                <Loader2 className="animate-spin" />
              ) : (
                <RefreshCw />
              )}
              {t("settings.support.update.checkNow")}
            </Button>
          </ManagedLock>
          {status?.state === "available" && canDownload && (
            <Button
              size="sm"
              onClick={() => void run(() => window.api.downloadUpdate())}
            >
              <Download />
              {t("settings.support.update.download")}
            </Button>
          )}
          {/* The way out when the app cannot fetch the update itself, or
              the download failed. */}
          {status?.releaseUrl &&
            ((status.state === "available" && !canDownload) ||
              status.state === "error") && (
              <Button
                size="sm"
                variant={status.state === "error" ? "outline" : "default"}
                asChild
              >
                <a href={status.releaseUrl} target="_blank" rel="noreferrer">
                  <ExternalLink />
                  {t("settings.support.update.openRelease")}
                </a>
              </Button>
            )}
          {status?.state === "ready" && (
            <Button
              size="sm"
              onClick={() => void run(() => window.api.installUpdate())}
            >
              {status.canAutoInstall ? <RotateCcw /> : <FolderOpen />}
              {status.canAutoInstall
                ? t("settings.support.update.restart")
                : t("settings.support.update.openDiskImage")}
            </Button>
          )}
        </div>
      </div>

      <SettingRow
        label={t("settings.support.diagnostics.title")}
        hint={t("settings.support.diagnostics.hint")}
      >
        <Button
          size="sm"
          variant="outline"
          disabled={exporting}
          onClick={() => void exportDiagnostics()}
        >
          {exporting ? <Loader2 className="animate-spin" /> : <FileDown />}
          {t("settings.support.diagnostics.export")}
        </Button>
      </SettingRow>

      <SettingRow
        label={t("settings.support.reset.title")}
        hint={t("settings.support.reset.hint")}
      >
        <Button
          size="sm"
          variant="destructive"
          onClick={() => setConfirmReset(true)}
        >
          <Trash2 />
          {t("settings.support.reset.button")}
        </Button>
      </SettingRow>

      <Dialog
        open={confirmReset}
        onOpenChange={(open) => !resetting && setConfirmReset(open)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("settings.support.reset.confirmTitle")}
            </DialogTitle>
            <DialogDescription>
              {t("settings.support.reset.confirmText")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={resetting}>
                {t("common.cancel")}
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              disabled={resetting}
              onClick={() => void resetAllData()}
            >
              {resetting ? <Loader2 className="animate-spin" /> : <Trash2 />}
              {t("settings.support.reset.confirmButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </FoldableCard>
  );
}
