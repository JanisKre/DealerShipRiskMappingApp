import { useTranslation } from "react-i18next";
import { History } from "lucide-react";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { type TFunction } from "i18next";
import { formatDateTime, isoDate } from "@renderer/lib/format";
import {
  IMAGERY_RECOUNT,
  changeOrigin,
  type AnalyzedDealership,
  type DealershipChange,
} from "@shared/types";
import { distanceText, num } from "@renderer/lib/format";
import { candidateLabel } from "./boundaryText";
import { Disclosure } from "./shared";
import { contractValueText } from "@renderer/lib/contractValue";

/** One line of the change history, in the user's language. */
function changeText(t: TFunction, change: DealershipChange): string {
  const boundary = change.value
    ? candidateLabel(t, { provider: change.value, source: change.value })
    : undefined;
  const parts: string[] = [];
  switch (change.kind) {
    case "analyzed":
      parts.push(t("dashboard.detailDialog.history.analyzed"));
      if (boundary) parts.push(boundary);
      if (change.area != null) parts.push(`${num(change.area)} m²`);
      if (change.to != null)
        parts.push(
          t("dashboard.detailDialog.history.vehicles", { count: change.to }),
        );
      return parts.join(" · ");
    case "boundaryConfirmed":
      return [
        t("dashboard.detailDialog.history.boundaryConfirmed"),
        boundary,
        change.area != null ? `${num(change.area)} m²` : undefined,
      ]
        .filter(Boolean)
        .join(" · ");
    case "boundaryChanged":
      return [
        t("dashboard.detailDialog.history.boundaryChanged"),
        boundary,
        change.area != null ? `${num(change.area)} m²` : undefined,
        change.to != null
          ? t("dashboard.detailDialog.history.vehicles", { count: change.to })
          : undefined,
      ]
        .filter(Boolean)
        .join(" · ");
    case "vehicleCountChanged":
      if (change.value === IMAGERY_RECOUNT)
        return change.imageDate
          ? t("dashboard.detailDialog.history.vehicleRecount", {
              date: isoDate(change.imageDate),
              from: change.from ?? "—",
              to: change.to ?? "—",
            })
          : t("dashboard.detailDialog.history.vehicleRecountUndated", {
              from: change.from ?? "—",
              to: change.to ?? "—",
            });
      return change.to != null
        ? t("dashboard.detailDialog.history.vehicleCountSet", {
            from: change.from ?? "—",
            to: change.to,
          })
        : t("dashboard.detailDialog.history.vehicleCountCleared", {
            from: change.from ?? "—",
          });
    case "vehiclesReviewed":
      return t("dashboard.detailDialog.history.vehiclesReviewed", {
        from: change.from ?? "—",
        to: change.to ?? "—",
      });
    case "businessTypeChanged":
      return change.value === "existing"
        ? t("dashboard.detailDialog.history.markedExisting")
        : t("dashboard.detailDialog.history.markedNew");
    case "reviewed":
      return t("dashboard.detailDialog.history.reviewed");
    case "reviewUndone":
      return t("dashboard.detailDialog.history.reviewUndone");
    case "contractChanged":
      return t(
        change.value === "renewal"
          ? "workflow.history.contractRenewal"
          : "workflow.history.contract",
        {
          field: change.field ? t(`portfolioImport.field.${change.field}`) : "",
          from: contractValueText(t, change.field ?? "group", change.before),
          to: contractValueText(t, change.field ?? "group", change.after),
        },
      );
    case "siteAnswerChanged": {
      const answer = (value: DealershipChange["before"]): string =>
        t(`siteQuestions.value.${String(value ?? "unanswered")}`);
      return t("workflow.history.siteAnswer", {
        question: t(`siteQuestions.short.${change.value ?? ""}`),
        by: t(`siteQuestions.by.${change.answerSource ?? "underwriter"}`),
        from: answer(change.before),
        to: answer(change.after),
      });
    }
    case "locationChanged":
      return [
        t("workflow.history.location", {
          from: change.before ?? "—",
          to: change.after ?? "—",
        }),
        change.movedM ? distanceText(change.movedM) : undefined,
      ]
        .filter(Boolean)
        .join(" · ");
    case "reviewStatusChanged":
      return t("workflow.history.reviewStatus", {
        status: t(`workflow.review.status.${change.value ?? "open"}`),
      });
  }
}

/** What was changed at this location, newest first. */
export function HistorySection({
  d,
}: {
  d: AnalyzedDealership;
}): React.JSX.Element {
  const { t } = useTranslation();
  const entries = [...(d.history ?? [])].reverse();
  return (
    <Disclosure
      title={t("dashboard.detailDialog.history.title")}
      summary={
        entries.length > 0
          ? t("dashboard.detailDialog.history.count", { count: entries.length })
          : undefined
      }
    >
      {entries.length === 0 ? (
        <EmptyState
          compact
          icon={History}
          title={t("dashboard.detailDialog.history.empty")}
          description={t("dashboard.detailDialog.history.emptyHint")}
        />
      ) : (
        <ol className="space-y-1.5 text-xs">
          {entries.map((change, index) => (
            <li key={`${change.at}-${index}`} className="flex gap-3">
              <time
                dateTime={change.at}
                className="w-36 shrink-0 tabular-nums text-muted-foreground"
              >
                {formatDateTime(change.at)}
              </time>
              <span className="min-w-0">
                {changeText(t, change)}
                {changeOrigin(change) !== "person" &&
                  change.kind !== "analyzed" && (
                    <span className="text-muted-foreground">
                      {" "}
                      ·{" "}
                      {t(`work.origin.${changeOrigin(change)}`, {
                        context: change.editor ? "by" : undefined,
                        name: change.editor,
                      })}
                    </span>
                  )}
                {change.kind === "analyzed" && change.origin === "agent" && (
                  <span className="text-muted-foreground">
                    {" "}
                    · {t("work.origin.agentStarted")}
                  </span>
                )}
                {change.editor && changeOrigin(change) === "person" && (
                  <span className="text-muted-foreground">
                    {" "}
                    · {change.editor}
                  </span>
                )}
                {change.openPoints && (
                  <span className="block text-muted-foreground">
                    {t("work.checkedPoints", {
                      points: change.openPoints
                        .map((r) => t(`review.reason.${r}`))
                        .join(", "),
                    })}
                  </span>
                )}
                {change.reason && (
                  <span className="block text-muted-foreground">
                    {change.reason}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Disclosure>
  );
}
