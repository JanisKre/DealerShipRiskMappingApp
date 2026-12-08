import { useState } from "react";
import { useTranslation } from "react-i18next";
import { History, Trash2 } from "lucide-react";
import { BOUNDARY_PERIODS_MAX, type AnalyzedDealership } from "@shared/types";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Button } from "@renderer/components/ui/button";
import { DatePicker } from "@renderer/components/ui/date-picker";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Label } from "@renderer/components/ui/label";
import { markAutosaved } from "@renderer/lib/autosave";
import { isoDate, num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";

/** Today as YYYY-MM-DD (local). */
function today(): string {
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Earlier outlines of a site for its image series: today's outline kept for
 * the images taken before a date, so the user can then redraw today's lot
 * on the map while older images stay counted inside the lot as it was.
 * Only the series reads them; the risk keeps today's outline.
 */
export function BoundaryPeriodsEditor({
  d,
}: Readonly<{ d: AnalyzedDealership }>): React.JSX.Element {
  const { t } = useTranslation();
  const setBoundaryPeriods = useAppStore((s) => s.setBoundaryPeriods);
  const periods = d.boundaryPeriods ?? [];
  const [until, setUntil] = useState<string | undefined>(undefined);
  const latest = periods.reduce<string | null>(
    (max, p) => (max == null || p.until > max ? p.until : max),
    null,
  );
  const polygon = d.boundary?.polygon;
  const full = periods.length >= BOUNDARY_PERIODS_MAX;
  const tooEarly = until != null && latest != null && until <= latest;
  const base = "dashboard.detailDialog.stockSeries.periods";

  async function save(next: typeof periods): Promise<void> {
    try {
      await setBoundaryPeriods(d.id, next);
      markAutosaved();
    } catch (error) {
      notify.error(t(`${base}.failed`), { cause: error });
    }
  }

  async function keep(): Promise<void> {
    if (!polygon || !until || tooEarly || full) return;
    await save([
      ...periods,
      {
        until,
        polygon,
        areaSqm: d.boundary?.areaSqm ?? 0,
        createdAt: new Date().toISOString(),
      },
    ]);
    setUntil(undefined);
  }

  const disabledReason = !polygon
    ? t(`${base}.needsOutline`)
    : full
      ? t(`${base}.full`, { count: BOUNDARY_PERIODS_MAX })
      : tooEarly
        ? t(`${base}.tooEarly`, { date: isoDate(latest!) })
        : null;

  return (
    <Disclosure
      title={t(`${base}.title`)}
      summary={
        periods.length > 0
          ? t(`${base}.summary`, { count: periods.length })
          : t(`${base}.none`)
      }
      contentClassName="space-y-2"
    >
      {periods.length > 0 && (
        <ul className="space-y-1 text-xs">
          {periods.map((p) => (
            <li key={p.until} className="flex items-center gap-2">
              <History className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                {t(`${base}.item`, {
                  date: isoDate(p.until),
                  area: num(p.areaSqm),
                })}
              </span>
              <HintButton
                variant="ghost"
                size="icon-xs"
                aria-label={t(`${base}.remove`, { date: isoDate(p.until) })}
                onClick={() =>
                  void save(periods.filter((x) => x.until !== p.until))
                }
              >
                <Trash2 />
              </HintButton>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor={`period-until-${d.id}`} className="text-xs">
            {t(`${base}.untilLabel`)}
          </Label>
          <DatePicker
            id={`period-until-${d.id}`}
            value={until}
            onChange={setUntil}
            max={today()}
            placeholder={t(`${base}.untilPlaceholder`)}
          />
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!until || disabledReason != null}
          onClick={() => void keep()}
        >
          {t(`${base}.keep`)}
        </Button>
      </div>
      {disabledReason && (until || !polygon || full) && (
        <p className="text-xs text-muted-foreground">{disabledReason}</p>
      )}
      <p className="text-xs leading-snug text-muted-foreground">
        {t(`${base}.hint`)}
      </p>
    </Disclosure>
  );
}
