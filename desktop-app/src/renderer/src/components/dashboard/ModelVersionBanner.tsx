import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, RefreshCw } from "lucide-react";
import { notify } from "@renderer/lib/notify";
import { RISK_MODEL_VERSION } from "@shared/constants";
import { staleRiskIds } from "@shared/risk-parameters-id";
import type { AnalyzedDealership } from "@shared/types";
import {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { useAppStore } from "@renderer/store/appStore";
import {
  selectHailModelVersion,
  useHailModelStore,
} from "@renderer/store/hailModelStore";
import {
  hasOldRiskModel,
  isRiskOutdated,
  missesHailModel,
} from "@renderer/lib/riskOutdated";

/**
 * Shown when locations were scored with an older risk model (e.g. the
 * multi-peril scores before screening-0.5.0), before the hail model that is
 * installed now, with one that was removed since, or for other contract
 * terms. Recalculating reuses the parameter rescore path, so boundaries and
 * vehicle counts are kept.
 */
export function ModelVersionBanner({
  dealerships,
}: Readonly<{ dealerships: AnalyzedDealership[] }>): React.JSX.Element | null {
  const { t } = useTranslation();
  const updating = useAppStore((s) => s.parametersUpdating);
  const updateParameters = useAppStore((s) => s.updateParameters);
  const hailModel = useHailModelStore(selectHailModelVersion);
  const refresh = useHailModelStore((s) => s.refresh);
  useEffect(() => void refresh(), [refresh]);
  const old = dealerships.some(hasOldRiskModel);
  const otherModel = dealerships.some((d) => missesHailModel(d, hailModel));
  const outdated = countOutdated(dealerships, hailModel);
  if (outdated === 0) return null;

  async function recalculate(): Promise<void> {
    // updateParameters logs and swallows rescoring errors, so check the
    // result instead of relying on a rejection.
    await updateParameters({});
    const remaining = countOutdated(
      useAppStore.getState().dealerships,
      hailModel,
    );
    if (remaining === 0) notify.success(t("dashboard.modelVersion.done"));
    else notify.error(t("dashboard.modelVersion.failed", { count: remaining }));
  }

  return (
    <Alert variant="warning">
      <AlertTitle>
        {old
          ? t("dashboard.modelVersion.outdated", {
              count: outdated,
              version: RISK_MODEL_VERSION,
            })
          : !otherModel
            ? t("dashboard.modelVersion.hailTerms", { count: outdated })
            : hailModel
              ? t("dashboard.modelVersion.hailModel", {
                  count: outdated,
                  version: hailModel,
                })
              : t("dashboard.modelVersion.hailModelRemoved", {
                  count: outdated,
                })}
      </AlertTitle>
      <AlertActions>
        <Button
          size="xs"
          onClick={() => void recalculate()}
          disabled={updating}
        >
          {updating ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          {t("dashboard.modelVersion.recalculate")}
        </Button>
      </AlertActions>
    </Alert>
  );
}

function countOutdated(
  dealerships: AnalyzedDealership[],
  hailModel: string | null | undefined,
): number {
  return dealerships.filter((d) => isRiskOutdated(d, hailModel)).length;
}

/**
 * Shown when locations keep a risk computed with other parameters than the
 * ones in force (KR-4, KR-5): a rescore after a parameter change failed
 * for them, or was cut short. Their figures and the portfolio sums mix two
 * parameter sets until they are recalculated. Results stored before the
 * parameter id existed are not counted (their parameter set is unknown).
 */
export function StaleParametersBanner({
  dealerships,
}: Readonly<{ dealerships: AnalyzedDealership[] }>): React.JSX.Element | null {
  const { t } = useTranslation();
  const parameters = useAppStore((s) => s.parameters);
  const updating = useAppStore((s) => s.parametersUpdating);
  const updateParameters = useAppStore((s) => s.updateParameters);
  // Hidden while a rescore runs: it is about to replace those risks.
  const stale = updating ? [] : staleRiskIds(dealerships, parameters);
  if (stale.length === 0) return null;

  async function recalculate(): Promise<void> {
    const { failed } = await updateParameters({});
    if (failed === 0) notify.success(t("dashboard.staleParameters.done"));
    else notify.error(t("dashboard.staleParameters.failed", { count: failed }));
  }

  return (
    <Alert variant="warning">
      <AlertTitle>
        {t("dashboard.staleParameters.title", { count: stale.length })}
      </AlertTitle>
      <AlertDescription>
        {t("dashboard.staleParameters.description")}
      </AlertDescription>
      <AlertActions>
        <Button size="xs" onClick={() => void recalculate()}>
          <RefreshCw />
          {t("dashboard.modelVersion.recalculate")}
        </Button>
      </AlertActions>
    </Alert>
  );
}
