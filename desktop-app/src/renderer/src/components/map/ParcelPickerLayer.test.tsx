// @vitest-environment jsdom
import { act, fireEvent } from "@testing-library/react";
import type L from "leaflet";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ParcelsAround } from "@shared/parcel-picker";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import {
  CENTER,
  at,
  clickGround,
  editableSites,
  makeParcel,
  makeRisk,
  makeSite,
  renderOnMap,
  settle,
  shapes,
} from "@renderer/test/renderMap";
import { ParcelPickerLayer } from "./ParcelPickerLayer";
import { useParcelPickerStore } from "./parcelPickerStore";

/** The site's own parcel and the one east of it. */
const own = makeParcel(CENTER.lat, CENTER.lon);
const EAST = CENTER.lon + 0.001;
const east = makeParcel(CENTER.lat, EAST);

const around = (
  parcels = [own, east],
  more: Partial<ParcelsAround> = {},
): ParcelsAround => ({
  status: "success",
  origin: "cadastre",
  parcels,
  ...more,
});

function Layer({
  siteId = "a",
  active = true,
  tappable = true,
  overImagery = true,
}: {
  siteId?: string | null;
  active?: boolean;
  tappable?: boolean;
  overImagery?: boolean;
}): ReactNode {
  const site = useAppStore(
    (s) => s.dealerships.find((d) => d.id === siteId) ?? null,
  );
  return (
    <ParcelPickerLayer
      site={site}
      active={active}
      tappable={tappable}
      overImagery={overImagery}
    />
  );
}

type Mounted = ReturnType<typeof renderOnMap>;

async function show(
  ui: ReactNode = <Layer />,
  parcelsAround: () => Promise<ParcelsAround> = async () => around(),
): Promise<Mounted> {
  const mounted = renderOnMap(ui, {
    api: { parcelsAround, scoreRisk: async () => makeRisk() },
  });
  await settle();
  return mounted;
}

const tap = async (
  map: L.Map,
  lon: number,
  lat = CENTER.lat,
): Promise<void> => {
  clickGround(map, lat, lon);
  await settle();
};
const boundary = (): NonNullable<
  ReturnType<typeof useAppStore.getState>["dealerships"][number]["boundary"]
> => useAppStore.getState().dealerships[0].boundary!;
/** West and east end of the outline. */
const width = (): number[] => {
  const lons = boundary()
    .polygon.coordinates.flat(3)
    .filter((n) => n < 20);
  return [Math.min(...lons), Math.max(...lons)].map(
    (n) => Math.round(n * 1e5) / 1e5,
  );
};

beforeEach(() => editableSites(makeSite("a")));

describe("parcels around the edited site", () => {
  it("loads them once per site and draws them without catching clicks", async () => {
    const { api, map, update } = await show();
    expect(api.parcelsAround).toHaveBeenCalledWith(CENTER.lat, CENTER.lon);
    const [lines] = shapes(map);
    expect(lines.getAttribute("stroke")).toBe("#facc15");
    expect(lines.classList.contains("leaflet-interactive")).toBe(false);

    update(<Layer overImagery={false} />);
    expect(shapes(map)[0].getAttribute("stroke")).toBe("#e11d48");
    update(<Layer active={false} />);
    expect(shapes(map)).toHaveLength(0);
    update(<Layer />);
    await settle();
    expect(api.parcelsAround).toHaveBeenCalledTimes(1);
  });

  it("drops the answer for a site that is no longer selected", async () => {
    editableSites(makeSite("a"), makeSite("b", { lat: 52 }));
    const answers: ((value: ParcelsAround) => void)[] = [];
    const { update } = await show(
      <Layer />,
      () => new Promise((resolve) => answers.push(resolve)),
    );
    update(<Layer siteId="b" />);
    await act(async () => answers[0](around([own])));
    expect(useParcelPickerStore.getState()).toMatchObject({
      siteId: "b",
      status: "loading",
      parcels: [],
    });
    await act(async () => answers[1](around([east], { status: "partial" })));
    expect(useParcelPickerStore.getState()).toMatchObject({
      status: "partial",
      parcels: [east],
    });
  });

  it("shows the parcels of a looked-up address only at its own site", async () => {
    const { map } = await show(<Layer tappable={false} />, async () =>
      around([]),
    );
    const preview = (siteId: string): void =>
      act(() =>
        useParcelPickerStore
          .getState()
          .setPreview({ siteId, result: { status: "found", parcels: [east] } }),
      );
    preview("b");
    expect(shapes(map)).toHaveLength(0);
    preview("a");
    expect(shapes(map)[0].getAttribute("stroke-dasharray")).toBe("6 4");
  });
});

