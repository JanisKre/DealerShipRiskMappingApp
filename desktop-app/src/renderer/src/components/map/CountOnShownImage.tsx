import { eur, num } from "@renderer/lib/format";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Car, Loader2 } from "lucide-react";
import { effectiveVehicleCount } from "@shared/risk-math";
import { Alert, AlertDescription } from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import {
  imageryCandidateSummary,
  imageryFullSummary,
} from "@renderer/lib/imageryFormat";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { DETECTION_MAX_RESOLUTION_M } from "@shared/imagery-sources";
import { useMapStore } from "@renderer/store/mapStore";
import { isOtherImage } from "./countedImage";
import type { RecountImage } from "./useMapImagery";
import { recountConcerns } from "./recountConcerns";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { PANEL_ACTION_CLASS, PANEL_HINT_CLASS } from "./panelStyles";

/**
 * Counts the selected site's vehicles on the image the map shows (an
 * archived version or the automatic choice) and stores that count in place
 * of the old one, so the dots sit on the cars of the image in view. An
 * older, coarser or undated image is confirmed first; the toast can undo.
 */
export function CountOnShownImage({
  target,
}: Readonly<{ target: RecountImage }>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const countOnImage = useAppStore((s) => s.countVehiclesOnImage);
  const restoreCount = useAppStore((s) => s.restoreVehicleCount);
  const running = useAppStore((s) =>
    s.detectionUpdateIds.includes(target.siteId),
  );
  const site = useAppStore((s) =>
    s.dealerships.find((d) => d.id === target.siteId),
  );
  const manualCount = site?.detection?.manualVehicleCount;
  const storedCount = site?.detection
    ? effectiveVehicleCount(site.detection)
    : null;
  const detectionsShown = useMapStore((s) => s.layers.detections);
  const toggleLayer = useMapStore((s) => s.toggleLayer);
  const setUseCountedImage = useMapStore((s) => s.setUseCountedImage);
  const [confirming, setConfirming] = useState(false);
  const concerns = recountConcerns(target.candidate, target.counted);
  const n = (value: number): string => num(value, 3);
  const euro = (value: number | null): string =>
    value == null ? t("map.layerPanel.countOnImageNoEal") : eur(value);

  async function count(): Promise<void> {
    setConfirming(false);
    try {
      const result = await countOnImage(target.siteId, target.wayback);
      if ("skipped" in result) {
        // Nothing stored: say why instead of ending the wait silently.
        notify.info(t(`map.layerPanel.countOnImageSkipped.${result.skipped}`));
        return;
      }
      // The new count belongs to the image in view: show its vehicles there.
      if (!detectionsShown) toggleLayer("detections");
      setUseCountedImage(true);
      // The automatic choice is made again for the count.
      const used = result.image ?? target.candidate;
      const otherImage = isOtherImage(used, target.candidate);
      const resolutionM = used.resolutionM;
      const notes = [
        result.ealBefore !== result.ealAfter
          ? t("map.layerPanel.countOnImageEal", {
              from: euro(result.ealBefore),
              to: euro(result.ealAfter),
            })
          : null,
        // The detector is trained on 0.10–0.20 m orthophotos.
        resolutionM != null && resolutionM > DETECTION_MAX_RESOLUTION_M
          ? t("map.layerPanel.countOnImageCoarse", {
              resolution: num(resolutionM, 3),
              limit: num(DETECTION_MAX_RESOLUTION_M, 3),
            })
          : null,
        result.roofRemoved
          ? t("map.layerPanel.countOnImageRoofs", {
              count: result.roofRemoved,
              formatted: n(result.roofRemoved),
            })
          : null,
        manualCount != null
          ? t("map.layerPanel.countOnImageManualKept", {
              count: manualCount,
              formatted: n(manualCount),
            })
          : null,
      ].filter(Boolean);
      const counts = { from: n(result.from), to: n(result.to) };
      (otherImage ? notify.warning : notify.success)(
        otherImage
          ? t("map.layerPanel.countOnImageDoneOther", {
              ...counts,
              image: imageryFullSummary(used, t, i18n.language),
            })
          : t("map.layerPanel.countOnImageDone", counts),
        {
          description: notes.length > 0 ? notes.join(" ") : undefined,
          action: {
            label: t("map.layerPanel.countOnImageUndo"),
            onClick: () => {
              void restoreCount(target.siteId, result.previous).then((done) =>
                done
                  ? notify.success(t("map.layerPanel.countOnImageUndone"))
                  : notify.info(t("map.layerPanel.countOnImageUndoStale")),
              );
            },
          },
        },
      );
    } catch (error) {
      notify.error(t("map.layerPanel.countOnImageFailed"), { cause: error });
    }
  }

  const imageName = imageryCandidateSummary(target.candidate, t, i18n.language);
  return (
    <div>
      {/* It replaces the saved count and the risk: always confirmed. */}
      <Button
        variant="outline"
        size="sm"
        className={PANEL_ACTION_CLASS}
        disabled={target.modelMissing || running}
        onClick={() => setConfirming(true)}
      >
        {running ? <Loader2 className="animate-spin" /> : <Car />}
        {running
          ? t("map.layerPanel.countOnImageRunning")
          : t("map.layerPanel.countOnImageButton")}
      </Button>
      <p className={PANEL_HINT_CLASS}>
        {target.modelMissing
          ? t("dashboard.detailDialog.imageryHistory.countNeedsModel")
          : t("map.layerPanel.countOnImageHint")}
      </p>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("map.layerPanel.countOnImageConfirmTitle")}
            </DialogTitle>
            <DialogDescription>
              {storedCount != null
                ? t("map.layerPanel.countOnImageConfirmBody", {
                    name: site?.name ?? "",
                    image: imageName,
                    count: storedCount,
                    formatted: n(storedCount),
                  })
                : t("map.layerPanel.countOnImageConfirmBodyNoCount", {
                    name: site?.name ?? "",
                    image: imageName,
                  })}
            </DialogDescription>
          </DialogHeader>
          {concerns.length > 0 && (
            <Alert variant="warning">
              <AlertDescription className="text-foreground">
                {t("map.layerPanel.countOnImageConfirmConcerns")}
              </AlertDescription>
              <ul className="list-disc space-y-1 pl-4 text-xs">
                {concerns.map((concern) => (
                  <li key={concern}>
                    {t(`map.layerPanel.countOnImageConcern.${concern}`, {
                      counted: target.counted
                        ? imageryFullSummary(target.counted, t, i18n.language)
                        : "",
                      resolution: num(target.candidate.resolutionM, 3),
                      limit: num(DETECTION_MAX_RESOLUTION_M, 3),
                    })}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          <p className="text-sm text-muted-foreground">
            {t("map.layerPanel.countOnImageConfirmUndo")}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={() => void count()}>
              <Car />
              {t("map.layerPanel.countOnImageConfirmAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
