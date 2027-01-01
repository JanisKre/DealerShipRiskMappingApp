import type { TFunction } from "i18next";
import {
  IMAGERY_FULL_COVERAGE,
  type ImageryCandidate,
  type ImagerySelection,
} from "@shared/imagery-sources";
import { provenanceText } from "@shared/provenance-text";
import { isAreaEstimatedDetection, isImageMissing } from "@shared/risk-math";
import type { DetectionResult } from "@shared/types";
import { exportLocale, pct } from "./format";

/** "medium" is unambiguous in every UI language (no 02/04 vs 04/02). */
export function formatImageryDate(iso: string, language: string): string {
  return new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

/** Ground resolution with a non-breaking space before the unit. */
export function formatMeters(value: number, language: string): string {
  return `${new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(value)}\u00a0m`;
}

/** One-line summary of an imagery version: capture date · resolution · collection. */
export function imageryCandidateSummary(
  c: ImageryCandidate,
  t: TFunction,
  language: string,
): string {
  const parts = [
    c.capturedAt
      ? formatImageryDate(c.capturedAt, language)
      : t("map.legend.imageryUnknown"),
  ];
  if (c.resolutionM != null) parts.push(formatMeters(c.resolutionM, language));
  if (c.esri?.collection) parts.push(c.esri.collection);
  return parts.join(" · ");
}

/**
 * Where an image comes from, in words that do not repeat the summary: an
 * archived Esri image by its version date ("Esri-Version vom 16.03.2022"),
 * the live Esri basemap by name, anything else by its label. The stored
 * labels ("Esri Wayback 2022-03-16 (Dresden2020)") carry an ISO date and the
 * collection the summary already names.
 */
export function imagerySourceName(
  c: ImageryCandidate,
  t: TFunction,
  language: string,
): string {
  if (c.kind === "esri-wayback" && c.wayback) {
    return t("map.layerPanel.imageryVersionPublished", {
      date: formatImageryDate(c.wayback.publishedAt.slice(0, 10), language),
    });
  }
  if (c.kind === "esri") return "Esri World Imagery";
  return c.label;
}

/**
 * An image's name where it stands alone (legend, count note): the archived
 * Esri image as "Dresden2020 · Esri-Version vom 16.03.2022", others by
 * their label.
 */
export function imageryDisplayName(
  c: ImageryCandidate,
  t: TFunction,
  language: string,
): string {
  if (c.kind !== "esri-wayback" || !c.wayback) return c.label;
  return [c.esri?.collection, imagerySourceName(c, t, language)]
    .filter(Boolean)
    .join(" · ");
}

/** Summary plus source: "07.04.2024 · 0,2 m · DOP20 Sachsen". */
export function imageryFullSummary(
  c: ImageryCandidate,
  t: TFunction,
  language: string,
): string {
  return `${imageryCandidateSummary(c, t, language)} · ${imagerySourceName(c, t, language)}`;
}

/**
 * One sentence per source that was tried before the shown one and had no
 * (or too little) image here. A source that was then reached through its
 * second endpoint is left out: its image is the one shown.
 */
export function imageryGapLines(
  selection: ImagerySelection,
  t: TFunction,
  language: string,
  /** The map says what is shown, a count what it was made on. */
  about: "shown" | "counted",
): string[] {
  const { chosen, unavailable = [] } = selection;
  const byId = new Map<string, { label: string; partial: boolean }>();
  for (const { id, label, gap } of unavailable) {
    if (id === chosen.id || label === chosen.label) continue;
    const partial = gap === "partial" || byId.get(id)?.partial === true;
    byId.set(id, { label, partial });
  }
  const shown = imageryDisplayName(chosen, t, language);
  return [...byId.values()].map(({ label, partial }) => {
    const values = { name: label, shown };
    if (about === "counted")
      return partial
        ? t("dashboard.detailDialog.imageryCountedPartial", values)
        : t("dashboard.detailDialog.imageryCountedGap", values);
    return partial
      ? t("map.legend.imagerySourcePartial", values)
      : t("map.legend.imagerySourceGap", values);
  });
}

/**
 * Why a count made by the detector is likely too low: an image too coarse for
 * it, or one that covers only part of the place. Empty for a count by hand
 * and for an area estimate, which do not depend on the image.
 */
export function lowCountReasons(
  detection: DetectionResult | undefined,
  t: TFunction,
): string[] {
  if (
    !detection ||
    isImageMissing(detection) ||
    isAreaEstimatedDetection(detection) ||
    detection.manualVehicleCount != null
  )
    return [];
  // Stored with the count, so it reads as in the reports.
  const coarse = detection.evidence?.limitations?.find((l) =>
    l.startsWith("Imagery resolution "),
  );
  const coverage = detection.imagery?.coverage;
  return [
    ...(coarse ? [`${provenanceText(coarse, exportLocale())}.`] : []),
    ...(coverage != null && coverage < IMAGERY_FULL_COVERAGE
      ? [
          t("dashboard.detailDialog.imageryIncomplete", {
            // Rounded down, so 94.9 % does not read as the 95 % that would
            // be enough.
            share: pct(Math.floor(coverage * 100) / 100),
          }),
        ]
      : []),
  ];
}