describe("tapping a parcel", () => {
  it("adds it to the outline, and a second tap steps back exactly", async () => {
    const { map } = await show();
    const before = boundary();
    await tap(map, EAST);
    expect(width()).toEqual([10.3995, 10.4015]);
    expect(boundary()).toMatchObject({
      source: "manual",
      provider: "manual-parcels",
    });
    expect(boundary().areaSqm).toBeGreaterThan(before.areaSqm);
    await tap(map, EAST);
    expect(boundary()).toEqual(before);
  });

  it("takes out a parcel that lies inside the outline", async () => {
    const { map } = await show();
    await tap(map, EAST);
    await tap(map, CENTER.lon);
    expect(width()).toEqual([10.4005, 10.4015]);
  });

  it("keeps the last parcel: a site without any outline makes no sense", async () => {
    const info = vi.spyOn(notify, "info");
    const { map } = await show();
    const before = boundary();
    await tap(map, CENTER.lon);
    expect(info.mock.calls[0][0]).toMatch(/letzte/);
    expect(boundary()).toBe(before);
  });

  it("warns when a road is added", async () => {
    const warning = vi.spyOn(notify, "warning");
    const { map } = await show(<Layer />, async () =>
      around([own, { ...east, street: true }]),
    );
    await tap(map, EAST);
    expect(warning).toHaveBeenCalledTimes(1);
    expect(width()[1]).toBe(10.4015);
  });

  it("looks up the parcels at a place that is not loaded yet", async () => {
    const answers = [around([own]), around([east]), around([])];
    const { api, map } = await show(
      <Layer />,
      async () => answers.shift() ?? around([]),
    );
    await tap(map, EAST);
    const [lat, lon] = api.parcelsAround.mock.calls[1];
    expect([lat, lon]).toEqual([
      expect.closeTo(CENTER.lat, 4),
      expect.closeTo(EAST, 4),
    ]);
    expect(width()[1]).toBe(10.4015);
    // Nothing there either.
    const info = vi.spyOn(notify, "info");
    await tap(map, CENTER.lon - 0.002);
    expect(info.mock.calls[0][0]).toMatch(/kein Flurstück/i);
  });

  it("says that the parcels are still loading or the service is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const info = vi.spyOn(notify, "info");
    const failed = vi.spyOn(notify, "failed");
    let reject: (reason: Error) => void = () => {};
    const { map } = await show(
      <Layer />,
      () => new Promise((_resolve, no) => (reject = no)),
    );
    await tap(map, EAST);
    expect(info.mock.calls[0][0]).toMatch(/geladen/);
    await act(async () => reject(new Error("timeout")));
    expect(useParcelPickerStore.getState().status).toBe("unavailable");
    // The tap asks once more; it fails as well.
    clickGround(map, CENTER.lat, EAST);
    await settle();
    await act(async () => reject(new Error("timeout")));
    expect(failed).toHaveBeenCalledTimes(1);
    expect(width()).toEqual([10.3995, 10.4005]);
  });

  it("asks for a location when none is selected", async () => {
    const info = vi.spyOn(notify, "info");
    const { map } = await show(<Layer siteId={null} />);
    await tap(map, EAST);
    expect(info.mock.calls[0][0]).toMatch(/Standort/);
  });

  it("ignores clicks on controls, while drawing a storm and without the tool", async () => {
    const { map, update } = await show();
    const before = boundary();
    const control = map.getContainer().querySelector(".leaflet-control")!;
    fireEvent.click(control, at(map, CENTER.lat, EAST));
    await settle();
    useHailReplayStore.setState({ mapMode: "draw" });
    await tap(map, EAST);
    useHailReplayStore.setState({ mapMode: null });
    update(<Layer tappable={false} />);
    await tap(map, EAST);
    expect(boundary()).toBe(before);
  });
});

describe("the parcel under the pointer", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
      run();
      return 0;
    });
  });
  const move = (map: L.Map, lon: number): void => {
    fireEvent.mouseMove(map.getPane("mapPane")!, at(map, CENTER.lat, lon));
  };
  const highlight = (map: L.Map): string | null =>
    shapes(map)[1]?.getAttribute("stroke") ?? null;

  it("is green when a tap adds it and red when a tap takes it out", async () => {
    const { map } = await show();
    expect(highlight(map)).toBeNull();
    move(map, EAST);
    expect(highlight(map)).toBe("#16a34a");
    move(map, CENTER.lon);
    expect(highlight(map)).toBe("#dc2626");
    fireEvent.mouseMove(
      map.getContainer().querySelector(".leaflet-control")!,
      at(map, CENTER.lat, EAST),
    );
    expect(highlight(map)).toBeNull();
    move(map, EAST);
    act(() => void map.fire("mouseout"));
    expect(highlight(map)).toBeNull();
  });

  it("shows a pointer and no double-click zoom only while the tool is on", async () => {
    const { map, update } = await show();
    expect(map.getContainer().style.cursor).toBe("pointer");
    expect(map.doubleClickZoom.enabled()).toBe(false);
    update(<Layer tappable={false} />);
    expect(map.getContainer().style.cursor).toBe("");
    expect(map.doubleClickZoom.enabled()).toBe(true);
    move(map, EAST);
    expect(highlight(map)).toBeNull();
  });
});
