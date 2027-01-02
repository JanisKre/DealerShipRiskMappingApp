// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type L from "leaflet";
import { describe, expect, it, vi } from "vitest";
import type { AnalyzedDealership } from "@shared/types";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import {
  CENTER,
  clickGround,
  makeBoundary,
  makeDetection,
  makeRisk,
  makeSite,
  plain,
  renderOnMap,
} from "@renderer/test/renderMap";
import { ClusteredMarkers } from "./ClusteredMarkers";

/** Far enough apart at zoom 17 not to be grouped. */
const a = makeSite("a", { lon: CENTER.lon - 0.002 });
const b = makeSite("b", { lon: CENTER.lon + 0.002, hailZone: 5 });

type Props = ComponentProps<typeof ClusteredMarkers>;
type Callbacks = Pick<
  Props,
  "onSelect" | "onOpenDetails" | "onConfirmBoundary" | "onContextMenu"
>;

function show(
  dealerships: AnalyzedDealership[],
  more: Partial<Props> = {},
  zoom = 17,
): {
  map: L.Map;
  calls: { [K in keyof Callbacks]: ReturnType<typeof vi.fn<Callbacks[K]>> };
  /** Renders again with other props, as the map page does. */
  set: (next: Partial<Props>) => void;
} {
  const calls = {
    onSelect: vi.fn<Callbacks["onSelect"]>(),
    onOpenDetails: vi.fn<Callbacks["onOpenDetails"]>(),
    onConfirmBoundary: vi.fn<Callbacks["onConfirmBoundary"]>(),
    onContextMenu: vi.fn<Callbacks["onContextMenu"]>(),
  };
  let props: Props = {
    dealerships,
    selectedId: null,
    analyzingIds: [],
    ...calls,
    ...more,
  };
  const { map, update } = renderOnMap(<ClusteredMarkers {...props} />, {
    zoom,
  });
  return {
    map,
    calls,
    set: (next) => {
      props = { ...props, ...next };
      update(<ClusteredMarkers {...props} />);
    },
  };
}

const pin = (name: string): HTMLElement => screen.getByTitle(name);
const popup = (): string | null => {
  const body = document.querySelector(".leaflet-popup-content");
  return body && plain(body.textContent);
};
const hover = (name: string): string => {
  fireEvent.mouseOver(pin(name));
  return plain(document.querySelector(".leaflet-tooltip")?.textContent);
};

describe("pins", () => {
  it("names every location with its hail zone", () => {
    show([a, b]);
    expect(pin("Autohaus A").textContent).toContain("Z3");
    expect(pin("Autohaus B").textContent).toContain("Z5");
  });

  it("dims a location that has no result yet or is being analysed", () => {
    const { set } = show([a, { ...b, risk: undefined, hailZone: undefined }]);
    expect(pin("Autohaus A").style.opacity).not.toBe("0.6");
    expect(pin("Autohaus B").style.opacity).toBe("0.6");
    expect(pin("Autohaus B").textContent).not.toMatch(/Z\d/);
    set({ analyzingIds: ["a"] });
    expect(pin("Autohaus A").style.opacity).toBe("0.6");
  });

  it("follows renamed, added and removed locations", () => {
    const { set } = show([a, b]);
    set({ dealerships: [a, { ...b, name: "Autohaus Neu" }] });
    expect(pin("Autohaus A")).toBeTruthy();
    expect(screen.queryByTitle("Autohaus B")).toBeNull();
    expect(pin("Autohaus Neu")).toBeTruthy();
    set({ dealerships: [a] });
    expect(screen.queryByTitle("Autohaus Neu")).toBeNull();
  });

  it("groups close locations and says how many and how exposed they are", () => {
    show([a, b], {}, 10);
    expect(screen.queryByTitle("Autohaus A")).toBeNull();
    const group = document.querySelector(".cluster-icon")!.parentElement!;
    expect(group.textContent).toBe("2");
    expect(
      `${group.getAttribute("aria-label") ?? ""}${group.getAttribute("title") ?? ""}`,
    ).toContain("2 Standorte, höchste Hagelzone 5");
  });

  it("names a group without zones by its number only", () => {
    const open = (d: AnalyzedDealership): AnalyzedDealership => ({
      ...d,
      hailZone: undefined,
      risk: undefined,
    });
    show([open(a), open(b)], {}, 10);
    const group = document.querySelector(".cluster-icon")!.parentElement!;
    expect(group.outerHTML).toContain("2 Standorte");
    expect(group.outerHTML).not.toContain("höchste Hagelzone");
  });

  it("keeps the selected location out of a group", () => {
    const { set } = show([a, b], {}, 10);
    set({ selectedId: "a" });
    expect(pin("Autohaus A").querySelector(".marker-selected")).toBeTruthy();
    set({ selectedId: null });
    expect(screen.queryByTitle("Autohaus A")).toBeNull();
  });
});

