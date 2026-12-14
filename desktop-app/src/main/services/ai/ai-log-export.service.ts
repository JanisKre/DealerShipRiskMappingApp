import { app, dialog, type BrowserWindow } from "electron";
import { writeFile } from "node:fs/promises";
import type { AiLogDetail } from "@shared/ai-log";
import { allAiLogEntries } from "../../db/ai-log.repo";

export type AiLogExportFormat = "json" | "csv";

/** File name of an exported record book, e.g. `ai-record-book-2026-11-15.json`. */
export function aiLogFileName(
  now: Date,
  format: AiLogExportFormat = "json",
): string {
  return `ai-record-book-${now.toISOString().slice(0, 10)}.${format}`;
}

/**
 * Columns of the CSV export, in order: every field of an entry. Request and
 * answer texts come last because they are long.
 */
export const AI_LOG_CSV_COLUMNS = [
  "id",
  "kind",
  "at",
  "feature",
  "provider",
  "model",
  "resolvedModel",
  "endpointHost",
  "local",
  "status",
  "durationMs",
  "requestChars",
  "responseChars",
  "imageCount",
  "inputTokens",
  "outputTokens",
  "cachedInputTokens",
  "promptId",
  "promptHash",
  "siteId",
  "error",
  "request",
  "response",
] as const satisfies ReadonlyArray<keyof AiLogDetail>;

/**
 * One CSV cell. A cell that starts like a formula would be run by Excel or
 * LibreOffice on opening (CSV injection): a leading apostrophe keeps it
 * text. Quotes, separators and line breaks are quoted.
 */
function csvCell(value: unknown): string {
  if (value == null) return "";
  const raw = String(value);
  const text = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * The record book as CSV for a spreadsheet: one row per entry, every field
 * as its own column, semicolon-separated with a byte order mark so Excel
 * opens it with umlauts intact in German and French locales.
 */
export function aiLogCsv(entries: readonly AiLogDetail[]): string {
  const lines = [
    AI_LOG_CSV_COLUMNS.join(";"),
    ...entries.map((entry) =>
      AI_LOG_CSV_COLUMNS.map((column) => csvCell(entry[column])).join(";"),
    ),
  ];
  // Byte-order mark, so spreadsheet programs read the file as UTF-8.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** The record book as the JSON document of the export. */
export function aiLogJson(
  entries: readonly AiLogDetail[],
  now: Date,
  appVersion: string,
): string {
  return JSON.stringify(
    {
      kind: "dealership-risk-mapping/ai-record-book",
      exportedAt: now.toISOString(),
      appVersion,
      note: "Requests this installation sent to AI providers. Texts longer than the stored limit are cut and marked; images are counted, not stored.",
      entries,
    },
    null,
    2,
  );
}

/**
 * Asks for a target file and writes the AI record book there, as JSON or
 * as CSV. The file holds the stored requests and answers, so it can contain
 * portfolio data: it is written only where the user chooses and never sent
 * anywhere.
 */
export async function exportAiLog(
  win: BrowserWindow | null,
  format: AiLogExportFormat = "json",
): Promise<string | null> {
  const now = new Date();
  const options = {
    title: "Export AI record book",
    defaultPath: aiLogFileName(now, format),
    filters:
      format === "csv"
        ? [{ name: "CSV", extensions: ["csv"] }]
        : [{ name: "JSON", extensions: ["json"] }],
  };
  const { canceled, filePath } = win
    ? await dialog.showSaveDialog(win, options)
    : await dialog.showSaveDialog(options);
  if (canceled || !filePath) return null;
  const entries = allAiLogEntries();
  await writeFile(
    filePath,
    format === "csv"
      ? aiLogCsv(entries)
      : aiLogJson(entries, now, app.getVersion()),
    "utf8",
  );
  return filePath;
}
