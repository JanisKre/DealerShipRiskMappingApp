import type { TFunction } from "i18next";
import { localDay } from "@shared/event-notice";
import type { HailEventHit } from "@shared/hail-events";
import type { AnalyzedDealership } from "@shared/types";
import { num } from "./format";
import { replayClockLabel } from "./hailTime";

/**
 * The work list of a hail event as text to copy: per location the address,
 * contract number, local date and time, hail class and distance. It stays
 * on this computer; the facts for the AI draft are `noticeFacts`, which
 * carries neither address nor contract number.
 */
export function eventNoticeList(
  t: TFunction,
  event: {
    name: string;
    /** False for a footprint without times: no date is invented for it. */
    timed: boolean;
    hits: readonly HailEventHit[];
  },
  sites: ReadonlyMap<
    string,
    Pick<AnalyzedDealership, "name" | "address" | "contractId">
  >,
): string {
  const lines = event.hits.flatMap((hit) => {
    const site = sites.get(hit.id);
    if (!site) return [];
    const contract = site.contractId?.trim();
    const who = [
      site.name,
      site.address?.trim(),
      contract && t("eventNotice.contract", { id: contract }),
    ];
    const what = [
      event.timed &&
        `${localDay(hit.firstAt)} ${replayClockLabel(hit.firstAt)}`,
      t(`radarHail.class.${hit.hailClass}`),
      hit.distanceKm === 0
        ? t("radarHail.overSite")
        : t("radarHail.distance", { km: num(hit.distanceKm, 2) }),
    ];
    return [
      `- ${who.filter(Boolean).join(", ")}: ${what.filter(Boolean).join(", ")}`,
    ];
  });
  return [
    t("eventNotice.listHeading", { event: event.name, count: lines.length }),
    ...lines,
  ].join("\n");
}
