import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  copyAgreement,
  copyPairs,
  validationBy,
  validationSamples,
  VALIDATION_MIN_SITES,
  type ValidationSource,
  type ValidationStats,
} from "@shared/stock-validation";
import type { Comparability } from "@shared/stock-series";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Badge } from "@renderer/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { num, pct } from "@renderer/lib/format";
import type { ScannedSite } from "@renderer/lib/useStockSeries";

const CLASSES: readonly Comparability[] = ["comparable", "coarse", "display"];
const SOURCES: readonly ValidationSource[] = [
  "state",
  "esriSurvey",
  "satellite",
];

/**
 * How the detector's counts compare with the user's counts by hand, per
 * class and per source of image, over all scanned sites
 * (shared/stock-validation.ts). A readout only: coarse images stay out of
 * the figures whatever it says.
 */
export function SeriesValidation({
  sites,
}: Readonly<{ sites: readonly ScannedSite[] }>): React.JSX.Element {
  const { t } = useTranslation();
  const k = "dashboard.seriesRanking.validation";
  const samples = useMemo(
    () => sites.flatMap(({ d, scenes }) => validationSamples(d.id, scenes)),
    [sites],
  );
  const agreement = useMemo(
    () =>
      copyAgreement(sites.flatMap(({ d, scenes }) => copyPairs(d.id, scenes))),
    [sites],
  );
  const byClass = validationBy(samples, CLASSES, (s) => s.comparability);
  const bySource = validationBy(samples, SOURCES, (s) => s.source);
  const sign = (n: number | null): string =>
    n == null ? "–" : `${n > 0 ? "+" : ""}${pct(n)}`;

  const rows = (
    groups: Array<{ key: string; stats: ValidationStats }>,
    label: (key: string) => string,
  ): React.JSX.Element[] =>
    groups.map(({ key, stats }) => (
      <TableRow key={key}>
        <TableCell>{label(key)}</TableCell>
        <TableCell className="text-right tabular-nums">
          {t(`${k}.imagesSites`, { images: stats.images, sites: stats.sites })}
        </TableCell>
        <TableCell className="text-right tabular-nums">
          {sign(stats.bias)}
        </TableCell>
        <TableCell className="hidden @4xl:table-cell text-right tabular-nums">
          {num(stats.meanAbsError, 1)}
        </TableCell>
        <TableCell className="text-right tabular-nums">
          {pct(stats.within)}
        </TableCell>
        <TableCell className="hidden @4xl:table-cell text-right tabular-nums">
          {pct(stats.bandHolds)}
        </TableCell>
        <TableCell>
          <Badge variant="outline" className="whitespace-nowrap">
            {t(`${k}.verdict.${stats.verdict}`)}
          </Badge>
        </TableCell>
      </TableRow>
    ));

  const groupLabel = (label: string): React.JSX.Element => (
    <TableRow className="hover:bg-transparent">
      <TableCell
        colSpan={7}
        className="bg-muted/40 py-1.5 text-xs font-medium text-muted-foreground"
      >
        {label}
      </TableCell>
    </TableRow>
  );

  return (
    <Disclosure
      title={t(`${k}.title`)}
      summary={t(`${k}.summary`, { count: samples.length })}
      contentClassName="space-y-3"
    >
      {samples.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t(`${k}.empty`)}</p>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t(`${k}.group`)}</TableHead>
                <TableHead className="text-right">{t(`${k}.images`)}</TableHead>
                <TableHead className="text-right">{t(`${k}.bias`)}</TableHead>
                <TableHead className="hidden @4xl:table-cell text-right">
                  {t(`${k}.meanError`)}
                </TableHead>
                <TableHead className="text-right">{t(`${k}.within`)}</TableHead>
                <TableHead className="hidden @4xl:table-cell text-right">
                  {t(`${k}.bandHolds`)}
                </TableHead>
                <TableHead>{t(`${k}.verdictLabel`)}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groupLabel(t(`${k}.byClass`))}
              {rows(byClass, (key) => t(`${k}.class.${key}`))}
              {groupLabel(t(`${k}.bySource`))}
              {rows(bySource, (key) => t(`${k}.source.${key}`))}
            </TableBody>
          </Table>
        </div>
      )}
      {agreement && (
        <p className="text-sm">
          {t(`${k}.copies`, {
            count: agreement.pairs,
            diff: num(agreement.meanAbsDiff, 1),
            within: pct(agreement.within),
          })}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t(`${k}.hint`, { sites: VALIDATION_MIN_SITES })}
      </p>
    </Disclosure>
  );
}
