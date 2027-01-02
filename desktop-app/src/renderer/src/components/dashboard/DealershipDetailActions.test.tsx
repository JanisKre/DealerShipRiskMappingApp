// @vitest-environment jsdom
import { useState } from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_IMAGE_METHOD } from "@shared/risk-math";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  currentPath,
  makeBoundary,
  makeDetection,
  makeHailDetail,
  makeImage,
  makeRisk,
  makeSite,
  openMenu,
  outline,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import { DealershipDetailDialog } from "./DealershipDetailDialog";

/** The "detector" of a count that is only lot area ÷ space per vehicle. */
const AREA_ESTIMATE = "stub-area-heuristic";

type Props = Partial<Parameters<typeof DealershipDetailDialog>[0]>;

/** The dialog as a page holds it: it shows a stored site and can be closed. */
function Page({
  first,
  ...props
}: Readonly<Props & { first: string }>): React.JSX.Element {
  const [id, setId] = useState(first);
  const [open, setOpen] = useState(true);
  const d = useAppStore((s) => s.dealerships.find((x) => x.id === id));
  return (
    <DealershipDetailDialog
      dealership={d ?? null}
      open={open}
      onOpenChange={setOpen}
      onNavigate={setId}
      {...props}
    />
  );
}

async function open(
  first = "a",
  api: Partial<Window["api"]> = {},
  props: Props = {},
): Promise<ReturnType<typeof renderDashboard>> {
  const view = renderDashboard(<Page first={first} {...props} />, {
    getSettings: async () => ({}) as never,
    ...api,
  });
  await settle();
  return view;
}
const press = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
const title = (): string =>
  screen.getByRole("heading", { level: 2 }).textContent;
const tab = (name: string): string | null =>
  screen.getByRole("tab", { name }).getAttribute("aria-selected");
const figure = (label: RegExp): string =>
  pageText(screen.getByText(label).parentElement!);

beforeEach(() => {
  HTMLElement.prototype.scrollTo = vi.fn();
  HTMLElement.prototype.scrollIntoView = vi.fn();
  useAppStore.setState({
    sessionId: "s1",
    dealerships: [
      makeSite("a"),
      makeSite("b", { lat: 52, risk: makeRisk(9_000) }),
      makeSite("c", { lat: 53, risk: makeRisk(1_000) }),
    ],
  });
});

describe("the key figures", () => {
  it("give the hail EAL with its rank, the count with its image, the exposure per vehicle", async () => {
    useAppStore.setState((s) => ({
      dealerships: [
        makeSite("a", {
          detection: makeDetection({
            imagery: {
              chosen: makeImage("2026-05-01"),
              reason: "sharpest",
            } as never,
          }),
        }),
        ...s.dealerships.slice(1),
      ],
    }));
    await open();
    expect(figure(/^Erwarteter Hagelschaden/)).toContain(
      "4.032 €Schätzung · Rang 2 von 3 mit EAL",
    );
    expect(figure(/^Fahrzeuge$/)).toContain("gezählt · Luftbild 01.05.2026");
    expect(figure(/^Exposure/)).toContain("3.000.000 €Ø 25.000 € je Fahrzeug");
  });

  it("show no hail EAL for a count that is only an area estimate", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", {
          insured: true,
          hailZone: undefined,
          detection: makeDetection({
            vehicleCount: 80,
            model: AREA_ESTIMATE,
          }),
          risk: makeRisk(0, {
            ealBreakdown: {
              hail: 0,
              total: 0,
              hailDetail: makeHailDetail({
                vehicles: 0,
                exposedVehicles: 0,
                vehicleSource: "none",
              }),
            },
          }),
        }),
      ],
    });
    await open();
    expect(figure(/^Erwarteter Hagelschaden/)).not.toContain("€");
    expect(figure(/^Erwarteter Hagelschaden/)).toContain("kein Rang");
    expect(screen.getByText("Bestandsgeschäft")).toBeTruthy();
  });

  it("are empty before the analysis", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", {
          risk: undefined,
          detection: undefined,
          boundary: undefined,
          hailZone: undefined,
        }),
      ],
    });
    await open();
    expect(figure(/^Erwarteter Hagelschaden/)).toMatch(/–$/);
    expect(figure(/^Fahrzeuge$/)).toMatch(/–$/);
  });
});

