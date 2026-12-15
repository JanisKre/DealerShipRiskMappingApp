import L from "leaflet";

/** The preload bridge's type (src/preload/index.d.ts declares window.api). */
type DrmApi = Window["api"];

/**
 * Recording mode of the demo (dev server only, `?record=1`): every bridge
 * call goes to a real, running app through the recorder
 * (scripts/record-demo.ts), which stores the answer for the web demo.
 * The recorder exposes `__drmForward` and calls `__drmEmit` for pushed
 * events; this file is never part of the published demo.
 */

interface RecordWindow {
  __drmForward?: (method: string, payload: string) => Promise<string>;
  __drmEmit?: (name: string, payload: string) => void;
  __drmLayers?: L.TileLayer[];
  __drmLeaflet?: typeof L;
}

const recordWindow = window as unknown as RecordWindow;

export function createRecordApi(): DrmApi {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  recordWindow.__drmEmit = (name, payload) => {
    const parsed: unknown = JSON.parse(payload);
    listeners.get(name)?.forEach((listener) => listener(parsed));
  };
  return new Proxy({} as DrmApi, {
    get(_target, name: string | symbol) {
      // Not a thenable: `await` on the bridge must not call it.
      if (typeof name !== "string" || name === "then") return undefined;
      if (/^on[A-Z]/.test(name)) {
        return (listener: (payload: unknown) => void) => {
          const set = listeners.get(name) ?? new Set();
          set.add(listener);
          listeners.set(name, set);
          return () => set.delete(listener);
        };
      }
      return async (...args: unknown[]) => {
        // Streams with a callback are not recorded.
        if (args.some((arg) => typeof arg === "function")) return () => {};
        const undefinedAt = args.flatMap((arg, i) =>
          arg === undefined ? [i] : [],
        );
        const forward = recordWindow.__drmForward;
        if (!forward) throw new Error("No recorder attached");
        const answer = JSON.parse(
          await forward(name, JSON.stringify({ args, undefinedAt })),
        ) as { result?: unknown; error?: string };
        if (answer.error !== undefined) throw new Error(answer.error);
        return answer.result;
      };
    },
  });
}

/** Keeps every tile layer the map adds, for the recorder's tile sweep. */
export function trackTileLayers(): void {
  const layers: L.TileLayer[] = [];
  const maps: L.Map[] = [];
  recordWindow.__drmLayers = layers;
  recordWindow.__drmLeaflet = L;
  (window as unknown as { __drmMaps: L.Map[] }).__drmMaps = maps;
  L.Map.addInitHook(function (this: L.Map) {
    maps.push(this);
  });
  const onAdd = L.TileLayer.prototype.onAdd;
  L.TileLayer.prototype.onAdd = function (this: L.TileLayer, map: L.Map) {
    layers.push(this);
    return onAdd.call(this, map);
  };
}
