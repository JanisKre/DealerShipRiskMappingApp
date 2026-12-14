import { useEffect, useState } from "react";
import { EDITOR_SHORT_NAME_MAX_LENGTH } from "@shared/constants";

/**
 * The underwriter's short name ("Kürzel") for the change history and the
 * review decision. The app is single-user and has no identity, so this is
 * free text from the settings, cached here so the store can stamp history
 * entries synchronously.
 */

let current: string | undefined;
let loaded: Promise<string | undefined> | null = null;
const listeners = new Set<(value: string | undefined) => void>();

function normalize(value: string | undefined): string | undefined {
  const trimmed = value?.trim().slice(0, EDITOR_SHORT_NAME_MAX_LENGTH);
  return trimmed ? trimmed : undefined;
}

/** The short name history entries are stamped with, if one is set. */
export function currentEditor(): string | undefined {
  return current;
}

/**
 * Reads the short name from the settings once (later calls share it). Later
 * calls resolve to the current value, not the one first read: the name may
 * have been changed in the settings since.
 */
export function loadEditorShortName(): Promise<string | undefined> {
  if (loaded) return loaded.then(() => current);
  const api = typeof window === "undefined" ? undefined : window.api;
  if (typeof api?.getSettings !== "function") return Promise.resolve(current);
  loaded = api
    .getSettings()
    .then((settings) => {
      current = normalize(settings.editorShortName);
      for (const listener of listeners) listener(current);
      return current;
    })
    .catch(() => current);
  return loaded;
}

/** Stores a new short name in the settings; empty clears it. */
export async function saveEditorShortName(value: string): Promise<void> {
  const next = normalize(value);
  if (next === current) return;
  await window.api.setSettings({ editorShortName: next ?? "" });
  current = next;
  for (const listener of listeners) listener(current);
}

/** The short name, kept current across components. */
export function useEditorShortName(): string | undefined {
  const [value, setValue] = useState(current);
  useEffect(() => {
    listeners.add(setValue);
    void loadEditorShortName().then(setValue);
    return () => {
      listeners.delete(setValue);
    };
  }, []);
  return value;
}
