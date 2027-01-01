import type { ReactElement } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  type RenderResult,
} from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { Toaster } from "@renderer/components/ui/sonner";
import { TooltipProvider } from "@renderer/components/ui/tooltip";
import { installBrowserPolyfills } from "@renderer/test/browserPolyfills";
import type { Job, Status } from "@studio/api";
import { ConfirmHost } from "@studio/components/ConfirmDialog";
import type { TileBox } from "@studio/editor/boxes";
import type { Pt } from "@studio/editor/geometry";
import i18n from "@studio/i18n";

/**
 * Shared helper for the studio's component tests (jsdom, opt in per file with
 * `// @vitest-environment jsdom`). The studio has its own i18n and talks HTTP,
 * so it does not use the renderer's helper: tests spy on the methods of
 * `api` (`vi.spyOn(api, "tile")`) and use made-up sites only.
 */
installBrowserPolyfills();

/** Size every element reports: jsdom has no layout, the canvases need one. */
export const CANVAS = { width: 1000, height: 800 } as const;

beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage("de");
  // The charts read their size here.
  const size = Element.prototype;
  vi.spyOn(size, "clientWidth", "get").mockReturnValue(CANVAS.width);
  vi.spyOn(size, "clientHeight", "get").mockReturnValue(CANVAS.height);
  // jsdom knows no active pointer a canvas could capture.
  Element.prototype.setPointerCapture = () => {};
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: CANVAS.width,
    bottom: CANVAS.height,
    ...CANVAS,
    toJSON: () => ({}),
  });
});

// Vitest runs without globals, so Testing Library cannot clean up by itself.
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Renders with everything App.tsx puts around a view: tooltips, toasts, the confirm dialog. */
export function renderStudio(ui: ReactElement): RenderResult {
  const wrap = (x: ReactElement): ReactElement => (
    <TooltipProvider>
      {x}
      <Toaster closeLabel="Schließen" />
      <ConfirmHost />
    </TooltipProvider>
  );
  const result = render(wrap(ui));
  return { ...result, rerender: (x) => result.rerender(wrap(x as never)) };
}

/** Timers under control, while promises and `findBy…` keep working. */
export function controlTimers(): void {
  vi.useFakeTimers({ shouldAdvanceTime: true });
}

/**
 * Lets time pass in small steps, so a timer that an update starts on the way
 * runs too. `advance(0)` only settles what is under way.
 */
export async function advance(ms: number): Promise<void> {
  for (let left = ms; left >= 0; left -= 250)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(250, left));
    });
}

/** jsdom loads no images; these are there at once. */
export function stubImages(): string[] {
  const asked: string[] = [];
  vi.stubGlobal(
    "Image",
    class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(url: string) {
        asked.push(url);
        queueMicrotask(() => this.onload?.());
      }
    },
  );
  return asked;
}

/** The canvas of an editor, and where a point of its image is on screen. */
export function canvas(): {
  svg: Element;
  view: () => { px: number; py: number; z: number };
  at: (x: number, y: number) => { clientX: number; clientY: number };
} {
  const svg = screen.getByRole("application");
  const view = (): { px: number; py: number; z: number } => {
    const text = svg.querySelector("g[transform]")!.getAttribute("transform")!;
    const [px, py, z] = text.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g)!.map(Number);
    return { px, py, z };
  };
  return {
    svg,
    view,
    at: (x, y) => {
      const { px, py, z } = view();
      return { clientX: px + x * z, clientY: py + y * z };
    },
  };
}

/** Opens a menu or a select the way the keyboard does. */
export const openMenu = (trigger: Element): void => {
  fireEvent.keyDown(trigger, { key: "Enter" });
};

/** A job of the studio; `locked` while it rewrites suggestions. */
export const makeJob = (more: Partial<Job> = {}): Job => ({
  id: "job-1",
  step: "fetch",
  title: "Kacheln laden",
  run: null,
  status: "running",
  started: "2027-01-02T10:00:00",
  stage: 0,
  stages: [{ key: "fetch", name: "Kacheln laden" }],
  log: [],
  ...more,
});

/** An upright box with its top left corner at (x, y). */
export const rect = (x: number, y: number, w = 46, h = 20): Pt[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

/** A model suggestion the model is not sure about: an open question. */
export const suggestion = (
  x: number,
  y: number,
  more: Partial<TileBox> = {},
): TileBox => ({
  cls: 0,
  corners: rect(x, y),
  origin: "model",
  bucket: "check",
  decision: null,
  ...more,
});

const review = {
  tiles: 9,
  doneTiles: 2,
  questions: 5,
  sites: 1,
  openSites: 1,
  weights: "round-01",
};

/** A studio in the middle of its work; tests change what they are about. */
export const makeStatus = (more: Partial<Status> = {}): Status => ({
  generated: "2027-01-02T10:00:00",
  sites: {
    sites: 12,
    finished: 10,
    tiles: 108,
    checkedTiles: 92,
    perState: { NW: { sites: 7, finished: 7 }, BY: { sites: 5, finished: 3 } },
  },
  review,
  audit: { ...review, questions: 0 },
  dataset: {
    trainTiles: 80,
    valTiles: 20,
    trainSites: 8,
    valSites: 2,
    degraded: 4,
    pseudoSites: 0,
    built: "2027-01-01T09:30:00",
  },
  runs: [],
  evals: [],
  rounds: [],
  models: {
    installed: null,
    export: null,
    backups: [],
    installBlocked: null,
    release: {
      tag: null,
      onnxSha256: null,
      manifestSha256: null,
      file: "model-release.json",
      repository: null,
      blocked: null,
    },
  },
  job: null,
  weights: ["round-01"],
  baseModels: ["yolo11s-obb.pt"],
  claude: { sheets: 0, answers: 0 },
  appDb: true,
  harvestBlocked: null,
  sandbox: null,
  minRoundSites: 5,
  finishedSites: 10,
  tasksOpen: false,
  dealersCsv: true,
  defaultBase: "yolo11s-obb.pt",
  ...more,
});
