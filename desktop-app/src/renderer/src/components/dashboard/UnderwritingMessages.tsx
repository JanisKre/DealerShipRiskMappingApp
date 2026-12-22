import type { AnalyzedDealership } from "@shared/types";
import {
  computeAccumulationClusters,
  dealershipHailZone,
  estimateHailZoneFromScore,
  groupSummary,
  productLimitBreach,
  reinsuranceVerdict,
} from "@shared/risk-math";
import {
  marginalAccumulation,
  zoneCapacities,
  type CapacityStatus,
} from "@shared/capacity";
import { isDeclined } from "@shared/review-scope";
import { useAppStore } from "@renderer/store/appStore";
import { eur, num, pct } from "@renderer/lib/format";
import {
  AlertTriangle,
  Info,
  ShieldAlert,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  type NoticeTone,
} from "@renderer/components/ui/alert";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { RiskParameters } from "@shared/types";

type Severity = "info" | "ok" | "warning" | "danger";

interface UwMessage {
  severity: Severity;
  title: string;
  detail: string;
}

/** Notice tone and icon per severity: the app's one notice (`Alert`). */
const SEVERITY_STYLE: Record<Severity, { tone: NoticeTone; icon: LucideIcon }> =
  {
    info: { tone: "info", icon: Info },
    ok: { tone: "success", icon: ShieldCheck },
    warning: { tone: "warning", icon: AlertTriangle },
    danger: { tone: "destructive", icon: ShieldAlert },
  };

/** Hail risk message from the subject's hail score. */
function hailMessage(
  t: TFunction,
  subject: AnalyzedDealership,
): UwMessage | null {
  const hail = subject.risk?.perils.find((p) => p.peril === "hail")?.score;
  const zone = dealershipHailZone(subject)?.zone;
  if (hail == null || zone == null) return null;
  if (hail >= 60) {
    return {
      severity: "danger",
      title: t("underwriting.hail.highTitle"),
      detail: t("underwriting.hail.highDetail", { zone }),
    };
  }
  if (hail < 25) {
    return {
      severity: "ok",
      title: t("underwriting.hail.lowTitle"),
      detail: t("underwriting.hail.lowDetail", { zone }),
    };
  }
  return {
    severity: "info",
    title: t("underwriting.hail.mediumTitle"),
    detail: t("underwriting.hail.mediumDetail", { zone }),
  };
}

/** Product limit/coverage cap message; null when uncritical or without a limit. */
function limitMessage(
  t: TFunction,
  subject: AnalyzedDealership,
  parameters: RiskParameters,
): UwMessage | null {
  const limit = productLimitBreach(subject, parameters);
  if (limit.severity === "breach") {
    return {
      severity: "danger",
      title: t("underwriting.limit.breachTitle"),
      detail: t("underwriting.limit.breachDetail", {
        exposure: eur(limit.exposureEur),
        limit: eur(limit.limitEur ?? 0),
        loss: eur(limit.midEventLossEur),
        pct: pct(parameters.scenarioDamageMedium),
      }),
    };
  }
  if (limit.severity === "warning") {
    return {
      severity: "warning",
      title: t("underwriting.limit.warningTitle"),
      detail: t("underwriting.limit.warningDetail", {
        exposure: eur(limit.exposureEur),
        limit: eur(limit.limitEur ?? 0),
        loss: eur(limit.midEventLossEur),
        pct: pct(parameters.scenarioDamageMedium),
      }),
    };
  }
  return null;
}

/**
 * Accumulation message. One definition, the one of the dashboard and the map:
 * locations chained through neighbors within the radius, new business
 * included. Above the reinsurance threshold the notice asks for a check; it is
 * a screening hint, not a reinsurance decision.
 */
