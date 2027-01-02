// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import type L from "leaflet";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { describe, expect, it, vi } from "vitest";
import type { AnalyzedDealership, DetectionBox } from "@shared/types";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  CENTER,
  clickGround,
  editableSites,
  makeDetection,
  makeRisk,
  makeSite,
  plain,
  renderOnMap,
  settle,
  shapes,
} from "@renderer/test/renderMap";
import { DetectionOverlay, type DetectionPreview } from "./DetectionOverlay";
import { useDetectionEditing } from "./useDetectionEditing";

const { lat, lon } = CENTER;
/** About 22 m: well beyond the 12 pixels a click may miss a vehicle by. */
const STEP = 0.0003;

/** A detected vehicle `i` steps east of the centre, 5 m x 2 m. */
const box = (i: number, more: Partial<DetectionBox> = {}): DetectionBox => {
  const at = lon + i * STEP;
  return {
    x: 0.5,
    y: 0.5,
    w: 0.01,
    h: 0.01,
    score: 0.9,
    lat,
    lon: at,
    corners: [
      [at - 0.00003, lat - 0.00001],
      [at + 0.00003, lat - 0.00001],
      [at + 0.00003, lat + 0.00001],
      [at - 0.00003, lat + 0.00001],
    ],
    ...more,
  };
};
const site = makeSite("a", {
  detection: makeDetection({ vehicleCount: 2, boxes: [box(0), box(1)] }),
});
const neighbour = makeSite("b", {
  lat: lat + 0.001,
  detection: makeDetection({
    vehicleCount: 1,
    boxes: [box(0, { lat: lat + 0.001 })],
  }),
});

interface Shown {
  selectedId?: string | null;
  isOffImage?: (id: string) => boolean;
  preview?: DetectionPreview | null;
  hiddenId?: string | null;
}

const overlay = (
  dealerships: AnalyzedDealership[],
  props: Shown = {},
): ReactNode => (
  <DetectionOverlay
    dealerships={dealerships}
    selectedId="a"
    editable={false}
    draft={null}
    onDraftChange={() => {}}
    {...props}
  />
);

const attr = (map: L.Map, name: string): (string | null)[] =>
  shapes(map).map((s) => s.getAttribute(name));
/** Circles are drawn with arcs, boxes with lines. */
const dots = (map: L.Map): number =>
  shapes(map).filter((s) => s.getAttribute("d")!.includes("a")).length;

describe("vehicles on the map", () => {
  it("draws the selected site's vehicles and, close up, the neighbours'", () => {
    const { map } = renderOnMap(overlay([site, neighbour]), { zoom: 17 });
    expect(dots(map)).toBe(3);
    act(() => void map.setZoom(13, { animate: false }));
    expect(dots(map)).toBe(2);
    act(() => void map.setZoom(17, { animate: false }));
    act(() =>
      useMapStore.getState().setDetectionDisplay({ onlySelected: true }),
    );
    expect(dots(map)).toBe(2);
  });

  it("skips vehicles without a place and ones removed by hand", () => {
    const { map } = renderOnMap(
      overlay([
        {
          ...site,
          detection: makeDetection({
            boxes: [box(0), box(1), box(2, { lat: undefined })],
            manualVehicleRemovedPoints: [{ lat, lon }],
            manualVehiclePoints: [{ lat: lat + STEP, lon }],
          }),
        },
      ]),
    );
    // One detected and one added by hand.
    expect(dots(map)).toBe(2);
  });

  it("draws boxes, or boxes with a dot, as chosen in the settings", () => {
    const { map } = renderOnMap(overlay([site]));
    const set = useMapStore.getState().setDetectionDisplay;
    act(() => set({ shape: "box", boxFill: false }));
    expect(shapes(map)).toHaveLength(2);
    expect(dots(map)).toBe(0);
    expect(attr(map, "fill")).toEqual(["none", "none"]);
    act(() => set({ shape: "boxAndDot", color: "green" }));
    expect(shapes(map)).toHaveLength(4);
    expect(dots(map)).toBe(2);
    expect(new Set(attr(map, "stroke"))).toEqual(new Set(["#30d158"]));
  });

  it("fades vehicles that were counted on another image", () => {
    const added = {
      ...site,
      detection: {
        ...site.detection!,
        manualVehiclePoints: [{ lat: lat + STEP, lon }],
      },
    };
    const { map, update } = renderOnMap(
      overlay([added], { isOffImage: (id) => id === "a" }),
    );
    expect(attr(map, "stroke-opacity")).toEqual(["0.3", "0.3", "0.3"]);
    update(overlay([added], { isOffImage: () => false }));
    expect(attr(map, "stroke-opacity")).toEqual(["1", "1", "1"]);
  });

  it("shows the previewed threshold in place of the stored vehicles", () => {
    const preview = {
      siteId: "a",
      boxes: [box(-1), box(0), box(1)],
      visible: [true, true, false],
    };
    const { map, update } = renderOnMap(overlay([site], { preview }));
    expect(dots(map)).toBe(2);
    // A preview of another site is not this one's.
    update(overlay([site], { preview: { ...preview, siteId: "b" } }));
    expect(dots(map)).toBe(2);
    update(
      overlay([site], { preview: { ...preview, visible: [true, true, true] } }),
    );
    expect(dots(map)).toBe(3);
  });

  it("draws nothing for a site whose image has no stored vehicles", () => {
    const { map } = renderOnMap(overlay([site], { hiddenId: "a" }));
    expect(shapes(map)).toHaveLength(0);
  });
});

