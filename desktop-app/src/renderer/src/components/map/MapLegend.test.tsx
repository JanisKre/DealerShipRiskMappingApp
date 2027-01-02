// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import type { BuildingOverlay } from "@shared/building-overlay";
import { useMapStore } from "@renderer/store/mapStore";
import {
  lot,
  makeArchived,
  makeChoice,
  makeImage,
  plain,
} from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { MapLegend } from "./MapLegend";

type Props = ComponentProps<typeof MapLegend>;
const openLegend = (props: Props = {}): void => {
  renderWithProviders(<MapLegend {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Legende" }));
};
const text = (): string => plain(document.body.textContent);
const unfold = (name: string): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
/** Value beside a label in the image details. */
const detail = (label: string): string | null => {
  const term = screen.queryByText(label, { selector: "dt" });
  return term ? plain(term.nextElementSibling!.textContent) : null;
};
const GREY = "Grau: im aktuellen Kartenausschnitt nicht vorhanden.";

describe("the legend", () => {
  it("is folded first and reports when it opens", () => {
    const opened = vi.fn();
    const { rerender } = renderWithProviders(
      <MapLegend onOpenChange={opened} />,
    );
    expect(text()).not.toContain("Hagelzone");
    fireEvent.click(screen.getByRole("button", { name: "Legende" }));
    expect(opened).toHaveBeenLastCalledWith(true);
    expect(text()).toContain("Hagelzone");
    // The layer panel was opened over it.
    rerender(<MapLegend onOpenChange={opened} foldWhen />);
    expect(opened).toHaveBeenLastCalledWith(false);
  });

  it("lists everything as present while nothing is in view", () => {
    openLegend({
      present: {
        hailZones: [],
        business: [],
        boundarySources: [],
        vehicles: false,
      },
    });
    expect(text()).not.toContain(GREY);
    for (const entry of ["Manuell angepasst", "Bestandsgeschäft", "Fahrzeug"])
      expect(text()).toContain(entry);
    expect(text()).not.toContain("Kumulation");
  });

  it("greys what the locations in view do not use", () => {
    openLegend({
      present: {
        hailZones: [3],
        business: ["new"],
        boundarySources: ["manual"],
        vehicles: true,
      },
    });
    expect(text()).toContain(GREY);
    const muted = (label: string): boolean =>
      screen.getByText(label).closest("[class*='text-muted-foreground']") !=
      null;
    expect([muted("Zone 3"), muted("Zone 4")]).toEqual([false, true]);
    expect(muted("Bestandsgeschäft")).toBe(true);
    expect(muted("Neugeschäft (+)")).toBe(false);
    expect(muted("Manuell angepasst")).toBe(false);
    expect(muted("Fahrzeug")).toBe(false);
  });

  it("explains the colours of the detection score", () => {
    useMapStore.getState().setDetectionDisplay({ color: "confidence" });
    openLegend();
    expect(text()).toContain("Fahrzeuge nach Erkennungssicherheit");
    for (const band of ["ab 60 %", "40 bis 60 %", "unter 40 %"])
      expect(text()).toContain(band);
  });

  it("explains the buildings and where they come from", () => {
    const ring = lot().coordinates[0] as [number, number][];
    const overlay: BuildingOverlay = {
      buildings: [
        { ring, source: "osm", role: "roof" },
        { ring, source: "heights", role: "canopy" },
      ],
      sources: {
        tiles: "answered",
        state: "answered",
        osm: "answered",
        heights: "answered",
      },
      stateName: "Musterland",
      attributions: [],
      vehiclesOnRoofs: 0,
      truncated: false,
      radiusM: 100,
    };
    openLegend({
      buildings: { overlay, loading: false },
      roofMask: { removed: 3 },
    });
    expect(text()).toContain("Dach, Treffer entfernt");
    expect(text()).toContain("Vordach oder Dachüberstand");
    unfold("Quellen und Anzahl");
    expect(text()).toContain("OpenStreetMap");
    expect(text()).toContain("3 Treffer auf Dächern entfernt");
  });

  it("mentions no canopies where there are none", () => {
    openLegend({
      buildings: { overlay: null, loading: true },
      showClusterNote: true,
    });
    expect(text()).toContain("Gebäude (Dachmaske)");
    expect(text()).not.toContain("Vordach");
  });
});

describe("the image at the map centre", () => {
  it("is being looked up at first", () => {
    openLegend({ showImagery: true, imagery: null });
    expect(text()).toContain("Metadaten werden geladen…");
  });

  it("says what it is, how old, and why it was chosen", () => {
    vi.useFakeTimers({ now: new Date("2027-01-02T12:00:00Z") });
    const older = makeImage({
      id: "esri",
      kind: "esri",
      label: "Esri World Imagery",
      capturedAt: null,
      resolutionM: 0.5,
    });
    const chosen = makeImage({ capturedAt: "2020-06-01" });
    openLegend({
      showImagery: true,
      otherLevelShown: true,
      imagery: makeChoice(chosen, { candidates: [chosen, older] }),
    });
    expect(detail("Aufnahme")).toBe("01.06.20206 Jahre alt");
    expect(text()).toContain("auf einer feineren Zoomstufe gezählt");
    unfold("Weitere Bilddetails");
    expect(detail("Auflösung")).toBe("0,2 m");
    expect(detail("Zoomstufe")).toBe("19");
    expect(detail("Datumsquelle")).toBe("Bildflugdatum lt. Landesvermessung");
    expect(detail("Quellenvermerk")).toBe("© Musterland");
    expect(detail("Auswahl")).toContain("neueste Quelle");
    const others = screen.getByRole("list");
    expect(plain(within(others).getByRole("listitem").textContent)).toBe(
      "Esri World Imagery: Datum unbekannt · 0,5 m",
    );
  });

  it("gives the provider's own data for an archived Esri image", () => {
    openLegend({
      showImagery: true,
      imagery: makeChoice(
        makeArchived(12, "2021-05-01", {
          resolutionM: 0.3,
          esri: {
            provider: "esri",
            zoom: 19,
            available: true,
            capturedAt: "2021-05-01",
            resolutionM: 0.3,
            source: "Musterbild GmbH",
            description: "WV02",
            collection: "Muster",
            accuracyM: 4.5,
            minZoom: 15,
            maxZoom: 20,
            mosaicResolutionM: 0.5,
            release: "R12",
          },
        }),
        { reason: "pinned-version" },
      ),
    });
    unfold("Weitere Bilddetails");
    expect(detail("Anbieter")).toBe("Musterbild GmbH");
    expect(detail("Sensor")).toBe("WorldView-2 (WV02)");
    expect(detail("Auflösung")).toBe("0,3 m (im Mosaik 0,5 m)");
    expect(detail("Lagegenauigkeit")).toBe("± 4,5 m");
    expect(detail("Zoomstufe")).toBe("19 (Quelle für z15–20)");
    expect(detail("Wayback-Version")).toBe("16.03.2022");
    expect(detail("Esri-Release")).toBe("R12");
    expect(detail("Quellenvermerk")).toBeNull();
  });

  it("says that an own source has no image here", () => {
    const esri = makeImage({ id: "esri", kind: "esri", label: "Esri" });
    openLegend({
      showImagery: true,
      imagery: makeChoice(esri, {
        fallbackFrom: { label: "Mein WMS", gap: "blank" },
        unavailable: [
          { id: "state-YY", label: "DOP Beispielland", gap: "blank" },
        ],
      }),
    });
    expect(text()).toContain(
      "Die eigene Quelle „Mein WMS“ liefert hier kein Bild",
    );
    expect(text()).toContain("„DOP Beispielland“ liefert hier kein Bild");
  });

  it("knows no date for an own source", () => {
    openLegend({
      showImagery: true,
      imagery: makeChoice(
        makeImage({
          id: "custom",
          kind: "custom",
          capturedAt: null,
          dateSource: "none",
        }),
      ),
    });
    expect(detail("Aufnahme")).toBe("Datum unbekannt");
    unfold("Weitere Bilddetails");
    expect(text()).toContain("stellt keine Bildmetadaten bereit");
    expect(detail("Zoomstufe")).toBeNull();
  });
});
