import { useTranslation } from "react-i18next";
import { Calculator } from "lucide-react";
import {
  PORTFOLIO_QUERY_NONE,
  portfolioQueryChips,
  withoutValueCount,
  type PortfolioQuery,
  type PortfolioQueryResult as Result,
} from "@shared/portfolio-query";
import { Badge } from "@renderer/components/ui/badge";
import { eur, num } from "@renderer/lib/format";

/** A portfolio question the app computed for the latest chat answer. */
export interface ComputedPortfolioQuery {
  query: PortfolioQuery;
  result: Result;
}

/**
 * The evidence of a portfolio answer above the model's prose: the applied
 * filter as chips, the matched count and the computed figures. The check of
 * the answer's own numbers stands with the message (MessageBubble).
 */
export function PortfolioQueryResult({
  computed,
}: Readonly<{
  computed: ComputedPortfolioQuery;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const { query, result } = computed;
  const amount = (value: number): string =>
    query.measure === "eal" || query.measure === "exposure"
      ? eur(value)
      : num(value);
  const groupLabel = (key: string): string =>
    key === PORTFOLIO_QUERY_NONE
      ? t("portfolioQuery.none")
      : query.groupBy === "business"
        ? t(`portfolioQuery.chip.business.${key}`)
        : query.groupBy === "hailZone"
          ? t("portfolioQuery.chip.hailZone", { zone: key })
          : key;

  return (
    <div
      className="space-y-1.5 rounded-md border bg-muted/40 px-3 py-2 text-xs"
      aria-label={t("portfolioQuery.title")}
    >
      <p className="flex items-center gap-1.5 font-medium">
        <Calculator className="size-3.5 shrink-0" aria-hidden="true" />
        {t("portfolioQuery.title")}
      </p>
      <div className="flex flex-wrap gap-1">
        {portfolioQueryChips(query).map((chip) => (
          <Badge key={chip.key} variant="outline">
            {t(`portfolioQuery.chip.${chip.key}`, chip.values ?? {})}
          </Badge>
        ))}
        <Badge variant="secondary">
          {t("portfolioQuery.matched", {
            matched: num(result.matched),
            total: num(result.total),
          })}
        </Badge>
      </div>
      {result.declined > 0 && (
        <p className="text-muted-foreground">
          {t("dashboard.kpi.declinedNotCounted", { count: result.declined })}
        </p>
      )}
      {query.measure !== "count" && (
        <p>
          {t(`portfolioQuery.measure.${query.measure}`)}:{" "}
          <span className="font-medium tabular-nums">
            {amount(result.value)}
          </span>
          {withoutValueCount(result) > 0 && (
            <span className="text-muted-foreground">
              {" "}
              {t("portfolioQuery.withoutValue", {
                count: withoutValueCount(result),
              })}
            </span>
          )}
        </p>
      )}
      {result.groups && result.groups.length > 0 && (
        <ul className="space-y-0.5">
          {result.groups.map((g) => (
            <li key={g.key} className="flex justify-between gap-2">
              <span className="truncate">{groupLabel(g.key)}</span>
              <span className="tabular-nums">
                {query.measure === "count"
                  ? num(g.count)
                  : `${amount(g.value)} · ${t("portfolioQuery.sites", { count: g.count })}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {result.top && result.top.length > 0 && (
        <ol className="list-decimal space-y-0.5 pl-4">
          {result.top.map((row) => (
            <li key={row.id}>
              <span className="flex justify-between gap-2">
                <span className="truncate">
                  {row.name}
                  {row.declined && (
                    <span className="text-muted-foreground">
                      {" "}
                      ({t("dashboard.declinedBadge")})
                    </span>
                  )}
                </span>
                <span className="tabular-nums">
                  {query.measure === "vehicles"
                    ? num(row.value)
                    : eur(row.value)}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {query.measure !== "count" && query.measure !== "vehicles" && (
        <p className="text-muted-foreground">{t("portfolioQuery.estimate")}</p>
      )}
    </div>
  );
}