describe("the tooltip of a pin", () => {
  it("says zone, vehicles and a boundary that needs a check", () => {
    show([
      {
        ...a,
        name: "Autohaus <b>A</b>",
        boundary: makeBoundary({ reviewRequired: true }),
      },
    ]);
    const text = hover("Autohaus <b>A</b>");
    expect(text).toContain("Autohaus <b>A</b>");
    expect(text).toContain("Hagelzone 3");
    expect(text).toContain("Fahrzeuge: 42");
    expect(text).toContain("Grenze prüfen");
    expect(document.querySelectorAll(".hail-scale .on")).toHaveLength(1);
  });

  it("tells a running analysis from a location that was never analysed", () => {
    const open = { ...a, hailZone: undefined, risk: undefined };
    show([open, { ...open, id: "b", name: "Autohaus B", lon: b.lon }], {
      analyzingIds: ["b"],
    });
    expect(hover("Autohaus A")).toContain("Noch nicht analysiert");
    fireEvent.mouseOut(pin("Autohaus A"));
    expect(hover("Autohaus B")).toContain("Wird analysiert");
  });

  it("opens below the pin near the top edge", () => {
    const { map } = show([a]);
    hover("Autohaus A");
    expect(document.querySelector(".leaflet-tooltip-top")).toBeTruthy();
    fireEvent.mouseOut(pin("Autohaus A"));
    act(() => void map.panBy([0, 240], { animate: false }));
    hover("Autohaus A");
    expect(document.querySelector(".leaflet-tooltip-bottom")).toBeTruthy();
  });
});

describe("clicking a pin", () => {
  it("selects the location and keeps its popup open", () => {
    const { calls, set } = show([a, b]);
    fireEvent.click(pin("Autohaus A"));
    expect(calls.onSelect).toHaveBeenCalledWith("a");
    // Selecting replaces the pin; the new one opens the popup again.
    set({ selectedId: "a" });
    expect(popup()).toContain("Autohaus A");
    fireEvent.click(screen.getByRole("button", { name: "Details anzeigen" }));
    expect(calls.onOpenDetails).toHaveBeenCalledWith("a");
  });

  it("goes round the locations at the same point", () => {
    const twin = makeSite("b", { lon: a.lon });
    const { calls, set } = show([a, twin], { selectedId: "a" });
    fireEvent.click(pin("Autohaus A"));
    expect(calls.onSelect).toHaveBeenLastCalledWith("b");
    set({ selectedId: "b" });
    expect(popup()).toContain("Autohaus B");
    fireEvent.click(pin("Autohaus B"));
    expect(calls.onSelect).toHaveBeenLastCalledWith("a");
  });

  it("is a click on the map while a storm is being drawn", () => {
    const { map, calls } = show([a]);
    const ground = vi.fn();
    map.on("click", ground);
    useHailReplayStore.setState({ mapMode: "draw" });
    fireEvent.click(pin("Autohaus A"));
    expect(calls.onSelect).not.toHaveBeenCalled();
    expect(popup()).toBeNull();
    const event = ground.mock.calls.at(-1)![0] as L.LeafletMouseEvent;
    expect(event.latlng.lat).toBeCloseTo(a.lat, 4);
    expect(event.latlng.lng).toBeCloseTo(a.lon, 4);
  });

  it("closes the popup with Escape, but not under an open dialog", () => {
    const { set } = show([a]);
    fireEvent.click(pin("Autohaus A"));
    set({ selectedId: "a" });
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(popup()).not.toBeNull();
    dialog.remove();
    fireEvent.keyDown(document, { key: "a" });
    expect(popup()).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(popup()).toBeNull();
  });

  it("opens the context menu where the right click was", () => {
    const { calls, set } = show([a]);
    fireEvent.click(pin("Autohaus A"));
    set({ selectedId: "a" });
    fireEvent.contextMenu(pin("Autohaus A"), { clientX: 120, clientY: 80 });
    expect(calls.onContextMenu).toHaveBeenCalledWith(a, { x: 120, y: 80 });
    expect(popup()).toBeNull();
  });
});