describe("stepping through the sites", () => {
  it("goes forward and back with the arrows and starts over at the end", async () => {
    await open("c");
    expect(pageText()).toContain("3/3");
    press("Nächster Standort");
    expect(title()).toContain("Autohaus A");
    press("Vorheriger Standort");
    expect(title()).toContain("Autohaus C");
  });

  it("follows the order of the table it was opened from", async () => {
    await open("a", {}, { order: ["c", "a", "gone", "b"] });
    expect(pageText()).toContain("2/3");
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(title()).toContain("Autohaus B");
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(title()).toContain("Autohaus C");
  });

  it("leaves the arrow keys to the tabs and to shortcuts", async () => {
    await open();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Risiko" }), {
      key: "ArrowRight",
    });
    fireEvent.keyDown(document.body, { key: "ArrowRight", metaKey: true });
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(title()).toContain("Autohaus A");
  });

  it("stays where it is with a single site", async () => {
    useAppStore.setState({ dealerships: [makeSite("a")] });
    await open();
    expect(
      screen.queryByRole("button", { name: "Nächster Standort" }),
    ).toBeNull();
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(title()).toContain("Autohaus A");
  });
});

describe("the actions in the header", () => {
  it("show the site on the map", async () => {
    await open();
    press("Karte");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useAppStore.getState().selectedId).toBe("a");
    expect(useMapStore.getState().editing).toBe(false);
    expect(currentPath()).toBe("/");
  });

  it("open the boundary in the map's editor", async () => {
    await open();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Gelände/ }));
    await settle();
    press("Auf Karte bearbeiten");
    await settle();
    expect(useMapStore.getState().editing).toBe(true);
    expect(useMapStore.getState().layers.boundaries).toBe(true);
    expect(currentPath()).toBe("/");
  });

  it("analyse the site again and say what is going on", async () => {
    let finish = (): void => {};
    const { api } = await open("a", {
      analyzeDealership: () =>
        new Promise((resolve) => {
          finish = () =>
            resolve(
              makeSite("a", { detection: makeDetection({ vehicleCount: 7 }) }),
            );
        }),
    });
    press("Neu analysieren");
    await settle();
    expect(api.analyzeDealership.mock.calls[0][0]).toMatchObject({ id: "a" });
    const hint = /^Luftbild, Betriebsfläche, .* werden neu berechnet/;
    expect(screen.getByText(hint)).toBeTruthy();
    finish();
    await settle();
    expect(screen.queryByText(hint)).toBeNull();
    expect(figure(/^Fahrzeuge$/)).toContain("7");
  });

  it("write the report of the site, without notes unless chosen", async () => {
    const { api } = await open("a", {
      exportLocationReport: async () => ({ path: "/exporte/standort.pdf" }),
    });
    press("Bericht");
    await settle();
    expect(api.exportLocationReport).toHaveBeenCalledWith(
      expect.objectContaining({
        dealership: expect.objectContaining({ id: "a" }),
        locale: "de",
        sessionId: "s1",
        includeNotes: false,
      }),
    );
    expect(screen.getByText("Bericht gespeichert: standort.pdf")).toBeTruthy();
  });

  it("say when the report failed", async () => {
    await open("a", {
      exportLocationReport: async () => {
        throw new Error("disk full");
      },
    });
    press("Bericht");
    await settle();
    expect(
      screen.getByText("Bericht konnte nicht erstellt werden"),
    ).toBeTruthy();
    expect(screen.getByText("disk full")).toBeTruthy();
  });

  it("link to the place on two public maps", async () => {
    await open();
    openMenu(screen.getByRole("button", { name: "Weitere Aktionen" }));
    const href = (name: string): string =>
      screen.getByRole("menuitem", { name }).getAttribute("href")!;
    expect(new URL(href("Google Maps")).searchParams.get("query")).toBe(
      "Autohaus A, Musterweg 1, 01219 Dresden",
    );
    expect(href("OpenStreetMap")).toBe(
      "https://www.openstreetmap.org/?mlat=51&mlon=13#map=18/51/13",
    );
  });

  it("delete the site only after a second yes", async () => {
    useAppStore.setState({ dealerships: [makeSite("weg")] });
    await open("weg");
    const ask = async (): Promise<HTMLElement> => {
      openMenu(screen.getByRole("button", { name: "Weitere Aktionen" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "Löschen" }));
      await settle();
      return screen.getByRole("dialog", { name: "Standort löschen?" });
    };
    let dialog = await ask();
    expect(pageText(dialog)).toContain("„Autohaus WEG“ wird mit Analyse");
    fireEvent.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
    await settle();
    expect(useAppStore.getState().dealerships).toHaveLength(1);
    dialog = await ask();
    fireEvent.click(within(dialog).getByRole("button", { name: "Löschen" }));
    await settle();
    expect(useAppStore.getState().dealerships).toHaveLength(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("open the correction of the address", async () => {
    await open();
    openMenu(screen.getByRole("button", { name: "Weitere Aktionen" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Adresse oder/ }));
    await settle();
    expect(
      screen.getByRole("dialog", { name: "Adresse oder Position korrigieren" }),
    ).toBeTruthy();
  });

  it("say when a confirmed boundary cannot be stored", async () => {
    useAppStore.setState({
      confirmBoundary: async () => {
        throw new Error("disk full");
      },
    });
    await open();
    press("Grenze bestätigen");
    await settle();
    expect(pageText()).toContain("disk full");
    expect(
      screen.getByRole("button", { name: "Grenze bestätigen" }),
    ).toHaveProperty("disabled", false);
  });
});

describe("the notices", () => {
  const notice = (name: string): HTMLElement =>
    screen.getByText(name).closest<HTMLElement>('[data-slot="alert"]')!;

  it("lead from a boundary to check to the site tab", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", { boundary: makeBoundary({ reviewRequired: true }) }),
      ],
    });
    await open();
    expect(tab("Risiko")).toBe("true");
    press("Zur Grenze");
    expect(tab("Gelände & Fahrzeuge")).toBe("true");
  });

  it("name the other site on the same lot", async () => {
    useAppStore.setState({
      dealerships: [makeSite("a"), makeSite("b", { lat: 51.0001 })],
    });
    await open();
    expect(
      pageText(notice("Gleiches Gelände wie ein anderer Standort")),
    ).toContain("überdeckt sich weitgehend mit: Autohaus B");
  });

  it("offer a new analysis when there was no image", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", {
          detection: makeDetection({
            vehicleCount: 0,
            evidence: {
              source: "Aerial imagery",
              retrievedAt: "2027-01-01T00:00:00.000Z",
              method: NO_IMAGE_METHOD,
              confidence: 0,
              fallbackUsed: true,
              limitations: [],
            },
          }),
        }),
      ],
    });
    const { api } = await open("a", {
      analyzeDealership: async () => makeSite("a"),
    });
    const text = "Fahrzeuge nicht gezählt: Luftbild nicht verfügbar";
    fireEvent.click(
      within(notice(text)).getByRole("button", { name: "Neu analysieren" }),
    );
    await settle();
    expect(api.analyzeDealership).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(text)).toBeNull();
  });

  it("lead from a missing detector to the settings", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", {
          detection: makeDetection({ model: AREA_ESTIMATE }),
        }),
      ],
    });
    await open();
    press("Fahrzeugerkennung einrichten");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(currentPath()).toBe("/settings");
  });

  it("open the image history for an old image and keep it in view", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", {
          detection: makeDetection({
            imagery: { chosen: makeImage("2020-05-01") } as never,
          }),
        }),
      ],
    });
    await open("a", {
      stockSeries: async () => ({ scenes: [], discoveredAt: null, job: null }),
    });
    expect(pageText(notice("Luftbild ist 6 Jahre alt"))).toContain(
      "In der Bildreihe",
    );
    press("Bildreihe ansehen");
    await settle(250);
    expect(tab("Gelände & Fahrzeuge")).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "Bildreihe und weitere Bilder" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
  });
});

