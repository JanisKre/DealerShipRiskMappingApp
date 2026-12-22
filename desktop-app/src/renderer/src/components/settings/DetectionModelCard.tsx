import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, ScanSearch } from "lucide-react";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { FoldableCard } from "@renderer/components/common/FoldableCard";
import type { IpcResponse } from "@shared/ipc-schema";
import { ModelInstallWizard } from "@renderer/components/model/ModelInstallWizard";
import { SettingInfo } from "./SettingInfo";

/**
 * Status of the local vehicle detection model, with the way to install it
 * after the first-run prompt was closed or dismissed for good.
 */
export function DetectionModelCard(): React.JSX.Element {
  const { t } = useTranslation();
  const [available, setAvailable] = useState<boolean | undefined>(undefined);
  const [active, setActive] =
    useState<IpcResponse["model:status"]["active"]>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const status = await window.api.modelStatus();
      setAvailable(status.available);
      setActive(status.active);
    } catch (err) {
      console.warn("Model status unavailable:", err);
      setAvailable(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const needsInstall = available === false || active?.kind === "previous";

  return (
    <FoldableCard
      title={t("settings.detectionModel.title")}
      titleExtra={
        <SettingInfo
          topic="detectionModel"
          label={t("settings.detectionModel.title")}
          doc="detection-model"
        />
      }
      badge={
        available !== undefined && (
          <Badge
            variant={
              available && (!active || active.kind === "recommended")
                ? "secondary"
                : "warning"
            }
          >
            {!available
              ? t("settings.detectionModel.badgeMissing")
              : active && active.kind !== "recommended"
                ? t(`model.kind.${active.kind}`)
                : t("settings.detectionModel.badgeInstalled")}
          </Badge>
        )
      }
      foldId="settings.detectionModel"
      // Without the model the counts are estimates, and an earlier version
      // has a successor: both need the user, so the card opens.
      defaultOpen={available === false || active?.kind === "previous"}
      summary={
        active
          ? `${active.name} ${active.version}`
          : t("settings.detectionModel.summary")
      }
      description={t("settings.detectionModel.description")}
      contentClassName="space-y-3 text-sm"
    >
      {available !== undefined && (
        <p className={available ? "" : "text-muted-foreground"}>
          {!available
            ? t("settings.detectionModel.missing")
            : active?.kind === "previous"
              ? t("settings.detectionModel.previous")
              : active?.kind === "custom"
                ? t("settings.detectionModel.custom")
                : active?.kind === "alternative"
                  ? t("settings.detectionModel.alternative")
                  : t("settings.detectionModel.installed")}
        </p>
      )}
      <Button
        variant={needsInstall ? "default" : "outline"}
        size="sm"
        onClick={() => setWizardOpen(true)}
      >
        {needsInstall ? <Download /> : <ScanSearch />}
        {available === false
          ? t("settings.detectionModel.install")
          : active?.kind === "previous"
            ? t("model.installRecommended")
            : t("settings.detectionModel.manage")}
      </Button>
      <ModelInstallWizard
        open={wizardOpen}
        onOpenChange={(open) => {
          setWizardOpen(open);
          if (!open) void refresh();
        }}
      />
    </FoldableCard>
  );
}
