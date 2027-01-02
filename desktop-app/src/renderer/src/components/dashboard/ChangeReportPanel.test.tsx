// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ImageryCandidate,
  ImagerySelection,
} from "@shared/imagery-sources";
import type { RadarHailResult } from "@shared/radar-hail";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import {
  makeBoundary,
  makeDetection,
  makeImage,
  makeSite,
  NOW,
  outline,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import { ChangeReportPanel } from "./ChangeReportPanel";

const selection = (chosen: ImageryCandidate): ImagerySelection => ({
  mode: "auto",
  chosen,
  reason: "newest",
  candidates: [chosen],
  toleranceDays: 365,
  resolvedAt: NOW,
});
const radar = (date?: string): RadarHailResult => ({
  days: date
    ? [
        {
          date,
          hailClass: "large",
          firstAt: `${date}T12:00:00Z`,
          lastAt: `${date}T12:05:00Z`,
          distanceKm: 0,
          maxDbz: 60,
          steps: 1,
        },
      ]
    : [],
  archiveFrom: null,
  archiveTo: null,
  steps: 0,
  radiusKm: 1,
  synced: true,
  syncing: false,
  evidence: {
    source: "DWD",
    retrievedAt: "2027-01-01T00:00:00.000Z",
    method: "radar",
    confidence: 0.5,
    fallbackUsed: false,
    limitations: [],
  },
});
/** The image in use when the site was counted, and a newer official one. */
const COUNTED = makeImage("2026-05-01", { kind: "esri" });
const NEWER = makeImage("2026-09-01", {
  kind: "state-dop",
  label: "DOP Musterland",
});
const site = (
  id: string,
  more: Partial<AnalyzedDealership> = {},
): AnalyzedDealership =>
  makeSite(id, {
    // On a lot of its own: a shared one would be a review point.
    boundary: makeBoundary({ polygon: outline(13, more.lat) }),
    detection: makeDetection({ imagery: selection(COUNTED) }),
    ...more,
  });

async function open(
  sites: AnalyzedDealership[],
  api: Partial<Window["api"]> = {},
): Promise<{
  api: ReturnType<typeof renderDashboard>["api"];
  onSelect: ReturnType<typeof vi.fn>;
}> {
  useAppStore.setState({ sessionId: "s1", dealerships: sites });
  const onSelect = vi.fn();
  function Live(): React.JSX.Element {
    return (
      <ChangeReportPanel
        dealerships={useAppStore((s) => s.dealerships)}
        onSelect={onSelect}
      />
    );
  }
  const view = renderDashboard(<Live />, {
    getSettings: async () => ({}) as never,
    selectImagery: async () => selection(COUNTED),
    radarHail: async () => radar(),
    ...api,
  });
  await settle();
  return { api: view.api, onSelect };
}
async function check(): Promise<void> {
  fireEvent.click(screen.getByRole("button", { name: "Änderungen prüfen" }));
  await settle();
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("the changes since the analysis", () => {
  it("are looked up only on request, for analysed sites", async () => {
    const { api } = await open([site("a"), site("neu", { risk: undefined })]);
    expect(api.radarHail).not.toHaveBeenCalled();
    await check();
    expect(api.radarHail.mock.calls).toEqual([[51, 13]]);
    expect(
      screen.getByText("Keine Änderungen seit der letzten Analyse gefunden."),
    ).toBeTruthy();
  });

  it("name hail, a newer image and open points, and open the site", async () => {
    const sites = [
      site("bild", { lat: 48 }),
      site("hagel", { lat: 52 }),
      site("grenze", {
        lat: 53,
        boundary: makeBoundary({
          reviewRequired: true,
          polygon: outline(13, 53),
        }),
      }),
    ];
    const { onSelect } = await open(sites, {
      selectImagery: async (lat) => selection(lat === 48 ? NEWER : COUNTED),
      radarHail: async (lat) => radar(lat === 52 ? "2026-12-20" : undefined),
    });
    await check();
    expect(pageText()).toContain(
      "3 von 3 Standorten mit Änderungen · Radar-Hagel 1 · neueres Luftbild 1 · offene Prüfpunkte 1",
    );
    const rows = screen.getAllByRole("listitem").map((li) => pageText(li));
    // Hail first, then the image, then what is only open.
    expect(rows).toEqual([
      "Autohaus HAGELRadar-Hagel am 20.12.2026 (Großhagel)",
      "Autohaus BILDneueres Luftbild DOP Musterland vom 01.09.2026 (gezählt auf 01.05.2026)",
      "Autohaus GRENZE1 offener Prüfpunkt",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Autohaus BILD/ }));
    expect(onSelect).toHaveBeenCalledWith(sites[0]);
  });

  it("leave out hail from before the analysis", async () => {
    await open([site("a")], { radarHail: async () => radar("2026-11-30") });
    await check();
    expect(screen.queryByRole("listitem")).toBeNull();
  });

  it("count the sites for which nothing could be asked", async () => {
    const offline = async (): Promise<never> => {
      throw new Error("offline");
    };
    await open([site("a")], { selectImagery: offline, radarHail: offline });
    await check();
    expect(
      screen.getByText(
        "Für 1 Standort konnten weder Luftbild noch Radar abgefragt werden.",
      ),
    ).toBeTruthy();
  });

  it("show eight sites at first", async () => {
    await open(
      Array.from({ length: 9 }, (_, i) => site(`s${i}`, { lat: 45 + i })),
      { radarHail: async () => radar("2026-12-20") },
    );
    await check();
    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Alle 9 anzeigen" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(9);
    fireEvent.click(screen.getByRole("button", { name: "Weniger anzeigen" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(8);
  });

  it("can be stopped, and then show no half report", async () => {
    const waiting: Array<() => void> = [];
    const { api } = await open(
      Array.from({ length: 9 }, (_, i) => site(`s${i}`, { lat: 45 + i })),
      {
        radarHail: () =>
          new Promise((resolve) => {
            waiting.push(() => resolve(radar("2026-12-20")));
          }),
      },
    );
    await check();
    expect(screen.getByText("0 von 9 Standorten geprüft")).toBeTruthy();
    // Four at a time, to spare the services.
    expect(api.radarHail).toHaveBeenCalledTimes(4);
    fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    for (const answer of waiting) answer();
    await settle();
    expect(api.radarHail).toHaveBeenCalledTimes(4);
    expect(screen.queryByRole("listitem")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Änderungen prüfen" }),
    ).toHaveProperty("disabled", false);
  });
});
