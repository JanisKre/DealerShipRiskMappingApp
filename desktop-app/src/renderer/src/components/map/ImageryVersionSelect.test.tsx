// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ImageryTimeline } from "@shared/imagery-wayback";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  makeArchived,
  makeImage,
  makeScene,
  makeSeries,
  makeSite,
  openMenu,
  plain,
  settle,
} from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ImageryVersionSelect } from "./ImageryVersionSelect";
import type { RecountImage } from "./useMapImagery";

const site = makeSite("a");
const counted = makeImage({ id: "dop:XX", capturedAt: "2023-05-01" });
const auto = makeImage({
  id: "esri:z19",
  kind: "esri",
  label: "Esri World Imagery",
  capturedAt: "2026-04-01",
});
const y25 = makeArchived(15, "2025-06-10");
const y19 = makeArchived(9, "2019-06-10");
const timeline: ImageryTimeline = {
  // Out of order on purpose: the list sorts by capture date.
  candidates: [y19, y25, auto],
  zoom: 19,
  truncated: false,
};

type Props = ComponentProps<typeof ImageryVersionSelect>;

function show(
  more: Partial<Props> = {},
  api?: Partial<Window["api"]>,
): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(
    <ImageryVersionSelect
      timeline={timeline}
      loading={false}
      stale={false}
      countedImagery={null}
      autoImagery={auto}
      pinnedImage={null}
      selectedId={null}
      selectedOffImage={null}
      {...more}
    />,
    { api },
  );
}

const field = (): HTMLElement =>
  screen.getByRole("combobox", { name: /^Bildstand/ });
const options = (): string[] =>
  screen.getAllByRole("option").map((o) => plain(o.textContent));
const text = (): string => plain(document.body.textContent);
const choose = (name: RegExp): void => {
  openMenu(field());
  fireEvent.keyDown(screen.getByRole("option", { name }), { key: "Enter" });
};

describe("the list of image versions", () => {
  it("offers the automatic image and the archive, newest capture first", () => {
    show();
    expect(field().textContent).toBe("Automatisch");
    expect(text()).toContain("2 Esri-Bilder an der Kartenmitte");
    openMenu(field());
    const shown = options();
    expect(shown).toHaveLength(3);
    expect(shown[0]).toMatch(/^Automatisch.*2026.*Esri World Imagery$/);
    expect(shown[1]).toMatch(/2025.*Esri-Version vom \S*2025/);
    expect(shown[2]).toMatch(/2019.*Esri-Version vom \S*2019/);
  });

  it("pins the version picked for the selected site and releases it again", () => {
    useAppStore.setState({ dealerships: [site] });
    show({ selectedId: "a" });
    choose(/2019/);
    expect(useMapStore.getState().pinnedWayback).toEqual(y19.wayback);
    expect(useMapStore.getState().pinnedForSite).toBe("a");

    fireEvent.click(screen.getByRole("button", { name: "Zurücksetzen" }));
    expect(useMapStore.getState().pinnedWayback).toBeNull();
    expect(screen.queryByRole("button", { name: "Zurücksetzen" })).toBeNull();
  });

  it("switches between the counted and the automatic image", () => {
    show({ countedImagery: counted });
    expect(field().textContent).toBe("Bild der Fahrzeugzählung");
    expect(text()).toMatch(/Angezeigt:.*2023.*DOP20 Musterland/);
    choose(/^Automatisch/);
    expect(useMapStore.getState().useCountedImage).toBe(false);
    expect(field().textContent).toBe("Automatisch");
    choose(/^Bild der Fahrzeugzählung/);
    expect(useMapStore.getState().useCountedImage).toBe(true);
  });

  it("lists one entry when the counted image is the automatic one", () => {
    show({ countedImagery: auto });
    openMenu(field());
    expect(options()[0]).toMatch(/^Automatisch \(Bild der Fahrzeugzählung\)/);
    expect(options()).toHaveLength(3);
  });

  it("names the pinned version by capture date once it is known", () => {
    useMapStore.getState().setPinnedWayback(y19.wayback!);
    const { unmount } = show();
    // Until then by the day Esri published it.
    expect(field().textContent).toMatch(/^Archiv · .*2019/);
    expect(text()).toContain("Angezeigt:wird ermittelt…");
    unmount();
    show({ pinnedImage: makeArchived(9, "2018-08-20") });
    expect(field().textContent).toMatch(/^Archiv · .*2018/);
  });

  it("still lists a pinned version that the archive list does not have", () => {
    useMapStore
      .getState()
      .setPinnedWayback({ release: 3, publishedAt: "2013-03-16" });
    show({ pinnedImage: makeArchived(3, "2012-07-01") });
    openMenu(field());
    expect(
      options().some((o) => /2012.*Esri-Version vom \S*2013/.test(o)),
    ).toBe(true);
  });
});

