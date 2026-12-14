import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, ScanSearch } from "lucide-react";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { FoldableCard } from "@renderer/components/common/FoldableCard";
import { ModelInstallWizard } from "@renderer/components/model/ModelInstallWizard";
import { SettingInfo } from "./SettingInfo";

/**
 * Status of the local vehicle detection model, with the way to install it
 * after the first-run prompt was closed or dismissed for good.
 */
export function DetectionModelCard(): React.JSX.Element {
  const { t } = useTranslation();
  const [available, setAvailable] = useState<boolean | undefined>(undefined);
  const [wizardOpen, setWizardOpen] = useState(false);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const status = await window.api.modelStatus();
      setAvailable(status.available);
    } catch (err) {
      console.warn("Model status unavailable:", err);
      setAvailable(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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
          <Badge variant={available ? "secondary" : "warning"}>
            {available
              ? t("settings.detectionModel.badgeInstalled")
              : t("settings.detectionModel.badgeMissing")}
          </Badge>
        )
      }
      foldId="settings.detectionModel"
      // Without the model the counts are estimates: show the way to install.
      defaultOpen={available === false}
      summary={t("settings.detectionModel.summary")}
      description={t("settings.detectionModel.description")}
      contentClassName="space-y-3 text-sm"
    >
      {available !== undefined && (
        <p className={available ? "" : "text-muted-foreground"}>
          {available
            ? t("settings.detectionModel.installed")
            : t("settings.detectionModel.missing")}
        </p>
      )}
      <Button
        variant={available === false ? "default" : "outline"}
        size="sm"
        onClick={() => setWizardOpen(true)}
      >
        {available === false ? <Download /> : <ScanSearch />}
        {available === false
          ? t("settings.detectionModel.install")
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
