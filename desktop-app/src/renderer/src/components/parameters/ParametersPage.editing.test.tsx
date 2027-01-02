// @vitest-environment jsdom
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RISK_MODEL_VERSION } from "@shared/constants";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type {
  AnalyzedDealership,
  RiskParameters,
  Settings,
} from "@shared/types";
import type { ParameterTemplate } from "@renderer/lib/useParameterTemplates";
import { useAppStore } from "@renderer/store/appStore";
import { useHailModelStore } from "@renderer/store/hailModelStore";
import {
  analysedSite,
  bareSite,
  resetAppStore,
  risk,
  watchToasts,
  type ShownToast,
} from "@renderer/test/coreFixtures";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ParametersPage } from "./ParametersPage";

type Api = NonNullable<Parameters<typeof renderWithProviders>[1]>["api"];
type ScoreRequest = Parameters<Window["api"]["scoreSites"]>[0];

let toasts: ShownToast[];
beforeEach(() => {
  toasts = watchToasts();
  localStorage.clear();
  resetAppStore();
  useHailModelStore.setState({ status: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const site = (id: string): AnalyzedDealership =>
  analysedSite(id, {
    risk: risk(1000, { modelVersion: RISK_MODEL_VERSION }),
  });

/** A scoring service whose EAL is 4 % of the vehicle value. */
const scoreSites = async ({
  sites,
  parameters,
}: ScoreRequest): ReturnType<Window["api"]["scoreSites"]> => ({
  results: sites.map(({ id }) => ({
    id,
    risk: risk(parameters.vehicleValueCarEur * 0.04, {
      modelVersion: RISK_MODEL_VERSION,
    }),
  })),
});

async function mount(
  api: Api = {},
  parameters: Partial<RiskParameters> = {},
  dealerships: AnalyzedDealership[] = [site("Nord")],
): Promise<ReturnType<typeof renderWithProviders>> {
  resetAppStore({
    dealerships,
    parameters: { ...DEFAULT_RISK_PARAMETERS, ...parameters },
  });
  const view = renderWithProviders(<ParametersPage />, {
    api: {
      getSettings: async () => ({ language: "de" }),
      scoreSites,
      saveSession: async () => ({ ok: true, revision: 1 }),
      ...api,
    },
  });
  await act(async () => undefined);
  return view;
}

const field = (label: string): HTMLInputElement =>
  screen.getByRole<HTMLInputElement>("textbox", { name: label });
const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole("button", { name });
const unfold = (title: string): void => {
  fireEvent.click(button(title));
};
const stored = (): RiskParameters => useAppStore.getState().parameters;
const settled = (): Promise<void> =>
  waitFor(() => expect(useAppStore.getState().parametersUpdating).toBe(false));
/** Types a value and leaves the field, or presses a key in it. */
async function enter(
  label: string,
  value: string,
  key?: "Enter" | "Escape",
): Promise<void> {
  fireEvent.change(field(label), { target: { value } });
  await act(async () => {
    if (key) fireEvent.keyDown(field(label), { key });
    else fireEvent.blur(field(label));
  });
  await settled();
}

describe("editing a parameter", () => {
  it("rescores the portfolio, saves, and shows what the change means", async () => {
    const { api } = await mount();
    const impact = screen.getByText("Mit diesen Werten:").parentElement!;
    expect(impact.textContent).toContain("1 von 1 Standort mit Fahrzeugzahl");

    await enter("Wert je Fahrzeug", "50.000", "Enter");
    expect(api.scoreSites).toHaveBeenCalledWith({
      sites: [expect.objectContaining({ id: "Nord" })],
      parameters: expect.objectContaining({
        vehicleValueCarEur: 50_000,
        // The default for other vehicles was the same value and follows.
        vehicleValueDefaultEur: 50_000,
      }),
    });
    expect(api.saveSession).toHaveBeenCalled();
    expect(useAppStore.getState().dealerships[0].risk?.eal).toBe(2000);
    await waitFor(() => expect(impact.textContent).toContain("(+100 %)"));
    expect(field("Wert je Fahrzeug").value).toBe("50.000");
    expect(screen.getAllByText("1 geändert")).toHaveLength(1);
    expect(toasts).toEqual([]);
  });

  it("keeps a different value for other vehicles when the main one changes", async () => {
    await mount({}, { vehicleValueDefaultEur: 18_000 });
    await enter("Wert je Fahrzeug", "40000");
    expect(stored()).toMatchObject({
      vehicleValueCarEur: 40_000,
      vehicleValueDefaultEur: 18_000,
    });
  });

  it("reads shares in percent", async () => {
    await mount();
    unfold("Prüfhinweise");
    expect(field("Warnschwelle EAL-Anteil").value).toBe("20");
    await enter("Warnschwelle EAL-Anteil", "12,5");
    expect(stored().alertEalPortfolioShare).toBe(0.125);
    await enter("Warnschwelle EAL-Anteil", "120");
    expect(screen.getByRole("alert").textContent).toContain(
      "120 ist nicht erlaubt, erlaubt ist ein Wert zwischen 0 und 100",
    );
    expect(stored().alertEalPortfolioShare).toBe(0.125);
  });

  it("does not rescore for the same value in another notation", async () => {
    const { api } = await mount();
    await enter("Wert je Fahrzeug", "25000");
    expect(field("Wert je Fahrzeug").value).toBe("25.000");
    expect(api.scoreSites).not.toHaveBeenCalled();
  });

  it("restores the stored value with Escape", async () => {
    await mount();
    await enter("Fläche pro Fahrzeug", "999", "Escape");
    expect(field("Fläche pro Fahrzeug").value).toBe(
      String(DEFAULT_RISK_PARAMETERS.capacitySqmPerVehicle).replace(".", ","),
    );
    expect(stored().capacitySqmPerVehicle).toBe(
      DEFAULT_RISK_PARAMETERS.capacitySqmPerVehicle,
    );
  });

  it("resets one value to its default", async () => {
    await mount({}, { vehicleValueCarEur: 30_000 });
    fireEvent.click(
      button("Wert je Fahrzeug auf den Standard zurücksetzen (25.000)"),
    );
    await settled();
    expect(stored().vehicleValueCarEur).toBe(25_000);
    expect(
      screen.queryByRole("button", {
        name: /Wert je Fahrzeug auf den Standard/,
      }),
    ).toBeNull();
  });
});

describe("a value that is not taken", () => {
  it("leaves the typed text after Enter and points at the message", async () => {
    await mount();
    await enter("Wert je Fahrzeug", "viel", "Enter");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("„viel“ ist keine Zahl");
    expect(field("Wert je Fahrzeug").value).toBe("viel");
    expect(field("Wert je Fahrzeug").getAttribute("aria-describedby")).toBe(
      alert.id,
    );
    // Typing answers the message.
    fireEvent.change(field("Wert je Fahrzeug"), { target: { value: "3" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("puts the old value back when the field is left, and the message goes later", async () => {
    await mount();
    vi.useFakeTimers();
    fireEvent.change(field("Wert je Fahrzeug"), { target: { value: "" } });
    fireEvent.blur(field("Wert je Fahrzeug"));
    expect(field("Wert je Fahrzeug").value).toBe("25.000");
    expect(screen.getByRole("alert").textContent).toContain(
      "darf nicht leer sein",
    );
    act(() => vi.advanceTimersByTime(7999));
    expect(screen.queryByRole("alert")).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks for a whole hail zone", async () => {
    await mount();
    unfold("Prüfhinweise");
    await enter("Prüfschwelle Hagelzone", "4,5");
    expect(screen.getByRole("alert").textContent).toContain(
      "eine ganze Zahl zwischen 1 und 6",
    );
  });

  it("refuses to set the last hail share to zero", async () => {
    await mount(
      {},
      { hailShareSmall: 1, hailShareMedium: 0, hailShareLarge: 0 },
    );
    await enter("p Ereignis klein", "0");
    expect(screen.getByRole("alert").textContent).toContain(
      "Mindestens ein Anteil muss über 0 liegen",
    );
    expect(stored().hailShareSmall).toBe(1);
  });

  it("says so when the change itself was rejected", async () => {
    await mount();
    act(() =>
      useAppStore.setState({
        updateParameters: async () => {
          throw new Error("Datenbank gesperrt");
        },
      }),
    );
    await enter("Wert je Fahrzeug", "26000", "Enter");
    expect(screen.getByRole("alert").textContent).toBe(
      "„Wert je Fahrzeug“ konnte nicht übernommen werden: Datenbank gesperrt",
    );
  });
});

describe("sites that could not be rescored", () => {
  it("are reported, and the toast tries again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let broken = true;
    const { api } = await mount({
      scoreSites: async (request: ScoreRequest) =>
        broken
          ? { results: [{ id: "Nord", error: "no hazard data" }] }
          : scoreSites(request),
    });
    await enter("Wert je Fahrzeug", "50000");
    expect(toasts).toMatchObject([
      {
        kind: "warning",
        title:
          "1 Standort nicht neu berechnet: seine Werte beruhen auf den alten Parametern",
      },
    ]);
    broken = false;
    await act(async () => toasts[0].action?.onClick());
    await settled();
    expect(api.scoreSites).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().dealerships[0].risk?.eal).toBe(2000);
    expect(toasts).toHaveLength(1);
  });
});

describe("resetting everything", () => {
  it("has nothing to do with untouched values", async () => {
    await mount();
    fireEvent.click(button("Auf Standardwerte zurücksetzen"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(toasts.at(-1)?.title).toBe(
      "Alle Werte entsprechen bereits den Standardwerten",
    );
  });

  it("asks first, resets, and can be undone", async () => {
    await mount({}, { vehicleValueCarEur: 33_000, alertHailZone: 3 });
    fireEvent.click(button("Auf Standardwerte zurücksetzen"));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Abbrechen",
      }),
    );
    expect(stored().alertHailZone).toBe(3);

    fireEvent.click(button("Auf Standardwerte zurücksetzen"));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Auf Standardwerte zurücksetzen",
      }),
    );
    await waitFor(() =>
      expect(toasts.at(-1)?.title).toBe(
        "Parameter auf Standardwerte zurückgesetzt",
      ),
    );
    expect(stored()).toEqual(DEFAULT_RISK_PARAMETERS);
    expect(screen.queryByRole("dialog")).toBeNull();

    await act(async () => toasts.at(-1)?.action?.onClick());
    await settled();
    expect(stored()).toMatchObject({
      vehicleValueCarEur: 33_000,
      alertHailZone: 3,
    });
  });
});

describe("the hail EAL values", () => {
  it("become own values by editing and warn about odd ones", async () => {
    await mount();
    expect(screen.getByText(/nicht als kalibriert bestätigt/)).toBeTruthy();
    await enter("λ Hagelzone 2", "2");
    expect(
      screen.getByText(/λ in Zone 2 liegt über 1 Schaden je Fahrzeug/),
    ).toBeTruthy();
    expect(
      screen.getByText(/λ in Zone 3 ist kleiner als in der Zone darunter/),
    ).toBeTruthy();
    await enter("S Schaden groß", "900000");
    expect(screen.getByText(/werden auf 25\.000\s€ begrenzt/)).toBeTruthy();
    await enter("p Ereignis klein", "90");
    expect(screen.getByText(/Die Anteile p summieren sich auf/)).toBeTruthy();
  });

  it("show a message of a table cell below the table", async () => {
    await mount();
    await enter("λ Hagelzone 1", "50", "Enter");
    expect(screen.getByRole("alert").textContent).toContain(
      "erlaubt ist ein Wert zwischen 0 und 10",
    );
    await enter("λ Hagelzone 1", "50", "Escape");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("count as calibrated only with a source and a date", async () => {
    await mount();
    const calibrated = (): HTMLElement =>
      screen.getByRole("radio", { name: "Kalibriert" });
    expect(calibrated()).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("radio", { name: "Eigene Werte" }));
    await settled();
    expect(stored().hailCalibrationStatus).toBe("own");

    const source = screen.getByLabelText("Quelle");
    fireEvent.change(source, { target: { value: "  Testtabelle  " } });
    fireEvent.blur(source);
    await settled();
    expect(stored().hailCalibrationSource).toBe("Testtabelle");
    expect(calibrated()).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByLabelText("Stand"));
    const day = screen
      .getAllByRole("button")
      .find((b) => /\b15\b/.test(b.textContent ?? "") && b.closest("td"))!;
    fireEvent.click(day);
    await settled();
    expect(stored().hailCalibrationDate).toMatch(/^\d{4}-\d{2}-15$/);

    fireEvent.click(calibrated());
    await settled();
    expect(stored().hailCalibrationStatus).toBe("calibrated");
    expect(screen.getByText(/Kalibrierte Werte \(Testtabelle, /)).toBeTruthy();
    // Editing one of the values makes them own values again.
    await enter("S Schaden klein", "1234");
    expect(stored().hailCalibrationStatus).toBe("own");
  });
});

describe("the other groups", () => {
  it("edits the capacity per zone and the chat's loss shares", async () => {
    await mount();
    unfold("Portfolio, PML & Szenarien");
    await enter("Zeichnungskapazität Hagelzone 3", "5.000.000");
    expect(stored().capacityZone3Eur).toBe(5_000_000);
    fireEvent.click(button(/Erweitert: PML für den KI-Chat/));
    await enter("PML-Umkreis", "30");
    expect(stored().pmlClusterRadiusKm).toBe(30);
  });
});

describe("what the values mean for the portfolio", () => {
  it("shows no bar without an analysed site", async () => {
    await mount({}, {}, [bareSite("Neu")]);
    expect(screen.queryByText("Mit diesen Werten:")).toBeNull();
  });

  it("does not show a model update as the effect of the edit", async () => {
    await mount({}, {}, [
      analysedSite("Alt", {
        risk: risk(9000, { modelVersion: "screening-0.1.0" }),
      }),
    ]);
    const bar = screen.getByText(
      /Gespeicherte Ergebnisse \(älteres Risikomodell/,
    ).parentElement!;
    await enter("Fläche pro Fahrzeug", "31");
    await waitFor(() =>
      expect(bar.textContent).toContain("Mit diesen Werten:"),
    );
    expect(bar.textContent).not.toMatch(/\([+-]/);
    // From here on a change is compared.
    await enter("Wert je Fahrzeug", "12500");
    await waitFor(() => expect(bar.textContent).toContain("(-50 %)"));
  });
});

describe("parameter templates", () => {
  const saved = (
    name: string,
    vehicleValueCarEur: number,
  ): ParameterTemplate => ({
    name,
    savedAt: "2026-11-01T00:00:00.000Z",
    parameters: { ...DEFAULT_RISK_PARAMETERS, vehicleValueCarEur },
  });
  const withTemplates = (
    extra: Api = {},
    list = [saved("Nutzfahrzeuge", 55_000)],
  ): Api => ({
    getSettings: async () => ({ language: "de", parameterTemplates: list }),
    setSettings: async (patch: Partial<Settings>) => ({
      language: "de" as const,
      ...patch,
    }),
    ...extra,
  });
  const apply = async (name: string): Promise<void> => {
    fireEvent.keyDown(
      screen.getByRole("combobox", { name: "Vorlage anwenden…" }),
      { key: "Enter" },
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("option", { name }));
    });
    await settled();
  };
  const dialog = (): ReturnType<typeof within> =>
    within(screen.getByRole("dialog"));

  it("apply to the portfolio and can be undone", async () => {
    await mount(withTemplates());
    await apply("Nutzfahrzeuge");
    expect(stored().vehicleValueCarEur).toBe(55_000);
    expect(toasts.at(-1)?.title).toBe("Vorlage „Nutzfahrzeuge“ angewendet");
    await act(async () => toasts.at(-1)?.action?.onClick());
    await settled();
    expect(stored().vehicleValueCarEur).toBe(25_000);

    await enter("Wert je Fahrzeug", "31000");
    await apply("Standardwerte");
    expect(stored()).toEqual(DEFAULT_RISK_PARAMETERS);
    expect(toasts.at(-1)?.title).toBe("Vorlage „Standardwerte“ angewendet");
  });

  it("offer the recalculation again when sites stayed behind", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let calls = 0;
    await mount(
      withTemplates({
        scoreSites: async (request: ScoreRequest) => {
          calls += 1;
          if (calls === 1) throw new Error("worker gone");
          return scoreSites(request);
        },
      }),
    );
    await apply("Nutzfahrzeuge");
    expect(toasts.map((entry) => entry.kind)).toEqual(["success", "warning"]);
    await act(async () => toasts[1].action?.onClick());
    await settled();
    expect(useAppStore.getState().dealerships[0].risk?.eal).toBe(2200);
    expect(toasts).toHaveLength(2);
  });

  it("save the current values under a name, replacing an older set", async () => {
    const { api } = await mount(withTemplates(), { alertHailZone: 4 });
    fireEvent.click(button("Als Vorlage speichern"));
    const save = dialog().getByRole("button", {
      name: "Als Vorlage speichern",
    });
    expect(save).toHaveProperty("disabled", true);
    expect(
      dialog().getByText("Zum Speichern einen Namen eingeben."),
    ).toBeTruthy();
    const name = screen.getByLabelText<HTMLInputElement>("Name der Vorlage");
    fireEvent.keyDown(name, { key: "Enter" });
    expect(api.setSettings).not.toHaveBeenCalled();

    // A saved name can be picked instead of typed.
    fireEvent.click(dialog().getByRole("button", { name: "Nutzfahrzeuge" }));
    expect(name.value).toBe("Nutzfahrzeuge");
    fireEvent.keyDown(name, { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.setSettings).toHaveBeenCalledWith({
      parameterTemplates: [
        {
          name: "Nutzfahrzeuge",
          savedAt: expect.any(String),
          parameters: { ...DEFAULT_RISK_PARAMETERS, alertHailZone: 4 },
        },
      ],
    });
    expect(toasts.at(-1)?.title).toBe("Vorlage „Nutzfahrzeuge“ gespeichert");
  });

  it("stay in the dialog when saving failed", async () => {
    await mount(
      withTemplates({
        setSettings: async () => {
          throw new Error("disk full");
        },
      }),
    );
    fireEvent.click(button("Als Vorlage speichern"));
    fireEvent.change(dialog().getByLabelText("Name der Vorlage"), {
      target: { value: "Neu" },
    });
    fireEvent.click(
      dialog().getByRole("button", { name: "Als Vorlage speichern" }),
    );
    await waitFor(() => expect(toasts.at(-1)?.kind).toBe("error"));
    expect(toasts.at(-1)?.description).toBe("disk full");
    expect(screen.getByRole("dialog")).toBeTruthy();

    fireEvent.click(
      dialog().getByRole("button", { name: "Vorlage „Nutzfahrzeuge“ löschen" }),
    );
    await waitFor(() =>
      expect(toasts.at(-1)?.title).toBe("Vorlage konnte nicht gelöscht werden"),
    );
    expect(
      dialog().getByRole("button", { name: "Nutzfahrzeuge" }),
    ).toBeTruthy();
    fireEvent.click(dialog().getByRole("button", { name: "Abbrechen" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("can be deleted, and the deletion undone", async () => {
    const { api } = await mount(withTemplates());
    fireEvent.click(button("Als Vorlage speichern"));
    fireEvent.click(
      dialog().getByRole("button", { name: "Vorlage „Nutzfahrzeuge“ löschen" }),
    );
    await waitFor(() =>
      expect(toasts.at(-1)?.title).toBe("Vorlage „Nutzfahrzeuge“ gelöscht"),
    );
    expect(api.setSettings).toHaveBeenLastCalledWith({
      parameterTemplates: [],
    });
    await act(async () => toasts.at(-1)?.action?.onClick());
    expect(api.setSettings).toHaveBeenLastCalledWith({
      parameterTemplates: [
        expect.objectContaining({
          name: "Nutzfahrzeuge",
          parameters: expect.objectContaining({ vehicleValueCarEur: 55_000 }),
        }),
      ],
    });
    expect(
      dialog().getByRole("button", { name: "Nutzfahrzeuge" }),
    ).toBeTruthy();
  });
});
