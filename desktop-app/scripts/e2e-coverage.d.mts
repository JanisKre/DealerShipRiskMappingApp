// Types for the parts of the plain Node script that tests import.

/** Source lines that ran, per file (`src/…`). */
export type RecordedLines = Record<string, number[]>;

export interface FileLines {
  name: string;
  lines: number;
  unit: number;
  all: number;
}

export const MIN_LINES: number;

export function bundleOf(url: string, out: string): string | null;

export function combineLines(
  lcov: string,
  recorded: RecordedLines[],
  base?: string,
): FileLines[];

export function report(files: FileLines[]): string;
