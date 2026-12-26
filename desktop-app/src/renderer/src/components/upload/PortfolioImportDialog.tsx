import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { notify } from "@renderer/lib/notify";
import type { ImportResult } from "@shared/types";
import type { ColumnOverrides } from "@shared/import-fields";
import { Dialog, DialogContent } from "@renderer/components/ui/dialog";
import { useAppStore } from "@renderer/store/appStore";
import { decodeImportText } from "./decodeText";
import { isBrokenWorkbookError, looksLikeTable } from "./importMessages";
import { ImportForm, type PendingImport } from "./ImportForm";
import { recallColumns } from "./columnMemory";

/** File types the parser reads; anything else is refused with that list. */
const IMPORTABLE_FILE = /\.(csv|tsv|txt|xlsx)$/i;
/** One toast for the messages before the dialog opens (see `startImport`). */
const IMPORT_TOAST_ID = "portfolio-import";

/**
 * Reads a CSV/TSV with encoding detection (UTF-8, UTF-16, Windows-1252);
 * null for a binary file.
 */
async function csvSource(file: File): Promise<PendingImport["source"] | null> {
  const decoded = decodeImportText(await file.arrayBuffer());
  return decoded.ok
    ? { kind: "csv", content: decoded.text, encoding: decoded.encoding }
    : null;
}

function parseSource(
  source: PendingImport["source"],
  overrides?: ColumnOverrides,
  sheet?: string,
): Promise<ImportResult> {
  return source.kind === "xlsx"
    ? window.api.parseXlsx(source.base64, overrides, sheet)
    : window.api.parseCsv(source.content, overrides);
}

/**
 * Portfolio upload: parses the CSV/TSV/Excel file, then asks where the rows
 * go (a new portfolio named after the file, or the current one) and whether
 * they are existing or new business before analyzing them. Shared by the
 * start page and the location list.
 */
