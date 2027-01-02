// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AnalyzedDealership,
  DealershipChange,
  NatCatAssessment,
  OsmDetails,
} from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import {
  makeDetection,
  makeRisk,
  makeSite,
  NOW,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import { BoundaryPeriodsEditor } from "../BoundaryPeriodsEditor";
import { NotesSection } from "./ContractSections";
import { HistorySection } from "./HistorySection";
import { OsmDetailsSection, useOsmDetails, WebsiteRow } from "./SiteLinks";
import { ModelConfidenceSummary, NatCatSection } from "./SourcesSections";
import { VehiclePanel } from "./VehiclePanel";

const stored = (): AnalyzedDealership => useAppStore.getState().dealerships[0];
const press = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};

/** Renders a section for the stored site, as the detail dialog does. */
function show(
  site: Partial<AnalyzedDealership>,
  section: (d: AnalyzedDealership) => React.JSX.Element,
  api: Partial<Window["api"]> = {},
): ReturnType<typeof renderDashboard> {
  useAppStore.setState({ dealerships: [makeSite("a", site)] });
  function Live(): React.JSX.Element {
    return section(useAppStore((s) => s.dealerships[0]));
  }
  return renderDashboard(<Live />, api);
}
const failToSave = async (): Promise<never> => {
  throw new Error("disk full");
};

beforeEach(() => {
  useAppStore.setState({ sessionId: "s1" });
});

describe("the website of a site", () => {
  const row = (
    site: Partial<AnalyzedDealership> = {},
    found?: string,
    detecting = false,
  ): ReturnType<typeof renderDashboard> =>
    show(site, (d) => (
      <WebsiteRow d={d} detectedWebsite={found} detecting={detecting} />
    ));

  it("is typed in and then belongs to the user", async () => {
    row();
    expect(screen.getByText("Keine Website gefunden")).toBeTruthy();
    press("Website hinzufügen");
    const field = screen.getByRole("textbox", {
      name: "Website des Autohauses",
    });
    fireEvent.change(field, { target: { value: "nicht gültig" } });
    press("Website speichern");
    await settle();
    expect(screen.getByRole("alert").textContent).toContain(
      "gültige Webadresse",
    );
    expect(stored().website).toBeUndefined();
    fireEvent.change(field, { target: { value: "www.autohaus-a.example" } });
    expect(screen.queryByRole("alert")).toBeNull();
    press("Website speichern");
    await settle();
    expect(stored().websiteSource).toBe("manual");
    expect(screen.getByRole("link").getAttribute("href")).toContain(
      "https://www.autohaus-a.example",
    );
    expect(screen.getByText("manuell hinterlegt")).toBeTruthy();
  });

  it("can be given back to the automatic lookup", async () => {
    row(
      { website: "https://alt.example/", websiteSource: "import" },
      "https://neu.example/",
    );
    await settle();
    // An imported link is not overwritten by the one OpenStreetMap has.
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "https://alt.example/",
    );
    expect(screen.getByText("aus der Importdatei")).toBeTruthy();
    press("Automatisch verwenden");
    await settle();
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "https://neu.example/",
    );
    expect(stored().websiteSource).toBe("osm");
  });

  it("is removed when the field is emptied, and kept on a cancel", async () => {
    row({ website: "https://alt.example/", websiteSource: "manual" });
    press("Bearbeiten");
    press("Abbrechen");
    expect(stored().website).toBe("https://alt.example/");
    press("Bearbeiten");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " " } });
    press("Website speichern");
    await settle();
    expect(stored().website).toBeUndefined();
  });

  it("is being looked for", () => {
    row({}, undefined, true);
    expect(screen.getByText("Website wird gesucht…")).toBeTruthy();
  });

  it("says when it cannot be saved", async () => {
    row();
    useAppStore.setState({ saveSession: failToSave });
    press("Website hinzufügen");
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "www.autohaus-a.example" },
    });
    press("Website speichern");
    await settle();
    expect(screen.getByText("Speichern fehlgeschlagen")).toBeTruthy();
  });
});

