/** Portfolio file import: issues, report and parsed rows. */
import { z } from "zod";
import { ImportColumnSchema } from "../import-fields";
import { DealershipInputSchema } from "./dealership";

// --- Import quality --------------------------------------------------------

export const ImportIssueSchema = z.object({
  row: z.number().int().positive(),
  message: z.string().min(1),
  field: z.string().optional(),
  severity: z.enum(["error", "warning"]),
});
export type ImportIssue = z.infer<typeof ImportIssueSchema>;

export const ImportReportSchema = z.object({
  format: z.enum(["csv", "tsv", "xlsx"]),
  totalRows: z.number().int().nonnegative(),
  importedRows: z.number().int().nonnegative(),
  skippedRows: z.number().int().nonnegative(),
  duplicateRows: z.number().int().nonnegative(),
  columnMapping: z.record(z.string(), z.string().nullable()),
  /**
   * Every column of the header row with a local type hint and the field it
   * feeds. Missing in reports from before manual column assignment.
   */
  columns: z.array(ImportColumnSchema).max(500).optional(),
  issues: z.array(ImportIssueSchema),
  warnings: z.array(z.string()),
  createdAt: z.string(),
});
export type ImportReport = z.infer<typeof ImportReportSchema>;

export const ImportResultSchema = z.object({
  rows: z.array(DealershipInputSchema),
  /** Source row of each entry in `rows` (1-based, the header is row 1). */
  rowNumbers: z.array(z.number().int().positive()).optional(),
  report: ImportReportSchema,
});
export type ImportResult = z.infer<typeof ImportResultSchema>;
