import i18n from "@renderer/i18n";
import { notify } from "@renderer/lib/notify";
import type { ParameterRescoreOutcome } from "@renderer/store/app/types";

/**
 * Says when a parameter change left locations on the old parameters
 * (KR-4): the change is saved, but their rescore failed. The toast offers
 * the recalculation again; the dashboard and parameter page also show a
 * lasting notice while such results remain. Nothing is shown otherwise.
 */
export function notifyRescoreOutcome(
  outcome: ParameterRescoreOutcome | undefined,
  retry: () => void,
): void {
  if (!outcome || outcome.failed === 0) return;
  notify.warning(
    i18n.t("parameters.rescoreFailed", { count: outcome.failed }),
    {
      id: "parameter-rescore-failed",
      description: i18n.t("parameters.rescoreFailedHint"),
      action: {
        label: i18n.t("dashboard.modelVersion.recalculate"),
        onClick: retry,
      },
    },
  );
}
