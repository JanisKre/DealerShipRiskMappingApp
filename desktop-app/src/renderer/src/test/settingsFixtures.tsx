import { useState, type ReactElement } from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HashRouter, MemoryRouter, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, vi } from "vitest";
import type {
  AnalyzedDealership,
  ChatMessage,
  Conversation,
  Session,
  Settings,
} from "@shared/types";
import { ThemeProvider } from "@renderer/components/theme/ThemeProvider";
import { Toaster } from "@renderer/components/ui/sonner";
import i18n from "@renderer/i18n";
import { useAppStore } from "@renderer/store/appStore";
import { setSavedSnapshot } from "@renderer/store/app/runtime";
import { useConversationStore } from "@renderer/store/conversationStore";
import { useDashboardStore } from "@renderer/store/dashboardStore";
import { useDecisionStore } from "@renderer/store/decisionStore";
import { useFoldStore } from "@renderer/store/foldStore";
import { useMapStore } from "@renderer/store/mapStore";
import { installFakeApi, renderWithProviders } from "./renderWithProviders";

/**
 * Shared helper for the component tests of settings, chat, layout, model and
 * command: everything App.tsx puts around a page (router, theme, toasts),
 * clean stores for every test, and made-up data only.
 */

export type DrmApi = Window["api"];
export type FakeApi = ReturnType<typeof installFakeApi>;

const STORES = [
  useAppStore,
  useConversationStore,
  useDashboardStore,
  useDecisionStore,
  useFoldStore,
  useMapStore,
] as const;

beforeEach(async () => {
  localStorage.clear();
  for (const store of STORES)
    (store as { setState: (state: object, replace: true) => void }).setState(
      store.getInitialState(),
      true,
    );
  // What counts as saved lives beside the store.
  setSavedSnapshot(null);
  await i18n.changeLanguage("de");
});

afterEach(() => {
  toast.dismiss();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function LocationProbe(): React.JSX.Element {
  const { pathname, search } = useLocation();
  return <span data-testid="route">{pathname + search}</span>;
}

/** The address the router is at, with its query. */
export function route(): string {
  return screen.getByTestId("route").textContent ?? "";
}

/** Title and details of the toasts on screen. */
export function toasts(): string {
  return [...document.querySelectorAll("[data-sonner-toast]")]
    .map((shown) => shown.textContent)
    .join("\n");
}

/** Waits for a toast with these texts; sonner shows it a moment later. */
export async function expectToast(...texts: string[]): Promise<void> {
  await waitFor(() => {
    for (const text of texts) expect(toasts()).toContain(text);
  });
}

/**
 * Renders with everything App.tsx puts around a page. `hash` uses the app's
 * own router, for code that reads the address of the window itself.
 */
export function renderApp(
  ui: ReactElement,
  options: { api?: Partial<DrmApi>; at?: string; hash?: boolean } = {},
): ReturnType<typeof renderWithProviders> {
  const { at = "/", hash = false } = options;
  const page = (
    <ThemeProvider>
      {ui}
      <LocationProbe />
      <Toaster closeLabel="Schließen" />
    </ThemeProvider>
  );
  if (hash) window.location.hash = at;
  return renderWithProviders(
    hash ? (
      <HashRouter>{page}</HashRouter>
    ) : (
      <MemoryRouter initialEntries={[at]}>{page}</MemoryRouter>
    ),
    { api: options.api },
  );
}

/** Lets promises that are under way settle. */
export async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
}

/** Opens a dropdown menu or a select: Radix listens to the keyboard in jsdom. */
export function openMenu(trigger: HTMLElement): void {
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "Enter" });
}

/** Chooses `option` in the select with this name. */
export async function choose(
  name: string | RegExp,
  option: string | RegExp,
): Promise<void> {
  openMenu(screen.getByRole("combobox", { name }));
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), {
    key: "Enter",
  });
}

/** Types into a field, replacing what was there. */
export function type(field: HTMLElement, value: string): void {
  fireEvent.change(field, { target: { value } });
}

export function click(role: string, name: string | RegExp): void {
  fireEvent.click(screen.getByRole(role, { name }));
}

/**
 * A promise the test settles itself: to look at the screen while a request
 * is under way.
 */
export function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => Promise<void>;
  reject: (reason: unknown) => Promise<void>;
} {
  let yes: (value: T) => void = () => {};
  let no: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((resolve, reject) => {
    yes = resolve;
    no = reject;
  });
  return {
    promise,
    resolve: async (value) => {
      yes(value);
      await settle();
    },
    reject: async (reason) => {
      no(reason);
      await settle();
    },
  };
}

