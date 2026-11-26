import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CloudHail, Loader2, RefreshCw } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import type { RadarHailResult } from "@shared/radar-hail";
import {
  Alert,
  AlertActions,
  AlertDescription,
} from "@renderer/components/ui/alert";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { isoDate, num } from "@renderer/lib/format";
import { Disclosure } from "./detail/shared";

/** Re-reads the archive while a background sync fills it. */
const SYNC_POLL_MS = 15_000;

/**
 * Days on which a DWD radar hail cell (KONRAD3D) passed over the location,
 * from the app's local archive. DWD keeps only 48 hours, so the list starts
 * with the first use of the app. Context only — never part of the EAL.
 */
export function RadarHailSection({
  d,
}: Readonly<{ d: AnalyzedDealership }>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const [result, setResult] = useState<RadarHailResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setFailed(false);
    try {
      setResult(await window.api.radarHail(d.lat, d.lon));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [d.lat, d.lon]);

  useEffect(() => {
    setResult(null);
    void load();
  }, [load]);

  // The first sync fetches 48 hours of files; show them as they arrive.
  useEffect(() => {
    if (!result?.syncing) return;
    const timer = setTimeout(() => void load(), SYNC_POLL_MS);
    return () => clearTimeout(timer);
  }, [result, load]);

  const time = (iso: string): string =>
    new Date(iso).toLocaleTimeString(i18n.language, {
      hour: "2-digit",
      minute: "2-digit",
    });

  const summary =
    loading && !result
      ? t("hailHistory.summaryLoading")
      : failed || !result
        ? undefined
        : result.days.length === 0
          ? result.archiveFrom
            ? t("radarHail.summaryNoneSince", {
                from: isoDate(result.archiveFrom),
              })
            : t("radarHail.summaryNone")
          : t("radarHail.summaryDays", { count: result.days.length });

  return (
    <Disclosure
      title={t("radarHail.title")}
      summary={
        <span className="inline-flex items-center gap-1.5">
          {result?.syncing && (
            <Loader2
              className="size-3.5 animate-spin"
              aria-label={t("radarHail.syncing")}
            />
          )}
          {summary}
        </span>
      }
    >
      <section className="space-y-2 text-sm" aria-label={t("radarHail.title")}>
        {loading && !result ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            {t("radarHail.loading")}
          </p>
        ) : failed || !result ? (
          <Alert variant="destructive">
            <AlertDescription>{t("radarHail.failed")}</AlertDescription>
            <AlertActions>
              <Button size="xs" variant="outline" onClick={() => void load()}>
                <RefreshCw />
                {t("hailHistory.retry")}
              </Button>
            </AlertActions>
          </Alert>
        ) : (
          <>
            {result.days.length === 0 ? (
              <EmptyState
                compact
                icon={CloudHail}
                title={
                  result.archiveFrom
                    ? t("radarHail.none", {
                        from: isoDate(result.archiveFrom),
                        radius: num(result.radiusKm),
                      })
                    : t("radarHail.empty")
                }
                description={
                  result.archiveFrom ? undefined : t("radarHail.emptyHint")
                }
              />
            ) : (
              <ul className="divide-y rounded-md border text-xs">
                {result.days.map((x) => (
                  <li
                    key={x.date}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5"
                  >
                    <span className="font-medium tabular-nums">
                      {isoDate(x.date)}
                    </span>
                    <Badge
                      variant={
                        x.hailClass === "mixed" ? "outline" : "secondary"
                      }
                    >
                      {t(`radarHail.class.${x.hailClass}`)}
                    </Badge>
                    <span className="tabular-nums text-muted-foreground">
                      {time(x.firstAt)}–{time(x.lastAt)} ·{" "}
                      {x.distanceKm === 0
                        ? t("radarHail.overSite")
                        : t("radarHail.distance", {
                            km: num(x.distanceKm, 1),
                          })}{" "}
                      · {num(x.maxDbz, 0)} dBZ
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              {result.archiveFrom
                ? t("radarHail.archive", {
                    from: isoDate(result.archiveFrom),
                    to: isoDate(result.archiveTo),
                  })
                : null}{" "}
              {!result.synced && !result.syncing && t("radarHail.offline")}{" "}
              {t("radarHail.note")}
            </p>
          </>
        )}
      </section>
    </Disclosure>
  );
}
