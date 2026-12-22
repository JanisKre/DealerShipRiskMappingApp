import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, FolderOpen, Loader2 } from "lucide-react";
import type { IpcResponse, ModelDownloadChunk } from "@shared/ipc-schema";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Progress } from "@renderer/components/ui/progress";
import { num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";

type ModelStatus = IpcResponse["model:status"];

type Phase =
  "ready" | "idle" | "downloading" | "done" | "error" | "unavailable";

function mb(bytes: number): string {
  return `${num(bytes / 1024 / 1024, 1)} MB`;
}

/**
 * Installation wizard for the vehicle detection model: shows the active
 * model, installs the recommended one (downloaded, or the copy that came
 * with the app) and takes over an own model from a file.
 *
 * Opened from Settings → Data sources ("Fahrzeugerkennung"). It no longer
 * opens on its own after start-up: the modal appeared seconds after launch,
 * took the focus and even covered ⌘K (UW-23); the map banner and the
 * detail dialog's notice already lead here (UX-07).
 */
export function ModelInstallWizard({
  open: controlledOpen,
  onOpenChange,
}: Readonly<{
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}> = {}): React.JSX.Element | null {
  const { t } = useTranslation();
  /** Aborts the running download (returned by `downloadModel`). */
  const cancelDownload = useRef<(() => void) | null>(null);
  const controlled = controlledOpen !== undefined;
  const [autoOpen, setAutoOpen] = useState(false);
  const open = controlled ? controlledOpen : autoOpen;
  const setOpen = (next: boolean): void => {
    if (controlled) onOpenChange?.(next);
    else setAutoOpen(next);
  };
  const [status, setStatus] = useState<ModelStatus | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<{
    received: number;
    total: number | null;
  }>({ received: 0, total: null });
  const [error, setError] = useState<string | null>(null);

  async function loadStatus(): Promise<boolean> {
    const next = await window.api.modelStatus();
    setStatus(next);
    // Nothing to install only when the recommended model is the active one:
    // an own or earlier model can be replaced by it.
    setPhase(
      next.active?.kind === "recommended"
        ? "ready"
        : next.downloadConfigured
          ? "idle"
          : "unavailable",
    );
    return next.available;
  }

  /** Takes over an own model; the main process asks for the file. */
  async function importOwn(): Promise<void> {
    try {
      const result = await window.api.importModel();
      if (result.ok) {
        notify.success(
          t("model.importDone", { name: result.name, version: result.version }),
        );
        await loadStatus();
      } else if (result.reason !== "canceled") {
        notify.error(t("model.importFailedTitle"), {
          description: t(`model.importFailed.${result.reason}`),
        });
      }
    } catch (cause) {
      notify.error(t("model.importFailedTitle"), { cause });
    }
  }

  // Opened from Settings: show the current state, never a stale "done".
  useEffect(() => {
    if (!controlled || !controlledOpen) return;
    setError(null);
    setProgress({ received: 0, total: null });
    void loadStatus();
  }, [controlled, controlledOpen]);

  function startDownload(): void {
    setPhase("downloading");
    setError(null);
    setProgress({ received: 0, total: null });
    cancelDownload.current = window.api.downloadModel(
      (chunk: ModelDownloadChunk) => {
        if (chunk.type !== "progress") cancelDownload.current = null;
        if (chunk.type === "progress") {
          setProgress({
            received: chunk.receivedBytes,
            total: chunk.totalBytes,
          });
        } else if (chunk.type === "done") {
          setPhase("done");
          void window.api.modelStatus().then(setStatus);
        } else if (chunk.type === "unavailable") {
          setPhase("unavailable");
        } else if (chunk.type === "error") {
          setPhase("error");
          setError(chunk.message);
        }
      },
    );
  }

  /** Stops the download; the wizard offers it again. */
  function cancel(): void {
    cancelDownload.current?.();
    cancelDownload.current = null;
    setPhase("idle");
    setProgress({ received: 0, total: null });
  }

  // A download must not outlive the wizard unnoticed.
  useEffect(() => () => cancelDownload.current?.(), []);

  async function dismissForever(): Promise<void> {
    await window.api.setSettings({
      modelWizardDismissed: true,
      setupWizardCompleted: true,
    });
    setOpen(false);
  }

  async function finish(): Promise<void> {
    await window.api.setSettings({ setupWizardCompleted: true });
    setOpen(false);
  }

  // Installed: the dialog is a status view, not an installer.
  const installed = phase === "ready";
  const active = status?.active ?? null;
  const installDir = status?.installDir ?? "";
  /** The recommended model is on offer: nothing or another model is active. */
  const offering = phase === "idle" || phase === "error";

  const pct =
    progress.total != null && progress.total > 0
      ? Math.round((progress.received / progress.total) * 100)
      : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) return;
        // Closing (Escape, the X) stops a running download instead of
        // locking the window until it has finished.
        if (phase === "downloading") cancel();
        setOpen(false);
      }}
    >
      <DialogContent
        className="sm:max-w-md"
        // The footer's Close/Continue is the one way out once nothing is
        // left to do; a second "Close" in the corner was redundant (DS-04).
        showCloseButton={
          !(phase === "ready" || phase === "done" || phase === "unavailable")
        }
      >
        <DialogHeader>
          <DialogTitle>
            {t(installed || active ? "model.statusTitle" : "model.title")}
          </DialogTitle>
          <DialogDescription>
            {installed
              ? t("model.ready")
              : active
                ? t("model.switchDescription")
                : t("model.description")}
          </DialogDescription>
        </DialogHeader>

        {active && (
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">{t("model.active")}</p>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              {active.name} {active.version}
              <Badge
                variant={
                  active.kind === "recommended" ? "secondary" : "warning"
                }
              >
                {t(`model.kind.${active.kind}`)}
              </Badge>
            </p>
          </div>
        )}

        {status && (offering || phase === "unavailable") && (
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">
              {t("model.onOffer")}
            </p>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              {status.recommended.name} {status.recommended.version}
              <Badge variant="secondary">{t("model.kind.recommended")}</Badge>
            </p>
          </div>
        )}

        {(phase === "idle" || phase === "unavailable") && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{t("model.idle")}</p>
            {phase === "unavailable" && (
              <>
                <p className="text-sm text-muted-foreground">
                  {t("model.unavailable")}
                </p>
                <code className="block break-all rounded bg-muted px-2 py-1.5 text-xs">
                  {installDir}
                </code>
              </>
            )}
          </div>
        )}

        {phase === "downloading" && (
          <div className="space-y-2">
            <Progress value={pct} />
            <p className="text-xs text-muted-foreground">
              {mb(progress.received)}
              {progress.total != null && ` / ${mb(progress.total)}`}
            </p>
          </div>
        )}

        {phase === "done" && (
          <p className="text-sm text-success">{t("model.done")}</p>
        )}

        {phase === "error" && (
          <p className="text-sm text-destructive">
            {t("model.downloadFailed", { error })}
          </p>
        )}

        {phase !== "downloading" && (
          <p className="text-xs text-muted-foreground">
            {t("model.customHint")}
          </p>
        )}

        <DialogFooter className="gap-2">
          {phase !== "downloading" && (
            <Button
              variant="outline"
              size="sm"
              className="sm:mr-auto"
              onClick={() => void importOwn()}
            >
              <FolderOpen />
              {t("model.importOwn")}
            </Button>
          )}
          {/* "Don't show again" only belongs to the first-run prompt. */}
          {!controlled && (
            <Button
              variant="ghost"
              size="sm"
              className="sm:mr-auto"
              onClick={() => void dismissForever()}
            >
              {t("model.dismiss")}
            </Button>
          )}
          {(phase === "idle" || phase === "error") && (
            <Button size="sm" autoFocus onClick={startDownload}>
              <Download className="size-4" />
              {t(active ? "model.installRecommended" : "model.downloadNow")}
            </Button>
          )}
          {(phase === "ready" ||
            phase === "done" ||
            phase === "unavailable") && (
            <Button size="sm" autoFocus onClick={() => void finish()}>
              {phase === "unavailable" || (controlled && phase !== "done")
                ? t("common.close")
                : t("model.continue")}
            </Button>
          )}
          {phase === "downloading" && (
            <>
              <Button size="sm" variant="outline" onClick={cancel}>
                {t("common.cancel")}
              </Button>
              <Button size="sm" disabled>
                <Loader2 className="size-4 animate-spin" />
                {t("model.downloading")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