describe("what the archive list says about itself", () => {
  it.each([
    [
      "asks to zoom in where no archive is looked up",
      { timeline: null },
      "Ab Zoomstufe 15 lassen sich ältere Esri-Bilder wählen.",
    ],
    [
      "says that it is searching",
      { timeline: null, loading: true },
      "Archivbilder werden gesucht…",
    ],
    [
      "says that there are no older images here",
      { timeline: { ...timeline, candidates: [] } },
      "An der Kartenmitte gibt es keine älteren Esri-Bilder.",
    ],
  ] satisfies [string, Partial<Props>, string][])(
    "%s",
    (_name, props, line) => {
      show(props);
      expect(text()).toContain(line);
    },
  );

  it("does not let you pick from the list of the previous place", () => {
    show({ stale: true });
    expect(text()).toContain("Die Liste gilt noch für die vorige Kartenmitte");
    openMenu(field());
    const [automatic, ...archive] = screen.getAllByRole("option");
    expect(automatic.getAttribute("aria-disabled")).not.toBe("true");
    for (const entry of archive)
      expect(entry.getAttribute("aria-disabled")).toBe("true");
  });
});

describe("the image and the vehicles drawn on it", () => {
  it("warns that the dots were counted on another image", () => {
    const { unmount } = show({ selectedOffImage: counted });
    expect(text()).toMatch(/Die Fahrzeugpunkte sind blass.*2023/);
    unmount();
    useMapStore.getState().setLayers({ detections: false });
    show({ selectedOffImage: counted });
    expect(text()).not.toContain("Die Fahrzeugpunkte sind blass");
  });

  it("shows the counts of the site's series and its state flights", async () => {
    const flight = makeImage({
      id: "nw-2010",
      label: "Historische DOP 2010",
      capturedAt: "2010-05-02",
      archive: true,
    });
    const uncounted = { ...flight, id: "nw-2006", capturedAt: "2006-05-02" };
    useAppStore.setState({ sessionId: "s1", dealerships: [site] });
    useMapStore.getState().setPinnedWayback(y25.wayback!, "a");
    show(
      { selectedId: "a" },
      {
        stockSeries: async () =>
          makeSeries(
            makeScene(y25, 31),
            makeScene(flight, 12),
            makeScene(uncounted, 0, { status: "queued" }),
          ),
      },
    );
    await settle();
    expect(text()).toContain("Bild 1 von 3 des Standorts");
    openMenu(field());
    expect(screen.getByRole("option", { name: /31 Fahrzeuge/ })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("option", { name: /12 Fahrzeuge/ }), {
      key: "Enter",
    });
    expect(useMapStore.getState().pinnedArchive).toEqual(flight);
    expect(field().textContent).toMatch(/^Landesarchiv · .*2010/);
  });

  it("offers to count on the shown image and to try thresholds on it", () => {
    const target: RecountImage = {
      siteId: "a",
      wayback: null,
      candidate: auto,
      counted,
      modelMissing: false,
    };
    useAppStore.setState({ dealerships: [site] });
    const preview = { name: "Erkennungsschwelle prüfen" };
    const { unmount } = show({
      selectedId: "a",
      recountImage: target,
      previewImage: target,
    });
    expect(screen.getByRole("button", preview)).toBeTruthy();
    expect(screen.getByRole("button", { name: /neu zählen/ })).toBeTruthy();
    unmount();
    // The count could end on another image: no preview "on this image".
    show({ selectedId: "a", previewImage: { ...target, uncertain: true } });
    expect(screen.queryByRole("button", preview)).toBeNull();
  });
});