describe("reviewing the vehicles by hand", () => {
  /** The overlay with the review as the map page wires them up. */
  function Review(): ReactNode {
    const dealerships = useAppStore((s) => s.dealerships);
    const editing = useMapStore((s) => s.detectionEditing);
    const [selectedId, select] = useState<string | null>("a");
    const { t } = useTranslation();
    const review = useDetectionEditing(dealerships, selectedId);
    return (
      <>
        <DetectionOverlay
          dealerships={dealerships}
          selectedId={selectedId}
          editable={editing}
          draft={review.draft}
          onDraftChange={review.setDraft}
        />
        <output>{review.draft?.manualVehicleCount ?? "–"}</output>
        <p>{review.reviewed?.name}</p>
        <button onClick={review.start}>start</button>
        <button onClick={review.cancel}>{t("common.cancel")}</button>
        <button onClick={() => void review.save()}>save</button>
        <button onClick={() => select("b")}>other</button>
      </>
    );
  }
  const press = async (name: string): Promise<void> => {
    fireEvent.click(screen.getByRole("button", { name }));
    await settle();
  };
  const count = (): string => screen.getByRole("status").textContent!;
  const show = (
    eal = 7000,
    sites: AnalyzedDealership[] = [site, neighbour],
  ): L.Map => {
    editableSites(...sites);
    const { map } = renderOnMap(<Review />, {
      api: { scoreRisk: async () => makeRisk({ eal }) },
    });
    return map;
  };
  const at = (map: L.Map, i: number, dLat = 0): void =>
    clickGround(map, lat + dLat, lon + i * STEP);

  it("adds, removes and restores vehicles with clicks, then saves them", async () => {
    const success = vi.spyOn(notify, "success");
    const map = show();
    await press("start");
    expect(useMapStore.getState().detectionEditing).toBe(true);
    expect(screen.getByText("Autohaus A")).toBeTruthy();
    expect(count()).toBe("2");

    at(map, -1); // on free ground inside the lot
    expect(count()).toBe("3");
    at(map, 0); // on a detected vehicle
    expect(count()).toBe("2");
    at(map, 0); // on the removed one again
    expect(count()).toBe("3");
    at(map, 1);
    expect(count()).toBe("2");
    at(map, -1, STEP);
    at(map, -1, STEP); // added and taken back
    expect(count()).toBe("2");
    at(map, 5); // outside the lot
    expect(count()).toBe("2");

    await press("save");
    const stored = useAppStore.getState().dealerships[0].detection!;
    expect(stored.manualVehicleCount).toBe(2);
    expect(stored.manualVehiclePoints).toEqual([
      { lat: expect.closeTo(lat, 4), lon: expect.closeTo(lon - STEP, 4) },
    ]);
    expect(stored.manualVehicleRemovedPoints).toEqual([
      { lat, lon: lon + STEP },
    ]);
    expect(useMapStore.getState().detectionEditing).toBe(false);
    expect(success.mock.calls[0][0]).toBe(
      "Fahrzeugprüfung von Autohaus A gespeichert",
    );
    expect(plain(success.mock.calls[0][1]?.description as string)).toContain(
      "7.000 €",
    );
  });

  it("hits a vehicle with a near miss of a few pixels", async () => {
    const map = show();
    await press("start");
    const p = map.latLngToContainerPoint([lat, lon]);
    const near = map.containerPointToLatLng([p.x + 8, p.y + 6]);
    clickGround(map, near.lat, near.lng);
    expect(count()).toBe("1");
    const miss = map.containerPointToLatLng([p.x - 20, p.y]);
    clickGround(map, miss.lat, miss.lng);
    expect(count()).toBe("2");
  });

  it("says what changed when a vehicle was added", async () => {
    const success = vi.spyOn(notify, "success");
    const map = show();
    await press("start");
    at(map, -1);
    await press("save");
    expect(success.mock.calls[0][1]?.description).toMatch(/2.*3/);
  });

  it("changes nothing when the review is cancelled", async () => {
    const map = show();
    at(map, -1); // not reviewing: a click adds nothing
    await press("start");
    at(map, 0);
    await press("Abbrechen");
    expect(count()).toBe("–");
    expect(useAppStore.getState().dealerships[0].detection).toEqual(
      site.detection,
    );
    await press("save");
    expect(useAppStore.getState().dealerships[0].detection).toEqual(
      site.detection,
    );
  });

  it("ends when another location is selected", async () => {
    show();
    await press("start");
    await press("other");
    expect(useMapStore.getState().detectionEditing).toBe(false);
    expect(count()).toBe("–");
  });

  it("does not start for a location that was never counted", async () => {
    show(0, [{ ...site, detection: undefined }]);
    await press("start");
    expect(useMapStore.getState().detectionEditing).toBe(false);
  });

  it("keeps the review open when saving fails", async () => {
    const error = vi.spyOn(notify, "error");
    const map = show();
    useAppStore.setState({
      saveManualVehicleDetection: async () => {
        throw new Error("disk full");
      },
    });
    await press("start");
    at(map, 0);
    await press("save");
    expect(error.mock.calls[0][0]).toBe(
      "Die Fahrzeugprüfung konnte nicht gespeichert werden",
    );
    expect(count()).toBe("1");
    expect(useMapStore.getState().detectionEditing).toBe(true);
  });
});