function accumulationMessage(
  t: TFunction,
  subject: AnalyzedDealership,
  all: AnalyzedDealership[],
  parameters: RiskParameters,
): UwMessage {
  const radius = parameters.accumulationRadiusKm;
  // A declined site is in no accumulation (shared/review-scope.ts): say so
  // instead of "no accumulation nearby".
  if (isDeclined(subject)) {
    return {
      severity: "ok",
      title: t("underwriting.accumulation.declinedTitle"),
      detail: t("underwriting.accumulation.declinedDetail"),
    };
  }
  const located = [
    subject,
    ...all.filter(
      (d) =>
        d.id !== subject.id && Number.isFinite(d.lat) && Number.isFinite(d.lon),
    ),
  ];
  const cluster = computeAccumulationClusters(located, radius, parameters).find(
    (c) => c.memberIds.includes(subject.id),
  );
  if (!cluster || cluster.count < 2) {
    return {
      severity: "ok",
      title: t("underwriting.accumulation.noneTitle"),
      detail: t("underwriting.accumulation.noneDetail", {
        radius,
      }),
    };
  }
  // A threshold of 0 counts as not set, as in the portfolio alerts.
  const { reinsure } = reinsuranceVerdict(
    cluster.totalExposureEur,
    parameters.accumulationReinsureThresholdEur,
  );
  return {
    severity: reinsure ? "danger" : "warning",
    title: reinsure
      ? t("underwriting.accumulation.highTitle")
      : t("underwriting.accumulation.nearbyTitle"),
    detail: t("underwriting.accumulation.detail", {
      count: cluster.count,
      radius,
      exposure: eur(cluster.totalExposureEur),
      reinsureText: reinsure
        ? t("underwriting.reinsure.yes", {
            threshold: eur(parameters.accumulationReinsureThresholdEur),
          })
        : t("underwriting.reinsure.no", {
            threshold: eur(parameters.accumulationReinsureThresholdEur),
          }),
    }),
  };
}

const CAPACITY_SEVERITY: Record<CapacityStatus, Severity> = {
  free: "ok",
  partial: "warning",
  exhausted: "danger",
};

/**
 * Capacity message: how much of the capacity per accumulation the chain of
 * neighbours uses with and without the subject, and the subject's hail zone
 * against its zone capacity when one is set. Left out for a site that stands
 * alone, uses less than half of the capacity and has no zone capacity.
 */
function capacityMessage(
  t: TFunction,
  subject: AnalyzedDealership,
  all: AnalyzedDealership[],
  parameters: RiskParameters,
): UwMessage | null {
  // Declined: uses no capacity; the accumulation message says why.
  if (!subject.risk || isDeclined(subject)) return null;
  const m = marginalAccumulation(subject, all, parameters);
  const zone = dealershipHailZone(subject)?.zone;
  const others = all.filter((d) => d.id !== subject.id);
  const zoneRow = zone
    ? zoneCapacities([subject, ...others], parameters)[zone - 1]
    : undefined;
  const zoneUse = zoneRow?.use ?? null;
  if (!m && !zoneUse) return null;
  if (m && m.count < 2 && m.status === "free" && !zoneUse) return null;

  const parts: string[] = [];
  if (m && m.count >= 2) {
    parts.push(
      t("underwriting.capacity.detail", {
        sites: m.count,
        radius: parameters.accumulationRadiusKm,
        with: eur(m.withEur),
        capacity: eur(m.capacityEur),
        shareWith: pct(m.utilisationWith),
        without: eur(m.withoutEur),
        shareWithout: pct(m.utilisationWithout),
        added: eur(m.addedEur),
      }),
      m.shareOfRemaining == null
        ? t("underwriting.capacity.noRemainder")
        : t("underwriting.capacity.shareOfRemainder", {
            share: pct(m.shareOfRemaining),
            remaining: eur(m.remainingWithoutEur),
          }),
    );
    if (m.joins >= 2)
      parts.push(t("underwriting.capacity.bridge", { joins: m.joins }));
  } else if (m) {
    parts.push(
      t("underwriting.capacity.alone", {
        radius: parameters.accumulationRadiusKm,
        with: eur(m.withEur),
        capacity: eur(m.capacityEur),
        shareWith: pct(m.utilisationWith),
      }),
    );
  }
  if (zoneUse && zone) {
    parts.push(
      t("underwriting.capacity.zone", {
        zone,
        used: eur(zoneUse.usedEur),
        capacity: eur(zoneUse.capacityEur),
        share: pct(zoneUse.utilisation),
        subject: eur(subject.risk.exposureEur ?? 0),
      }),
    );
  }

  const worst: CapacityStatus =
    m?.status === "exhausted" || zoneUse?.status === "exhausted"
      ? "exhausted"
      : m?.status === "partial" || zoneUse?.status === "partial"
        ? "partial"
        : "free";
  return {
    severity: CAPACITY_SEVERITY[worst],
    title: t(`underwriting.capacity.title.${worst}`),
    detail: parts.join(" "),
  };
}