describe("the popup of a location", () => {
  const open = (
    more: Partial<AnalyzedDealership>,
    props: Partial<Props> = {},
  ): ReturnType<typeof show> & { text: string } => {
    const shown = show([{ ...a, ...more }], props);
    fireEvent.click(pin("Autohaus A"));
    shown.set({ selectedId: "a" });
    return { ...shown, text: popup()! };
  };

  it("shows zone, yearly loss, vehicles and the website", () => {
    const { text } = open({ website: "https://www.autohaus-a.example/start" });
    expect(text).toContain("Hagelzone 3");
    expect(text).toMatch(/12\.000 €/);
    expect(text).toContain("Fahrzeuge42");
    const link = screen.getByRole("link", { name: /autohaus-a\.example/ });
    expect(link.getAttribute("href")).toBe(
      "https://www.autohaus-a.example/start",
    );
    expect(screen.queryByRole("button", { name: /bestätigen/ })).toBeNull();
  });

  it("links no address that is not a website", () => {
    open({ website: "javascript:alert(1)" });
    expect(document.querySelector(".leaflet-popup-content a[href]")).toBeNull();
  });

  it("has dashes until something was analysed", () => {
    const { text, set } = open({
      hailZone: undefined,
      risk: undefined,
      detection: undefined,
    });
    expect(text).toContain("Noch nicht analysiert");
    expect(text).toContain("Fahrzeuge—");
    set({ analyzingIds: ["a"] });
    expect(popup()).toContain("Wird analysiert");
  });

  it("marks an estimated count, unless somebody counted by hand", () => {
    const estimate = makeDetection({ model: "stub-area-heuristic" });
    expect(open({ detection: estimate }).text).toContain("~42 (geschätzt)");
    cleanup();
    expect(
      open({ detection: { ...estimate, manualVehicleCount: 17 } }).text,
    ).toContain("Fahrzeuge17");
  });

  it("says why there is no yearly loss for a lot without vehicles", () => {
    const { text } = open({
      detection: makeDetection({ vehicleCount: 0 }),
      risk: makeRisk({ eal: 0, exposureEur: 0 }),
    });
    expect(text).not.toMatch(/0 €/);
    expect(text).toContain("0 Fahrzeuge");
  });

  it("lets the user confirm a boundary that needs a check", () => {
    const { text, calls } = open({
      boundary: makeBoundary({ reviewRequired: true }),
    });
    expect(text).toContain("Grenze prüfen");
    fireEvent.click(screen.getByRole("button", { name: /bestätigen/ }));
    expect(calls.onConfirmBoundary).toHaveBeenCalledWith("a");
    expect(popup()).toBeNull();
  });

  it("does not offer to confirm a made-up fallback boundary", () => {
    open({
      boundary: makeBoundary({ source: "synthetic", reviewRequired: true }),
    });
    expect(screen.queryByRole("button", { name: /bestätigen/ })).toBeNull();
  });

  it("closes with the location it belongs to", () => {
    const { map, set } = open({});
    clickGround(map, CENTER.lat + 0.001, CENTER.lon + 0.003);
    expect(popup()).toBeNull();
    fireEvent.click(pin("Autohaus A"));
    set({ dealerships: [] });
    expect(popup()).toBeNull();
  });
});