describe("what OpenStreetMap knows", () => {
  const facts = (details: OsmDetails | null, loading = false): string => {
    renderDashboard(<OsmDetailsSection details={details} loading={loading} />);
    return pageText();
  };

  it("is listed in full", () => {
    const text = facts({
      phone: "0351 000000",
      email: "post@autohaus-a.example",
      openingHours: "Mo-Fr 08:00-18:00",
      brand: "Beispielmarke",
      operator: "Beispielgruppe",
      secondHand: "only",
      vehicleServices: ["repairs", "tyres"],
    });
    expect(text).toContain("Aus OpenStreetMap");
    expect(text).toContain("0351 000000");
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "mailto:post@autohaus-a.example",
    );
    expect(text).toContain("Mo-Fr 08:00-18:00");
    expect(text).toContain("Betreiber: Beispielgruppe");
    expect(text).toContain("Nur Gebrauchtwagen (OSM)");
    expect(text).toContain("Werkstattleistungen: repairs, tyres");
  });

  it("does not repeat an operator named like the brand", () => {
    const text = facts({
      brand: "Marke",
      operator: "Marke",
      secondHand: "yes",
    });
    expect(text).not.toContain("Betreiber");
    expect(text).toContain("Auch Gebrauchtwagen (OSM)");
  });

  it("is left out without any of these facts", () => {
    expect(facts({ website: "https://a.example" })).not.toContain(
      "OpenStreetMap",
    );
  });

  it("is announced while it loads", () => {
    expect(facts(null, true)).toContain("OSM-Infos werden geladen…");
  });

  it("is simply missing when the lookup fails", async () => {
    function Lookup(): React.JSX.Element {
      const { details, loading } = useOsmDetails(51, 13, "Autohaus A");
      return <output>{loading ? "loading" : JSON.stringify(details)}</output>;
    }
    renderDashboard(<Lookup />, {
      getOsmDetails: async () => {
        throw new Error("offline");
      },
    });
    expect(screen.getByRole("status").textContent).toBe("loading");
    await settle();
    expect(screen.getByRole("status").textContent).toBe("null");
  });
});

describe("the change history", () => {
  const line = (change: Omit<DealershipChange, "at">): string => {
    const view = show({ history: [{ at: NOW, ...change }] }, (d) => (
      <HistorySection d={d} />
    ));
    press(/Änderungsverlauf/);
    const text = pageText(screen.getByRole("listitem"));
    view.unmount();
    return text;
  };

  it.each<[string, Omit<DealershipChange, "at">]>([
    [
      "Analysiert · OpenStreetMap · 5.000 m² · 120 Fahrzeuge · von einem verbundenen Werkzeug gestartet",
      {
        kind: "analyzed",
        value: "osm",
        area: 5_000,
        to: 120,
        origin: "agent",
      },
    ],
    [
      "Grenze bestätigt · Manuell gezeichnet · 900 m²",
      { kind: "boundaryConfirmed", value: "manual", area: 900 },
    ],
    [
      "Grenze geändert · Manuell gezeichnet · 900 m² · 1 Fahrzeug",
      { kind: "boundaryChanged", value: "manual", area: 900, to: 1 },
    ],
    [
      "Fahrzeuge neu gezählt auf Bild ohne Datum: 10 → 12",
      { kind: "vehicleCountChanged", value: "imagery", from: 10, to: 12 },
    ],
    [
      "Fahrzeugzahl manuell gesetzt: 10 → 12 · AB",
      { kind: "vehicleCountChanged", from: 10, to: 12, editor: "AB" },
    ],
    [
      "Manuelle Fahrzeugzahl entfernt (vorher 12)",
      { kind: "vehicleCountChanged", from: 12 },
    ],
    [
      "Fahrzeuge auf der Karte geprüft: 10 → 12",
      { kind: "vehiclesReviewed", from: 10, to: 12 },
    ],
    [
      "Als Bestandsgeschäft markiert",
      { kind: "businessTypeChanged", value: "existing" },
    ],
    ["Als Neugeschäft markiert", { kind: "businessTypeChanged", value: "new" }],
    [
      "Als geprüft markiertGeprüft: Betriebsfläche prüfen, Luftbild veraltet",
      { kind: "reviewed", openPoints: ["boundary", "imagery"] },
    ],
    ["Bestätigung zurückgenommen", { kind: "reviewUndone" }],
    [
      "(Bestandsaktualisierung)",
      {
        kind: "contractChanged",
        value: "renewal",
        field: "assetValue",
        before: 1,
        after: 2,
      },
    ],
    [
      "Standortfrage „Hagelnetz“, Händler (laut Auskunft): nicht beantwortet → ja · von der KI vorgeschlagen, übernommen von AB",
      {
        kind: "siteAnswerChanged",
        value: "hailNet",
        answerSource: "dealer",
        after: "yes",
        origin: "ai",
        editor: "AB",
      },
    ],
    [
      "Standort korrigiert: Altweg 1 → Neuweg 2 · 250 m · durch eine feste Regel",
      {
        kind: "locationChanged",
        before: "Altweg 1",
        after: "Neuweg 2",
        movedM: 250,
        origin: "rule",
      },
    ],
  ])("says %s", (text, change) => {
    expect(line(change)).toContain(text);
  });

  it("gives the reason of a decision", () => {
    expect(
      line({
        kind: "reviewStatusChanged",
        value: "decline",
        reason: "Zu hohe Kumulation",
      }),
    ).toMatch(/Prüfstatus: .+Zu hohe Kumulation$/);
  });

  it("starts with the newest entry, and explains an empty history", () => {
    const view = show(
      {
        history: [
          { at: "2026-01-01T10:00:00.000Z", kind: "analyzed" },
          { at: NOW, kind: "reviewed" },
        ],
      },
      (d) => <HistorySection d={d} />,
    );
    press("Änderungsverlauf2 Einträge");
    expect(pageText(screen.getAllByRole("listitem")[0])).toContain(
      "Als geprüft markiert",
    );
    view.unmount();
    show({}, (d) => <HistorySection d={d} />);
    press("Änderungsverlauf");
    expect(
      screen.getByText("Noch keine Änderungen aufgezeichnet"),
    ).toBeTruthy();
  });
});