describe("a review run", () => {
  const queue = (): void =>
    useAppStore.setState({
      dealerships: ["a", "b"].map((id, i) =>
        makeSite(id, {
          lat: 51 + i,
          boundary: makeBoundary({
            reviewRequired: true,
            polygon: outline(13, 51 + i),
          }),
        }),
      ),
    });

  it("skips within the queue and pauses at the site being corrected", async () => {
    queue();
    const onPause = vi.fn();
    await open(
      "a",
      {},
      { review: { ids: ["a", "b"], onFinish: vi.fn(), onPause } },
    );
    expect(pageText()).toContain("Standort 1 von 2 · 0 erledigt");
    press("Überspringen");
    expect(title()).toContain("Autohaus B");
    press("Grenze korrigieren");
    await settle();
    expect(onPause).toHaveBeenCalledWith("b");
    expect(useMapStore.getState().editing).toBe(true);
    expect(currentPath()).toBe("/");
  });

  it("finishes after the last open site", async () => {
    queue();
    const onFinish = vi.fn();
    await open("a", {}, { review: { ids: ["a", "b"], onFinish } });
    press(/^Grenze bestätigen · weiter/);
    await settle();
    expect(title()).toContain("Autohaus B");
    expect(onFinish).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Enter" });
    await settle();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(
      useAppStore
        .getState()
        .dealerships.every((d) => d.boundary?.confirmedAt != null),
    ).toBe(true);
  });
});

describe("the contract tab", () => {
  it("shows what OpenStreetMap knows and stores the website found", async () => {
    const { api } = await open("a", {
      getOsmDetails: async () => ({
        website: "https://www.autohaus-a.example",
        phone: "0351 000000",
        brand: "Beispielmarke",
      }),
    });
    expect(api.getOsmDetails).toHaveBeenCalledWith(
      51,
      13,
      "Autohaus A",
      "Musterweg 1, 01219 Dresden",
    );
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Vertrag/ }));
    await settle();
    expect(
      screen
        .getByRole("link", { name: /autohaus-a\.example/ })
        .getAttribute("href"),
    ).toContain("https://www.autohaus-a.example");
    expect(pageText()).toContain("0351 000000");
    expect(useAppStore.getState().dealerships[0]).toMatchObject({
      websiteSource: "osm",
    });
  });
});
