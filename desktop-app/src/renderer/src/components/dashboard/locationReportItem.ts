import type { TFunction } from "i18next";
import type { AnalyzedDealership, RiskParameters } from "@shared/types";
import { buildAttention } from "./detail/attention";
import { localizedRiskText } from "./detail/SourcesSections";

/**
 * What the renderer adds to a site report: the open review points and the
 * sources and limitations in the UI language. Shared by the single report
 * in the detail dialog and the batch export of the location list.
 */

/**
 * The report's sources and limitations: the same lines the main process
 * would print (`evidenceLines` in location-report.service.ts), each kept as
 * source, method and fallback so the parts can be translated.
 */
export function reportSourceLines(
  d: AnalyzedDealership,
): Array<{ source?: string; text: string; fallback?: boolean }> {
  const records = [
    ...(d.risk?.evidence ?? []),
    ...(d.boundary?.evidence ? [d.boundary.evidence] : []),
    ...(d.detection?.evidence ? [d.detection.evidence] : []),
  ];
  const lines: Array<{ source?: string; text: string; fallback?: boolean }> =
    [];
  const seen = new Set<string>();
  const add = (line: {
    source?: string;
    text: string;
    fallback?: boolean;
  }): void => {
    const key = `${line.source ?? ""}|${line.text}`;
    if (seen.has(key)) return;
    seen.add(key);
    lines.push(line);
  };
  for (const e of records)
    add({ source: e.source, text: e.method, fallback: e.fallbackUsed });
  for (const reason of d.boundary?.quality?.reasons ?? [])
    add({ text: reason });
  for (const limitation of [
    ...records.flatMap((e) => e.limitations),
    ...(d.risk?.limitations ?? []),
  ])
    add({ text: limitation });
  return lines.slice(0, 16);
}

export function localizedReportLine(
  t: TFunction,
  line: { source?: string; text: string; fallback?: boolean },
): string {
  const text = localizedRiskText(t, line.text);
  const body = line.source
    ? `${localizedRiskText(t, line.source)}: ${text}`
    : text;
  return line.fallback
    ? `${body}${t("dashboard.detailDialog.evidenceFallbackSuffix")}`
    : body;
}

/** The renderer part of one site report request. */
export function locationReportItem(
  t: TFunction,
  d: AnalyzedDealership,
  dealerships: AnalyzedDealership[],
  parameters: RiskParameters,
): {
  dealership: AnalyzedDealership;
  reviewNotes: string[];
  sourceLines: string[];
} {
  const noop = (): void => undefined;
  return {
    dealership: d,
    reviewNotes: buildAttention(t, d, dealerships, parameters, noop, noop)
      .map((item) => item.title.slice(0, 300))
      .slice(0, 12),
    sourceLines: reportSourceLines(d).map((line) =>
      localizedReportLine(t, line).slice(0, 600),
    ),
  };
}