export function usePortfolioImport(onImported?: () => void): {
  startImport: (file: File) => Promise<void>;
  dialog: React.JSX.Element;
} {
  const { t } = useTranslation();
  const setImportReport = useAppStore((s) => s.setImportReport);
  const [pending, setPending] = useState<PendingImport | null>(null);
  // The import whose analysis is still running: reported once it is done.
  const watched = useRef<{
    sessionId: string | null;
    name: string;
    count: number;
  } | null>(null);

  useEffect(
    () =>
      useAppStore.subscribe((state, previous) => {
        const watch = watched.current;
        if (!watch || !previous.analyzing || state.analyzing) return;
        watched.current = null;
        // Canceled, or another portfolio opened meanwhile: nothing to report.
        if (
          previous.analysisCancelRequested ||
          state.analysisCancelRequested ||
          state.sessionId !== watch.sessionId
        )
          return;
        // Sites that failed (address not found, analysis error) are not
        // counted as analyzed: "2 of 4 analyzed", not "4 analyzed" (VB-8).
        const failed = Math.min(
          Object.keys(state.analysisErrors).length,
          watch.count,
        );
        if (failed === 0) {
          notify.success(
            t("portfolioImport.analysisDone", {
              count: watch.count,
              name: watch.name,
            }),
          );
          return;
        }
        notify.warning(
          t("portfolioImport.analysisDonePartial", {
            count: watch.count,
            analyzed: watch.count - failed,
            name: watch.name,
          }),
          {
            description: t("portfolioImport.analysisFailedSome", {
              count: failed,
            }),
          },
        );
      }),
    [t],
  );

  async function startImport(file: File): Promise<void> {
    // Each cause gets its own sentence: an empty file, a file type the
    // parser does not read, a file without location rows (IMP-04). They
    // share one toast id: a second attempt replaces the first message, and
    // opening the dialog removes it, so no stale message covers the
    // dialog's own (inline) reasons (R-SHELL-05).
    const id = IMPORT_TOAST_ID;
    if (!IMPORTABLE_FILE.test(file.name)) {
      notify.error(t("portfolioImport.unsupportedType"), {
        id,
        description: t("portfolioImport.supportedTypes"),
      });
      return;
    }
    if (file.size === 0) {
      notify.error(t("portfolioImport.emptyFile"), { id });
      return;
    }
    try {
      const isXlsx = /\.xlsx$/i.test(file.name);
      const source: PendingImport["source"] | null = isXlsx
        ? {
            kind: "xlsx",
            base64: arrayBufferToBase64(await file.arrayBuffer()),
          }
        : await csvSource(file);
      if (!source) {
        notify.error(t("portfolioImport.notText"), {
          id,
          description: t("portfolioImport.supportedTypes"),
        });
        return;
      }
      if (source.kind === "csv" && source.content.trim() === "") {
        notify.error(t("portfolioImport.emptyFile"), { id });
        return;
      }
      // Plain text without any column separator (a note saved as .txt):
      // not a table, so said as such before the parser reports "no rows"
      // (R-SHELL-06).
      if (source.kind === "csv" && !looksLikeTable(source.content)) {
        notify.error(t("portfolioImport.notTable"), {
          id,
          description: t("portfolioImport.supportedTypes"),
        });
        return;
      }
      const plain = await parseSource(source);
      // The same broker's file as before: its columns are assigned already.
      // Shown in the dialog and changeable there; a layout that no longer
      // reads falls back to the detection.
      const known = recallColumns(plain.report.columns ?? []);
      const again = known
        ? await parseSource(source, known, plain.report.sheet?.name).catch(
            () => null,
          )
        : null;
      const recalled = again != null && again.rows.length > 0;
      const result = recalled ? again : plain;
      if (result.rows.length === 0) {
        setImportReport(result.report);
        if (result.report.totalRows === 0)
          notify.warning(t("portfolioImport.noRows"), {
            id,
            description: t("portfolioImport.noRowsHint"),
          });
        else
          notify.warning(
            t("portfolioImport.allRowsSkipped", {
              count: result.report.totalRows,
            }),
            { id, description: t("portfolioImport.allRowsSkippedHint") },
          );
        return;
      }
      notify.dismiss(id);
      setPending({
        fileName: file.name,
        result,
        source,
        overrides: recalled && known ? known : {},
        recalled,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // The technical reason stays available, below a plain explanation;
      // a file that is no workbook gets just that sentence (UW-17).
      if (isBrokenWorkbookError(message))
        notify.error(t("portfolioImport.notExcel"), { id });
      else
        notify.error(t("portfolioImport.parseFailedTitle"), {
          id,
          description: `${t("portfolioImport.parseFailedHint")} ${t("portfolioImport.parseFailed", { error: message })}`,
        });
    }
  }

  /**
   * Parses the file again with the assigned columns or another sheet; edits
   * in the preview start over.
   */
  async function remap(
    overrides: ColumnOverrides,
    sheet = pending?.result.report.sheet?.name,
  ): Promise<void> {
    if (!pending) return;
    try {
      const result = await parseSource(pending.source, overrides, sheet);
      setPending({ ...pending, result, overrides, recalled: false });
    } catch (error) {
      notify.error(t("portfolioImport.parseFailedTitle"), { cause: error });
    }
  }

  const dialog = (
    <Dialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) setPending(null);
      }}
    >
      {/* The body scrolls; header and footer (the import button) stay in
          view at any window height. */}
      <DialogContent
        className="flex max-h-[90vh] max-w-3xl flex-col overflow-hidden"
        onEscapeKeyDown={keepOpenWhileEditing}
      >
        {pending && (
          <ImportForm
            key={JSON.stringify([
              pending.overrides,
              pending.result.report.sheet?.name,
            ])}
            pending={pending}
            onRemap={(overrides) => remap(overrides)}
            // Another sheet has its own columns: assignments start over.
            onSheet={(sheet) => remap({}, sheet)}
            onClose={() => setPending(null)}
            onDone={(imported) => {
              setPending(null);
              watched.current = imported;
              onImported?.();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );

  return { startImport, dialog };
}

/**
 * Escape inside an inline row edit cancels that edit, not the whole import.
 * Radix listens for Escape on the document in the capture phase, so the
 * input's own `stopPropagation` comes too late; the dialog has to opt out.
 */
function keepOpenWhileEditing(event: KeyboardEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest("[data-inline-edit]")) event.preventDefault();
}

/** ArrayBuffer -> base64 (for XLSX transport over IPC). */
function arrayBufferToBase64(buf: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
