import { useTranslation } from "react-i18next";
import { Badge } from "@renderer/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { hailZoneColor, hailZoneTextColor } from "@renderer/lib/riskColor";

/**
 * Hail zone as a traffic-light badge ("Zone 3"); "≈" marks a zone estimated
 * from weather data. Used everywhere a zone is shown so the format and the
 * text contrast stay the same across tiles, tables and the detail dialog.
 * The meaning of "≈" is in a tooltip and, for screen readers, in hidden text.
 */
export function HailZoneBadge({
  zone,
  estimated = false,
}: Readonly<{ zone: number; estimated?: boolean }>): React.JSX.Element {
  const { t } = useTranslation();
  const label = estimated
    ? t("dashboard.hailZoneEstimated")
    : t("dashboard.hailZoneLabel", { zone });
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <Badge
          className="shrink-0 whitespace-nowrap"
          style={{
            backgroundColor: hailZoneColor(zone),
            color: hailZoneTextColor(zone),
          }}
        >
          {t("dashboard.zoneShort", { zone: `${estimated ? "≈" : ""}${zone}` })}
          {estimated && <span className="sr-only"> ({label})</span>}
        </Badge>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