describe("the vehicle count by hand", () => {
  const exposure = (exposureEur: number): Partial<Window["api"]> => ({
    scoreRisk: async () => makeRisk(4_032, { exposureEur }),
  });
  const count = (value: string): void => {
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value } });
  };

  it("replaces the detected one and says what the exposure becomes", async () => {
    show({}, (d) => <VehiclePanel d={d} />, exposure(500_000));
    press("Zahl korrigieren");
    count("20");
    press("Fahrzeugzahl speichern");
    await settle();
    expect(stored().detection?.manualVehicleCount).toBe(20);
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(pageText()).toContain("3.000.000 €");
    expect(pageText()).toContain("500.000 €");
  });

  it("can be taken back for the detected one", async () => {
    show(
      { detection: makeDetection({ manualVehicleCount: 20 }) },
      (d) => <VehiclePanel d={d} />,
      exposure(3_000_000),
    );
    press("Ändern");
    press("Erkannte Zahl nutzen");
    await settle();
    expect(stored().detection?.manualVehicleCount).toBeUndefined();
    expect(
      screen.getByRole("button", { name: "Zahl korrigieren" }),
    ).toBeTruthy();
  });

  it("refuses a slip of the keys and keeps the entry when saving fails", async () => {
    show({}, (d) => <VehiclePanel d={d} />);
    press("Zahl korrigieren");
    count("-3");
    expect(screen.getByRole("alert")).toBeTruthy();
    useAppStore.setState({ updateManualVehicleCount: failToSave });
    count("21");
    await settle();
    press("Fahrzeugzahl speichern");
    await settle();
    expect(screen.getByText("Speichern fehlgeschlagen")).toBeTruthy();
    expect(screen.getByRole("spinbutton")).toHaveProperty("value", "21");
  });
});

describe("the notes", () => {
  const field = (): HTMLElement => screen.getByRole("textbox");

  it("are saved when the field is left", async () => {
    show({ notes: "Alt" }, (d) => <NotesSection d={d} />);
    fireEvent.change(field(), { target: { value: "Neu" } });
    fireEvent.blur(field());
    await settle();
    expect(stored().notes).toBe("Neu");
    expect(pageText()).toContain("Zuletzt geändert: 02.01.2027");
  });

  it("are not lost when the dialog closes while typing", async () => {
    const view = show({}, (d) => <NotesSection d={d} />);
    fireEvent.change(field(), { target: { value: "Halb getippt" } });
    view.unmount();
    await settle();
    expect(stored().notes).toBe("Halb getippt");
  });

  it("say when they cannot be saved", async () => {
    show({}, (d) => <NotesSection d={d} />);
    useAppStore.setState({ saveSession: failToSave });
    fireEvent.change(field(), { target: { value: "Neu" } });
    fireEvent.blur(field());
    await settle();
    expect(screen.getByText("Speichern fehlgeschlagen")).toBeTruthy();
  });
});

