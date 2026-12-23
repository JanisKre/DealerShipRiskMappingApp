import { utilityProcess } from "electron";
import { join } from "node:path";
import type { ColumnOverrides } from "@shared/import-fields";
import type { ImportResult } from "@shared/types";
import { workerHeapArgs } from "../core/worker-heap";
import { parseXlsxWithReport, type XlsxSheet } from "./csv.service";

/**
 * XLSX import with the workbook read in its own process
 * (`xlsx-import.worker.ts`): the main process only turns the cell texts
 * into rows. A file that hangs the reader is stopped after
 * `XLSX_READ_TIMEOUT_MS`, one that needs more than `XLSX_WORKER_HEAP_MB` of
 * heap ends the worker. What the archive unpacks to is limited where it is
 * read (zip.ts), since buffers do not count towards the heap.
 */

export const XLSX_READ_TIMEOUT_MS = 60_000;
export const XLSX_WORKER_HEAP_MB = 1024;

function readXlsxSheetIsolated(
  xlsx: Buffer,
  sheet?: string,
): Promise<XlsxSheet | null> {
  return new Promise((resolve, reject) => {
    const proc = utilityProcess.fork(
      join(__dirname, "xlsx-import.worker.cjs"),
      [],
      {
        serviceName: "Spreadsheet import",
        execArgv: workerHeapArgs(XLSX_WORKER_HEAP_MB),
      },
    );
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      proc.kill();
      fn();
    };
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(new Error("Reading the workbook took too long; stopped.")),
        ),
      XLSX_READ_TIMEOUT_MS,
    );
    proc.on(
      "message",
      (
        msg:
          | { type: "result"; sheet: XlsxSheet | null }
          | { type: "error"; error: string },
      ) => {
        if (msg.type === "result") finish(() => resolve(msg.sheet));
        else finish(() => reject(new Error(msg.error)));
      },
    );
    proc.on("exit", (code) =>
      finish(() =>
        reject(
          new Error(`The workbook could not be read (reader exited, ${code}).`),
        ),
      ),
    );
    proc.postMessage({ type: "read", data: new Uint8Array(xlsx), sheet });
  });
}

export function parseXlsxIsolated(
  base64: string,
  overrides?: ColumnOverrides,
  sheet?: string,
): Promise<ImportResult> {
  return parseXlsxWithReport(base64, overrides, readXlsxSheetIsolated, sheet);
}
