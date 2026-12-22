import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Check, Info } from "lucide-react";
import { countedNoVehicles, hasEalBasis } from "@shared/estimates";
import type { AnalyzedDealership } from "@shared/types";
import {
  dealershipHailZone,
  effectiveVehicleCount,
  isCountUnavailable,
} from "@shared/risk-math";
import { isHttpWebsiteUrl, websiteLabel } from "@shared/website";
import { Alert } from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { eur } from "@renderer/lib/format";
import { hailZoneColor, hailZoneTextColor } from "@renderer/lib/riskColor";

/** Vehicle count as shown on the map; "—" until something was counted. */
export function vehicleLabel(d: AnalyzedDealership, t: TFunction): string {
  if (!d.detection || isCountUnavailable(d.detection)) return "—";
  const count = effectiveVehicleCount(d.detection);
  return d.detection.model === "stub-area-heuristic" &&
    d.detection.manualVehicleCount == null
    ? `~${count} (${t("ui.estimated")})`
    : String(count);
}

/**
 * Text in place of the hail zone while there is none: "being analyzed"
 * only for a location that is, otherwise "not analyzed yet" (a stopped or
 * failed row is not in progress).
 */
export function noZoneText(analysing: boolean, t: TFunction): string {
  return analysing ? t("ui.analyzing") : t("map.locationsPanel.notAnalyzed");
}

/** A label and its value, one line. */
function Row({
  label,
  children,
}: Readonly<{ label: string; children: React.ReactNode }>): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-2 tabular-nums">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

/** Six-step hail zone bar; the site's zone is lit, the others are dimmed. */
function ZoneScale({ zone }: Readonly<{ zone: number }>): React.JSX.Element {
  return (
    <div className="hail-scale" aria-hidden>
      {[1, 2, 3, 4, 5, 6].map((z) => (
        <i
          key={z}
          className={z === zone ? "on" : undefined}
          style={{ background: hailZoneColor(z) }}
        />
      ))}
    </div>
  );
}

/**
 * The body of a location's map popup, rendered by React into the Leaflet
 * popup: the app's Badge, Alert and Button instead of hand-made HTML.
 */
export function MarkerPopup({
  dealership: d,
  analysing,
  onConfirmBoundary,
  onOpenDetails,
}: Readonly<{
  dealership: AnalyzedDealership;
  analysing: boolean;
  onConfirmBoundary: (id: string) => void;
  onOpenDetails: (id: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const zone = dealershipHailZone(d)?.zone;
  const eal =
    d.risk == null
      ? "—"
      : hasEalBasis(d)
        ? eur(d.risk.eal)
        : t(
            isCountUnavailable(d.detection)
              ? "dashboard.noEal.noImage.badge"
              : countedNoVehicles(d)
                ? "dashboard.noEal.zero.badge"
                : "dashboard.noEal.badge",
          );
  const needsConfirm =
    d.boundary?.source !== "synthetic" && d.boundary?.reviewRequired === true;
  const notices = [
    d.boundary?.source === "synthetic"
      ? t("ui.fallbackBoundaryReview")
      : needsConfirm
        ? t("ui.boundaryReviewNeeded")
        : null,
    d.detection?.model === "stub-area-heuristic"
      ? t("ui.vehicleCountEstimated")
      : null,
  ].filter((text): text is string => text != null);

  return (
    <div className="w-60 space-y-1 p-3 text-sm text-popover-foreground">
      {/* Room on the right for Leaflet's close button. */}
      <div className="mb-2 pr-7 font-semibold leading-snug">{d.name}</div>
      <Row label={t("ui.hailRisk")}>
        {zone != null ? (
          <Badge
            // Hail zone colours are data colours, as on the map.
            className="border-transparent"
            style={{
              background: hailZoneColor(zone),
              color: hailZoneTextColor(zone),
            }}
          >
            {t("dashboard.hailZoneLabel", { zone })}
          </Badge>
        ) : (
          <span>{noZoneText(analysing, t)}</span>
        )}
      </Row>
      {zone != null && <ZoneScale zone={zone} />}
      <Row label={t("dashboard.hailEal")}>
        <span>{eal}</span>
      </Row>
      <Row label={t("common.vehicles")}>
        <span>{vehicleLabel(d, t)}</span>
      </Row>
      {d.website && isHttpWebsiteUrl(d.website) && (
        <Row label={t("ui.website")}>
          {/* Opened via the main process' window-open handler (http/https only). */}
          <Button asChild variant="link" size="inline">
            <a
              href={d.website}
              target="_blank"
              rel="noreferrer"
              // Leaflet's unlayered `.leaflet-container a` colour would win
              // over the utility class.
              style={{ color: "var(--primary)" }}
            >
              <span className="truncate">{websiteLabel(d.website)}</span>
            </a>
          </Button>
        </Row>
      )}
      {notices.map((text) => (
        <Alert
          key={text}
          variant="warning"
          className="mt-2 gap-1.5 px-2 py-1.5 text-xs"
        >
          {text}
        </Alert>
      ))}
      <div className="flex flex-col gap-1.5 pt-2">
        {needsConfirm && (
          <Button
            type="button"
            size="xs"
            onClick={() => onConfirmBoundary(d.id)}
          >
            <Check />
            {t("ui.confirmBoundary")}
          </Button>
        )}
        <Button
          type="button"
          size="xs"
          variant={needsConfirm ? "outline" : "default"}
          onClick={() => onOpenDetails(d.id)}
        >
          <Info />
          {t("ui.viewDetails")}
        </Button>
      </div>
    </div>
  );
}