/** Group-wide view across all locations of the network; null without a group. */
function groupMessage(
  t: TFunction,
  subject: AnalyzedDealership,
  all: AnalyzedDealership[],
  parameters: RiskParameters,
): UwMessage | null {
  const group = groupSummary(subject, all, parameters);
  if (!group || group.memberCount < 2) return null;
  const breachNote =
    group.productLimitBreaches > 0
      ? t("underwriting.group.breachNote", {
          count: group.productLimitBreaches,
        })
      : "";
  const declinedNote =
    group.declinedCount > 0
      ? ` ${t("dashboard.accumulations.declinedNotCounted", { count: group.declinedCount })}`
      : "";
  return {
    severity: group.reinsure ? "danger" : "info",
    title: t("underwriting.group.title", {
      group: group.group,
      count: group.memberCount,
    }),
    detail: `${t("underwriting.group.detail", {
      insured: group.insuredCount,
      total: group.memberCount,
      exposure: eur(group.totalExposureEur),
      vehicles: num(group.totalVehicles),
      maxZone: estimateHailZoneFromScore(group.maxHailScore),
      breachNote,
      reinsureWord: group.reinsure
        ? t("underwriting.reinsure.yesWord")
        : t("underwriting.reinsure.noWord"),
    })}${declinedNote}`,
  };
}

/**
 * Computes the underwriting system messages for a subject: hail risk,
 * product limit/coverage cap, accumulation (chained neighbors within the
 * radius), the capacity per accumulation and hail zone, and — for group
 * dealerships — the overall view across all locations of the network.
 */
export function buildUnderwritingMessages(
  t: TFunction,
  subject: AnalyzedDealership,
  all: AnalyzedDealership[],
  parameters: RiskParameters,
): UwMessage[] {
  return [
    hailMessage(t, subject),
    limitMessage(t, subject, parameters),
    accumulationMessage(t, subject, all, parameters),
    capacityMessage(t, subject, all, parameters),
    groupMessage(t, subject, all, parameters),
  ].filter((m): m is UwMessage => m !== null);
}

/**
 * Renders the underwriting system messages for a subject. Reads the full
 * portfolio from the store for the neighborhood analysis.
 */
export function UnderwritingMessages({
  d,
}: {
  d: AnalyzedDealership;
}): React.JSX.Element | null {
  const { t } = useTranslation();
  const dealerships = useAppStore((s) => s.dealerships);
  const parameters = useAppStore((s) => s.parameters);
  const messages = buildUnderwritingMessages(t, d, dealerships, parameters);
  if (messages.length === 0) return null;

  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">
        {t("underwriting.systemMessages")}
      </h4>
      {messages.map((m, i) => {
        const style = SEVERITY_STYLE[m.severity];
        return (
          <Alert key={i} variant={style.tone} icon={style.icon}>
            <AlertTitle>{m.title}</AlertTitle>
            <AlertDescription>{m.detail}</AlertDescription>
          </Alert>
        );
      })}
      <p className="text-xs text-muted-foreground">
        {t("underwriting.screeningNote")}
      </p>
    </div>
  );
}