describe("the sources", () => {
  const source: NatCatAssessment = {
    provider: "custom-api",
    retrievedAt: NOW,
    dataVersion: "2026-1",
    hazards: [{ peril: "hail", score: 55, unit: "Klasse" }],
    attributes: { region: "Nord" },
    evidence: {
      source: "Eigener Dienst",
      retrievedAt: "2027-01-01T00:00:00.000Z",
      method: "API",
      confidence: 0.8,
      fallbackUsed: false,
      limitations: [],
    },
  };

  it("show what an external service said and ask it again", async () => {
    const { api } = show({ natCat: source }, (d) => <NatCatSection d={d} />, {
      resolveNatCat: async () => ({ ...source, dataVersion: "2027-1" }),
      scoreRisk: async () => makeRisk(1),
    });
    expect(pageText()).toContain("2026-1");
    expect(pageText()).toContain("hail: Zone");
    expect(pageText()).toContain("region: Nord");
    press("Quellen neu abfragen");
    await settle();
    expect(api.resolveNatCat).toHaveBeenCalledWith(51, 13);
    expect(pageText()).toContain("2027-1");
    vi.spyOn(console, "error").mockImplementation(() => {});
    api.resolveNatCat.mockRejectedValue(new Error("offline"));
    press("Quellen neu abfragen");
    await settle();
    expect(screen.getByText("Laden fehlgeschlagen")).toBeTruthy();
    expect(pageText()).toContain("2027-1");
  });

  it("name the value behind each hazard and a replaced source", () => {
    show(
      {
        natCat: {
          ...source,
          provider: "composite",
          hazards: [
            { peril: "hail", score: 55, unit: "Klasse", provider: "verisk-li" },
          ],
          evidence: {
            ...source.evidence,
            fallbackUsed: true,
            limitations: ["Service A failed; service B used instead", "Other"],
          },
        },
      },
      (d) => <NatCatSection d={d} />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(pageText()).toContain("Verisk");
  });

  it("say where the zone comes from without such a service", () => {
    show({}, (d) => <NatCatSection d={d} />);
    expect(pageText()).toContain("die Hagelzone stammt aus der PLZ-Tabelle");
  });

  it("list the evidence of the result with its limits", () => {
    show(
      {
        risk: makeRisk(4_032, {
          confidence: 0.7,
          modelVersion: "screening-0.6.0",
          evidence: [
            {
              source: "Eigener Dienst",
              retrievedAt: "2027-01-01T00:00:00.000Z",
              method: "Mittelwert",
              confidence: 0.5,
              fallbackUsed: true,
              limitations: [],
            },
          ],
        }),
      },
      (d) => <ModelConfidenceSummary d={d} />,
    );
    expect(pageText()).toContain("70 % · screening-0.6.0");
    press("1 verwendete Quelle");
    expect(pageText()).toContain("Eigener Dienst · Mittelwert");
  });
});

describe("the earlier boundaries of a site", () => {
  const editor = (d: AnalyzedDealership): React.JSX.Element => (
    <BoundaryPeriodsEditor d={d} />
  );
  const keep = (): HTMLElement =>
    screen.getByRole("button", {
      name: "Heutige Grenze für diese Bilder behalten",
    });
  /** Picks a day of the month the calendar opens on (January 2027). */
  async function pickDay(day: string): Promise<void> {
    fireEvent.click(screen.getByLabelText("Für Bilder vor dem"));
    await settle();
    fireEvent.click(
      screen
        .getAllByRole("button")
        .find((button) => button.textContent === day)!,
    );
    await settle();
  }

  it("keep today's outline for the images before a date", async () => {
    show({}, editor);
    press(/^Frühere Grenzen/);
    expect(keep()).toHaveProperty("disabled", true);
    await pickDay("1");
    fireEvent.click(keep());
    await settle();
    expect(stored().boundaryPeriods).toMatchObject([
      {
        until: "2027-01-01",
        areaSqm: 5_000,
        polygon: stored().boundary?.polygon,
      },
    ]);
    expect(pageText()).toContain("Bilder vor dem 01.01.2027 · 5.000 m²");
    // A second one must lie after the first.
    await pickDay("1");
    expect(keep()).toHaveProperty("disabled", true);
    expect(pageText()).toContain("Bitte ein Datum nach dem 01.01.2027 wählen");
    press("Grenze für Bilder vor dem 01.01.2027 entfernen");
    await settle();
    expect(stored().boundaryPeriods).toBeUndefined();
  });

  it("need an outline", () => {
    show({ boundary: undefined }, editor);
    press(/^Frühere Grenzen/);
    expect(
      screen.getByText("Der Standort hat noch keine Grenze."),
    ).toBeTruthy();
  });

  it("say when they cannot be saved", async () => {
    useAppStore.setState({ setBoundaryPeriods: failToSave });
    show({}, editor);
    press(/^Frühere Grenzen/);
    await pickDay("1");
    fireEvent.click(keep());
    await settle();
    expect(
      screen.getByText("Die Grenzen konnten nicht gespeichert werden"),
    ).toBeTruthy();
  });
});
