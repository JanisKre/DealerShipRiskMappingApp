import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, SlidersHorizontal, X } from "lucide-react";
import { sweepIndex } from "@shared/vehicle-timeline";
import { Button } from "@renderer/components/ui/button";
import {
  formatThreshold,
  ThresholdSlider,
} from "@renderer/components/dashboard/StockControls";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { PANEL_ACTION_CLASS, PANEL_HINT_CLASS } from "./panelStyles";
import { thresholdPreviewKey, type RecountImage } from "./useMapImagery";

/**
 * Checks the detection threshold on the image the map shows: the image is
 * counted once at every threshold (`detect:vehiclesSweep`), and the slider
 * then shows and hides the selected site's vehicles on the map. The slider
 * is the stock view threshold, so the image history chart and the
 * dashboard's stock trend follow it. A view: the stored count and the risk
 * stay at the standard threshold.
 */
export function ThresholdPreviewControl({
  target,
}: Readonly<{ target: RecountImage }>): React.JSX.Element | null {
  const { t, i18n } = useTranslation();
  const site = useAppStore((s) =>
    s.dealerships.find((d) => d.id === target.siteId),
  );
  const parameters = useAppStore((s) => s.parameters);
  const preview = useMapStore((s) => s.thresholdPreview);
  const setPreview = useMapStore((s) => s.setThresholdPreview);
  const viewThreshold = useMapStore((s) => s.stockViewThreshold);
  const setViewThreshold = useMapStore((s) => s.setStockViewThreshold);
  const setLayers = useMapStore((s) => s.setLayers);
  const [running, setRunning] = useState(false);
  if (!site) return null;
  const key = thresholdPreviewKey(target);
  // Another image or boundary than the one counted: the preview is stale.
  const current =
    preview &&
    preview.siteId === site.id &&
    preview.imageKey === key &&
    preview.boundary === site.boundary
      ? preview
      : null;

  async function run(): Promise<void> {
    if (!site) return;
    setRunning(true);
    try {
      const sweep = await window.api.sweepVehiclesOnImage(
        site.lat,
        site.lon,
        site.boundary,
        parameters,
        target.wayback ?? undefined,
      );
      setPreview({
        siteId: site.id,
        imageKey: key,
        boundary: site.boundary,
        sweep,
      });
      setLayers({ detections: true });
    } catch (error) {
      notify.error(t("map.layerPanel.thresholdPreview.failed"), {
        cause: error,
      });
    } finally {
      setRunning(false);
    }
  }

  if (!current) {
    return (
      <div>
        <Button
          variant="outline"
          size="sm"
          className={PANEL_ACTION_CLASS}
          disabled={target.modelMissing || running}
          onClick={() => void run()}
        >
          {running ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            <SlidersHorizontal className="size-3" />
          )}
          {running
            ? t("map.layerPanel.thresholdPreview.running")
            : t("map.layerPanel.thresholdPreview.button")}
        </Button>
        <p className={PANEL_HINT_CLASS}>
          {target.modelMissing
            ? t("dashboard.detailDialog.imageryHistory.countNeedsModel")
            : t("map.layerPanel.thresholdPreview.hint")}
        </p>
      </div>
    );
  }

  const { sweep } = current;
  const index = sweepIndex(sweep.thresholds, viewThreshold ?? sweep.threshold);
  const count = sweep.counts[index];
  const standardIndex = sweep.thresholds.indexOf(sweep.threshold);
  const standardCount = sweep.counts[Math.max(0, standardIndex)];
  return (
    <div className="space-y-1.5 rounded-md border bg-background/60 p-2">
      <ThresholdSlider
        value={sweep.thresholds[index]}
        standard={sweep.threshold}
        min={sweep.thresholds[0]}
        max={sweep.thresholds[sweep.thresholds.length - 1]}
        onChange={setViewThreshold}
      />
      <p className="text-xs">
        <span className="font-medium tabular-nums">
          {t("map.layerPanel.thresholdPreview.count", {
            count,
            vehicles: count.toLocaleString(i18n.language),
          })}
        </span>
        {index !== standardIndex && (
          <span className="text-muted-foreground">
            {" · "}
            {t("map.layerPanel.thresholdPreview.standard", {
              value: formatThreshold(sweep.threshold, i18n.language),
              vehicles: standardCount.toLocaleString(i18n.language),
            })}
          </span>
        )}
      </p>
      <p className={PANEL_HINT_CLASS}>
        {t("map.layerPanel.thresholdPreview.applies")}
      </p>
      <Button
        variant="ghost"
        size="sm"
        className="h-6 gap-1 px-1.5 text-[11px]"
        onClick={() => setPreview(null)}
      >
        <X className="size-3" />
        {t("map.layerPanel.thresholdPreview.end")}
      </Button>
    </div>
  );
}
