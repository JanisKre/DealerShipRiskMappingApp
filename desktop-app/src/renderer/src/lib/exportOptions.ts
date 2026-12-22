import { useEffect, useState } from "react";

/**
 * Export option "Notes and history in report, Excel and portfolio file"
 * (settings, `exportIncludeNotes`). Off unless the user turns it on: notes
 * and review reasons are working material and leave the app only on request.
 */

export async function exportIncludesNotes(): Promise<boolean> {
  try {
    return (await window.api.getSettings()).exportIncludeNotes === true;
  } catch {
    return false;
  }
}

/** The option with a setter that stores it in the settings. */
export function useExportIncludesNotes(): [
  boolean,
  (value: boolean) => Promise<void>,
] {
  const [value, setValue] = useState(false);
  useEffect(() => {
    let alive = true;
    void exportIncludesNotes().then((v) => {
      if (alive) setValue(v);
    });
    return () => {
      alive = false;
    };
  }, []);
  async function update(next: boolean): Promise<void> {
    setValue(next);
    const saved = await window.api.setSettings({ exportIncludeNotes: next });
    setValue(saved.exportIncludeNotes === true);
  }
  return [value, update];
}
