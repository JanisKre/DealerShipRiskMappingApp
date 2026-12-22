import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { notify } from "@renderer/lib/notify";
import { Copy, Mail } from "lucide-react";
import type { HailEventHit } from "@shared/hail-events";
import { noticeFacts, noticeSites } from "@shared/event-notice";
import type { AnalyzedDealership } from "@shared/types";
import { eventNoticeList } from "@renderer/lib/eventNoticeList";
import { AiExplanation } from "@renderer/components/ai/AiExplanation";
import { Button } from "@renderer/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@renderer/components/ui/popover";

/**
 * Event watch: the locations a real hail event reached, as a list to copy
 * and, with an AI provider, as a drafted message to the dealerships. The
 * app sends nothing. Radar shows where hail was likely, not damage, and the
 * stress-test loss is left out of both texts. The copied list carries the
 * address and contract number; the facts for the AI never do.
 */
export function EventNotice({
  eventName,
  timed,
  hits,
  radiusKm,
  dealerships,
}: Readonly<{
  eventName: string;
  /** False for a footprint without times. */
  timed: boolean;
  hits: readonly HailEventHit[];
  radiusKm: number;
  dealerships: ReadonlyMap<string, AnalyzedDealership>;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const sites = useMemo(
    () =>
      noticeSites(
        hits,
        new Map([...dealerships.values()].map((d) => [d.id, d.name])),
      ),
    [hits, dealerships],
  );
  if (sites.length === 0) return null;

  const list = eventNoticeList(
    t,
    { name: eventName, timed, hits },
    dealerships,
  );

  // A popover from a small button: the card must not grow over the map's
  // drag handle.
  return (
    <Popover>
      {/* HintButton's look; its tooltip wraps the popover trigger here. */}
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={t("eventNotice.title")}
            >
              <Mail />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{t("eventNotice.title")}</TooltipContent>
      </Tooltip>
      <PopoverContent className="w-80 space-y-2 text-sm">
        <p className="font-semibold">{t("eventNotice.title")}</p>
        <p className="text-muted-foreground">{t("eventNotice.description")}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void notify.copy(list, t("eventNotice.copied"))}
        >
          <Copy /> {t("eventNotice.copyList")}
        </Button>
        <AiExplanation
          topic="eventNotice"
          facts={noticeFacts(eventName, sites, radiusKm)}
          label={t("eventNotice.draft")}
        />
      </PopoverContent>
    </Popover>
  );
}