/**
 * One of the preload's streaming methods (`llmStream`, `downloadModel`,
 * `pullOllamaModel`): the test sends the chunks, and `cancel` is what the
 * component got back to stop the stream.
 */
export function chunkStream<Args extends unknown[], Chunk>(): {
  method: (...args: [...Args, (chunk: Chunk) => void]) => () => void;
  send: (...chunks: Chunk[]) => Promise<void>;
  cancel: ReturnType<typeof vi.fn<() => void>>;
  requests: Args[];
} {
  let listener: ((chunk: Chunk) => void) | null = null;
  const requests: Args[] = [];
  const cancel = vi.fn<() => void>();
  return {
    requests,
    cancel,
    method: (...args) => {
      listener = args[args.length - 1] as (chunk: Chunk) => void;
      requests.push(args.slice(0, -1) as Args);
      return cancel;
    },
    send: async (...chunks) => {
      await act(async () => {
        for (const chunk of chunks) listener?.(chunk);
      });
      await settle();
    },
  };
}

/** A subscription of the preload (`onUpdateStatus`, `onAgentCommand`, …). */
export function subscription<Value>(): {
  method: (listener: (value: Value) => void) => () => void;
  emit: (value: Value) => Promise<void>;
  unsubscribe: ReturnType<typeof vi.fn<() => void>>;
} {
  const listeners = new Set<(value: Value) => void>();
  const unsubscribe = vi.fn<() => void>();
  return {
    unsubscribe,
    method: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        unsubscribe();
      };
    },
    emit: async (value) => {
      act(() => listeners.forEach((listener) => listener(value)));
      await settle();
    },
  };
}

const AT = "2026-03-02T09:00:00.000Z";

/** A made-up dealership location. */
export function site(
  id: string,
  name: string,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return { id, name, lat: 50.1, lon: 8.6, ...extra };
}

/** A location with a count and a hail EAL. */
export function analyzedSite(
  id: string,
  name: string,
  eal: number,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return site(id, name, {
    hailZone: 4,
    detection: { vehicleCount: 80, confidence: 0.9, model: "test-model" },
    risk: {
      overallScore: 60,
      perils: [{ peril: "hail", score: 60, hazardValue: 4, unit: "zone" }],
      eal,
      exposureEur: 1_000_000,
      computedAt: AT,
    },
    ...extra,
  });
}

export function session(
  id: string,
  name: string,
  dealerships: AnalyzedDealership[] = [],
  extra: Partial<Session> = {},
): Session {
  return { id, name, createdAt: AT, updatedAt: AT, dealerships, ...extra };
}

export function conversation(
  id: string,
  name: string,
  messages: ChatMessage[] = [],
): Conversation {
  return { id, name, createdAt: AT, updatedAt: AT, messages };
}

/** Settings without an AI provider. */
export const NO_AI: Settings = { language: "de" };

/** Settings with a provider that is ready to answer. */
export const WITH_AI: Settings = {
  language: "de",
  llm: { provider: "openai", model: "test-model", hasApiKey: true },
};

/** What a settings card gets from the settings page. */
interface CardProps {
  settings: Settings;
  onUpdate: (partial: Partial<Settings>) => Promise<void>;
}

/**
 * A settings card on a page that keeps its changes, as SettingsPage does.
 * `onUpdate` is what the card asked to store.
 */
export function renderCard(
  card: (props: CardProps) => ReactElement,
  options: {
    settings?: Partial<Settings>;
    api?: Partial<DrmApi>;
    /** Storing a change fails with this error. */
    failing?: Error;
  } = {},
): {
  api: FakeApi;
  onUpdate: ReturnType<typeof vi.fn<(partial: Partial<Settings>) => void>>;
} {
  const onUpdate = vi.fn<(partial: Partial<Settings>) => void>();
  function Page(): React.JSX.Element {
    const [settings, setSettings] = useState<Settings>({
      language: "de",
      ...options.settings,
    });
    return card({
      settings,
      onUpdate: async (partial) => {
        onUpdate(partial);
        if (options.failing) throw options.failing;
        setSettings((current) => ({ ...current, ...partial }));
      },
    });
  }
  const { api } = renderApp(<Page />, {
    api: {
      getPolicy: async () => ({ state: "none", path: "", policy: {} }),
      ...options.api,
    },
  });
  return { api, onUpdate };
}

/** Opens these settings cards (`foldId`) from the start. */
export function unfold(...foldIds: string[]): void {
  useFoldStore.setState({
    open: Object.fromEntries(foldIds.map((id) => [id, true])),
  });
}
