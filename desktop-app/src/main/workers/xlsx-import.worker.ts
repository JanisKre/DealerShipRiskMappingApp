import { readXlsxSheet } from "../services/io/csv.service";

/**
 * Reads an imported workbook in an Electron utilityProcess. A spreadsheet
 * is foreign input: a crafted file that makes exceljs loop, run out of
 * memory or crash takes down this process, not the main process with the
 * database and every open request. One file per process; the parent kills
 * it after the answer or a timeout.
 *
 *   → { type: 'read', data: Uint8Array, sheet?: string }
 *   ← { type: 'result', sheet: XlsxSheet | null } | { type: 'error', error }
 */
const port = process.parentPort;

port.on("message", (event: { data: unknown }) => {
  const data = event.data as {
    type?: unknown;
    data?: unknown;
    sheet?: unknown;
  } | null;
  if (data?.type !== "read" || !(data.data instanceof Uint8Array)) return;
  readXlsxSheet(
    Buffer.from(data.data),
    typeof data.sheet === "string" ? data.sheet : undefined,
  )
    .then((sheet) => port.postMessage({ type: "result", sheet }))
    .catch((err: unknown) =>
      port.postMessage({
        type: "error",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
});
