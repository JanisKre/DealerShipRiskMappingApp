import { useTranslation } from "react-i18next";
import { DEALERSHIP_NOTES_MAX_LENGTH } from "@shared/constants";
import type { AnalyzedDealership } from "@shared/types";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";

/** Appends a text to the location's notes (the existing notes field). */
export function useAppendNote(d: AnalyzedDealership): (text: string) => void {
  const { t } = useTranslation();
  const updateNotes = useAppStore((s) => s.updateDealershipNotes);
  return (text) => {
    const next = [d.notes?.trim(), text].filter(Boolean).join("\n\n");
    if (next.length > DEALERSHIP_NOTES_MAX_LENGTH) {
      notify.error(t("aiInsight.notesFull"));
      return;
    }
    void updateNotes(d.id, next)
      .then(() => notify.success(t("aiInsight.addedToNotes")))
      .catch((error: unknown) => notify.failed(error, t("common.saveFailed")));
  };
}
