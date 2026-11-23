import { utilityProcess } from "electron";
import { join } from "node:path";
import type { ColumnOverrides } from "@shared/import-fields";
import type { ImportResult } from "@shared/types";
import { parseXlsxWithReport } from "./csv.service";

/**
 * XLSX import with the workbook read in its own process
 * (`xlsx-import.worker.ts`): the main process only turns the cell texts
 * into rows. A file that hangs the reader is stopped after
 * `XLSX_READ_TIMEOUT_MS`, one that needs more than `XLSX_WORKER_HEAP_MB` of
 * memory ends the worker.
 */

export const XLSX_READ_TIMEOUT_MS = 60_000;
export const XLSX_WORKER_HEAP_MB = 1024;

function readXlsxMatrixIsolated(xlsx: Buffer): Promise<string[][] | null> {
  return new Promise((resolve, reject) => {
    const proc = utilityProcess.fork(
      join(__dirname, "xlsx-import.worker.cjs"),
      [],
      {
        serviceName: "Spreadsheet import",
        execArgv: [`--max-old-space-size=${XLSX_WORKER_HEAP_MB}`],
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
          | { type: "result"; matrix: string[][] | null }
          | { type: "error"; error: string },
      ) => {
        if (msg.type === "result") finish(() => resolve(msg.matrix));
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
    proc.postMessage({ type: "read", data: new Uint8Array(xlsx) });
  });
}

export function parseXlsxIsolated(
  base64: string,
  overrides?: ColumnOverrides,
): Promise<ImportResult> {
  return parseXlsxWithReport(base64, overrides, readXlsxMatrixIsolated);
}
