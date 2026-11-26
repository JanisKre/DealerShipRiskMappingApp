import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AnalyzedDealership } from "@shared/types";
import { hasEalBasis } from "@shared/estimates";
import { effectiveVehicleCount } from "@shared/risk-math";
import { eur, num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import type { DetectionEditDraft } from "./DetectionOverlay";

/**
 * The manual vehicle review on the map: which location is being reviewed,
 * the unsaved draft (added and removed points, count), and start, cancel
 * and save. Selecting another location ends the review.
 */
export function useDetectionEditing(
  withCoords: AnalyzedDealership[],
  selectedId: string | null,
): {
  editId: string | null;
  draft: DetectionEditDraft | null;
  setDraft: (draft: DetectionEditDraft | null) => void;
  /** The location under review, while one is. */
  reviewed: AnalyzedDealership | null;
  start: () => void;
  cancel: () => void;
  save: () => Promise<void>;
} {
  const { t } = useTranslation();
  const detectionEditing = useMapStore((s) => s.detectionEditing);
  const setDetectionEditing = useMapStore((s) => s.setDetectionEditing);
  const setEditing = useMapStore((s) => s.setEditing);
  const saveManualVehicleDetection = useAppStore(
    (s) => s.saveManualVehicleDetection,
  );
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DetectionEditDraft | null>(null);

  const reviewed = useMemo(
    () => withCoords.find((d) => d.id === editId) ?? null,
    [withCoords, editId],
  );

  function start(): void {
    const dealership = withCoords.find((d) => d.id === selectedId);
    if (!dealership?.detection) return;
    setEditId(dealership.id);
    setDraft({
      manualVehicleCount: effectiveVehicleCount(dealership.detection),
      manualVehiclePoints: [
        ...(dealership.detection.manualVehiclePoints ?? []),
      ],
      manualVehicleRemovedPoints: [
        ...(dealership.detection.manualVehicleRemovedPoints ?? []),
      ],
    });
    setEditing(false);
    setDetectionEditing(true);
  }

  function cancel(): void {
    setDetectionEditing(false);
    setEditId(null);
    setDraft(null);
  }

  async function save(): Promise<void> {
    if (!editId || !draft) return;
    const before = withCoords.find((d) => d.id === editId);
    const name = before?.name ?? "";
    const from = before?.detection
      ? effectiveVehicleCount(before.detection)
      : null;
    try {
      await saveManualVehicleDetection(
        editId,
        draft.manualVehicleCount,
        draft.manualVehiclePoints,
        draft.manualVehicleRemovedPoints,
      );
      setDetectionEditing(false);
      setEditId(null);
      setDraft(null);
      // Same message as a saved boundary: what changed, and the new EAL.
      const after = useAppStore
        .getState()
        .dealerships.find((d) => d.id === before?.id);
      const to = draft.manualVehicleCount;
      notify.success(t("map.layerPanel.reviewSaved", { name }), {
        description: [
          from == null || from === to
            ? t("shell.boundaryImpact.vehiclesSame", {
                count: to,
                formatted: num(to),
              })
            : t("shell.boundaryImpact.vehiclesChanged", {
                before: num(from),
                after: num(to),
              }),
          after?.risk && hasEalBasis(after)
            ? t("shell.boundaryImpact.eal", { value: eur(after.risk.eal) })
            : t("shell.boundaryImpact.noEal"),
        ].join(" · "),
      });
    } catch (error) {
      notify.error(t("map.layerPanel.reviewSaveFailed"), { cause: error });
    }
  }

  useEffect(() => {
    if (detectionEditing && editId && selectedId !== editId) {
      setDetectionEditing(false);
      setEditId(null);
      setDraft(null);
    }
  }, [detectionEditing, editId, selectedId, setDetectionEditing]);

  return { editId, draft, setDraft, reviewed, start, cancel, save };
}
