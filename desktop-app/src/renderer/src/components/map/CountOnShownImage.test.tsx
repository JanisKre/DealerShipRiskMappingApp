// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  editableSites,
  makeArchived,
  makeDetection,
  makeImage,
  makeSite,
  plain,
  settle,
} from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { CountOnShownImage } from "./CountOnShownImage";

const site = makeSite("a");
const target = {
  siteId: "a",
  wayback: { release: 12, publishedAt: "2022-03-16", zoom: 19 },
  candidate: makeArchived(12, "2021-05-01"),
  counted: makeImage(),
  modelMissing: false,
};
type Counted = Awaited<
  ReturnType<ReturnType<typeof useAppStore.getState>["countVehiclesOnImage"]>
>;
const previous = {
  detection: makeDetection(),
  risk: site.risk,
  boundary: site.boundary,
};
const counted: Counted = {
  from: 42,
  to: 30,
  ealBefore: 12_000,
  ealAfter: null,
  roofRemoved: null,
  image: target.candidate,
  previous,
};

const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};
const count = vi.fn<() => Promise<Counted>>();
const countIt = async (): Promise<void> => {
  await press("Fahrzeuge neu zählen");
  await press("Zählen und ersetzen");
};

beforeEach(() => {
  count.mockReset().mockResolvedValue(counted);
  editableSites(site);
  useAppStore.setState({ countVehiclesOnImage: count });
  renderWithProviders(<CountOnShownImage target={target} />);
});

describe("counting on the image in view", () => {
  it("names the concern first and counts only after a yes", async () => {
    await press("Fahrzeuge neu zählen");
    expect(screen.getByRole("dialog").textContent).toContain(
      "Es ist älter als das Bild der jetzigen Zählung",
    );
    await press("Abbrechen");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(count).not.toHaveBeenCalled();
    await countIt();
    expect(count).toHaveBeenCalledWith("a", target.wayback);
  });

  it("says what changed, shows the vehicles and can be undone", async () => {
    const success = vi.spyOn(notify, "success");
    const info = vi.spyOn(notify, "info");
    const restore = vi.fn(async () => true);
    useAppStore.setState({ restoreVehicleCount: restore });
    useMapStore.getState().setLayers({ detections: false });
    await countIt();
    const [title, options] = success.mock.calls[0];
    expect(title).toBe("Auf diesem Bild gezählt: 30 Fahrzeuge (vorher 42)");
    expect(plain(options?.description as string)).toBe(
      "Hagel-EAL: 12.000 € → keine.",
    );
    expect(useMapStore.getState().layers.detections).toBe(true);

    const { onClick } = options?.action as unknown as { onClick: () => void };
    onClick();
    await settle();
    expect(restore).toHaveBeenCalledWith("a", previous);
    expect(success).toHaveBeenLastCalledWith(
      "Vorherige Zählung wiederhergestellt",
    );
    // The boundary was changed in between: nothing to go back to.
    restore.mockResolvedValue(false);
    onClick();
    await settle();
    expect(info.mock.calls[0][0]).toMatch(/^Nicht rückgängig gemacht/);
  });

  it("says why nothing was stored", async () => {
    const info = vi.spyOn(notify, "info");
    const error = vi.spyOn(notify, "error");
    count.mockResolvedValueOnce({ skipped: "busy" });
    await countIt();
    expect(info.mock.calls[0][0]).toContain("läuft schon eine Zählung");
    count.mockRejectedValueOnce(new Error("offline"));
    await countIt();
    expect(error.mock.calls[0][0]).toBe(
      "Zählung auf diesem Bild fehlgeschlagen",
    );
    expect(useAppStore.getState().dealerships[0].detection).toEqual(
      makeDetection(),
    );
  });
});
