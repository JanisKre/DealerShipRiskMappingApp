import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { cleanup, render, type RenderResult } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import i18n from "@renderer/i18n";
import { TooltipProvider } from "@renderer/components/ui/tooltip";

/**
 * Shared helper for component tests (jsdom, opt in per file with
 * `// @vitest-environment jsdom`). Renders a component with the app's
 * German i18n and the tooltip provider, and installs a fake preload.
 */

/** The preload API as the renderer sees it (declared in preload/index.d.ts). */
type DrmApi = Window["api"];
type FakeApi = Record<keyof DrmApi, ReturnType<typeof vi.fn>>;

/**
 * A fake `window.api`: every preload method exists as a `vi.fn()` that
 * resolves to undefined unless the test supplies its own implementation.
 * Using a method nobody faked does not throw, so a component under test
 * never fails on an unrelated startup call.
 */
export function installFakeApi(overrides: Partial<DrmApi> = {}): FakeApi {
  const methods = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  for (const [key, value] of Object.entries(overrides) as [string, unknown][]) {
    methods.set(
      key,
      typeof value === "function"
        ? vi.fn(value as (...args: unknown[]) => unknown)
        : vi.fn(async () => value),
    );
  }
  const api = new Proxy({} as FakeApi, {
    get(_target, key) {
      if (typeof key === "symbol" || key === "then") return undefined;
      let fn = methods.get(key);
      if (!fn) {
        fn = vi.fn(async () => undefined);
        methods.set(key, fn);
      }
      return fn;
    },
    has: () => true,
  });
  Object.defineProperty(window, "api", {
    value: api,
    configurable: true,
    writable: true,
  });
  return api;
}

/** Radix and the map widgets expect browser APIs jsdom lacks. */
function installBrowserPolyfills(): void {
  const w = window as unknown as Record<string, unknown>;
  if (!w.ResizeObserver) {
    w.ResizeObserver = class {
      observe(): void {
        // no layout in jsdom
      }
      unobserve(): void {
        // no layout in jsdom
      }
      disconnect(): void {
        // no layout in jsdom
      }
    };
  }
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
  const proto = window.HTMLElement.prototype as unknown as Record<
    string,
    unknown
  >;
  proto.scrollIntoView ??= () => {};
  proto.scrollTo ??= () => {};
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => {};
  proto.releasePointerCapture ??= () => {};
}
installBrowserPolyfills();

// Vitest runs without globals, so Testing Library cannot clean up by itself.
afterEach(() => cleanup());

// Vitest runs without globals, so Testing Library cannot clean up by itself.
afterEach(() => cleanup());

export function renderWithProviders(
  ui: ReactElement,
  options: { api?: Partial<DrmApi> } = {},
): RenderResult & { api: FakeApi } {
  const api = installFakeApi(options.api);
  void i18n.changeLanguage("de");
  const result = render(
    <I18nextProvider i18n={i18n}>
      <TooltipProvider>{ui}</TooltipProvider>
    </I18nextProvider>,
  );
  return { ...result, api };
}
