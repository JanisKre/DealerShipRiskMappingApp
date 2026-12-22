import type { TFunction } from "i18next";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { notify } from "./notify";

/**
 * Says that a site was confirmed or marked as reviewed, with "Undo": both
 * happen on one key press (↵), so a slip must be visible and reversible.
 * `before` is the site as it was. One toast for all, so confirming a row of
 * sites shows the latest instead of a stack.
 */
export function notifyReviewed(
  t: TFunction,
  title: string,
  before: AnalyzedDealership,
  onUndone?: () => void,
): void {
  notify.success(title, {
    id: "review-undo",
    action: {
      label: t("map.page.undoBoundaryEdit"),
      onClick: () => {
        useAppStore
          .getState()
          .undoReview(before)
          .then(onUndone)
          .catch((error: unknown) =>
            notify.failed(error, t("common.saveFailed")),
          );
      },
    },
  });
}
