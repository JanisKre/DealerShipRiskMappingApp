// @vitest-environment jsdom
import { useState } from "react";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalysisJobStart } from "@shared/analysis-job";
import type { ColumnOverrides, ImportColumn } from "@shared/import-fields";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type {
  DealershipInput,
  ImportResult,
  RiskParameters,
} from "@shared/types";
import { loadSampleDataset } from "@renderer/lib/sampleDatasets";
import { useAppStore } from "@renderer/store/appStore";
import {
  AT,
  bareSite,
  deferred,
  resetAppStore,
  routed,
  watchToasts,
  type ShownToast,
} from "@renderer/test/coreFixtures";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ColumnAssignment } from "./ColumnAssignment";
import { ImportAssumptions } from "./ImportAssumptions";
import { MissingSites } from "./MissingSites";
import { usePortfolioImport } from "./PortfolioImportDialog";
import { SampleDataMenu } from "./SampleDataMenu";

// The sample files lie outside the app folder; Vite does not serve them to a
// jsdom test (lib/sampleDatasets.test.ts reads them in Node).
vi.mock("@renderer/lib/sampleDatasets", async (original) => ({
  ...(await original<typeof import("@renderer/lib/sampleDatasets")>()),
  loadSampleDataset: vi.fn(),
}));

type Api = NonNullable<Parameters<typeof renderWithProviders>[1]>["api"];
type ModelStatus = Awaited<ReturnType<Window["api"]["modelStatus"]>>;

const modelStatus = (available: boolean): ModelStatus => ({
  available,
  installDir: "models",
  downloadConfigured: true,
  active: null,
  recommended: { name: "Testmodell", version: "1" },
});

const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole("button", { name });
const textbox = (name: string): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>(name);

/** Opens a select and picks an option. */
function choose(select: string, option: string): void {
  fireEvent.keyDown(screen.getByRole("combobox", { name: select }), {
    key: "Enter",
  });
  fireEvent.click(screen.getByRole("option", { name: option }));
}

let toasts: ShownToast[];
beforeEach(() => {
  toasts = watchToasts();
  localStorage.clear();
  resetAppStore();
});
afterEach(() => vi.restoreAllMocks());

describe("the assumptions step", () => {
  let chosen: RiskParameters;

  async function mount(
    api: Api = {},
    editable = true,
  ): Promise<{ onLeave: ReturnType<typeof vi.fn> }> {
    const onLeave = vi.fn();
    function Harness(): React.JSX.Element {
      const [value, setValue] = useState<RiskParameters>({
        ...DEFAULT_RISK_PARAMETERS,
        vehicleValueCarEur: 30_000,
        vehicleValueDefaultEur: 30_000,
      });
      chosen = value;
      return (
        <ImportAssumptions
          value={value}
          onChange={setValue}
          editable={editable}
          onLeave={onLeave}
        />
      );
    }
    renderWithProviders(routed(<Harness />), {
      api: {
        modelStatus: async () => modelStatus(true),
        getSettings: async () => ({
          language: "de",
          parameterTemplates: [
            {
              name: "Nutzfahrzeuge",
              savedAt: AT,
              parameters: {
                ...DEFAULT_RISK_PARAMETERS,
                vehicleValueCarEur: 55_000,
              },
            },
          ],
        }),
        ...api,
      },
    });
    // The model check and the templates arrive.
    await act(async () => undefined);
    return { onLeave };
  }

  it("takes a typed value over, also as the value of other vehicles", async () => {
    await mount();
    expect(screen.getByText(/Fahrzeugerkennung bereit/)).toBeTruthy();
    const value = textbox("Wert je Fahrzeug");
    fireEvent.change(value, { target: { value: "42.500" } });
    expect(chosen.vehicleValueCarEur).toBe(30_000);
    fireEvent.blur(value);
    expect(chosen).toMatchObject({
      vehicleValueCarEur: 42_500,
      vehicleValueDefaultEur: 42_500,
    });
    expect(value.value).toBe("42.500");

    const zone = textbox("Prüfschwelle Hagelzone");
    fireEvent.change(zone, { target: { value: "4" } });
    fireEvent.keyDown(zone, { key: "Enter" });
    expect(chosen.alertHailZone).toBe(4);
  });

  it("refuses a value outside its range and keeps the last good one", async () => {
    await mount();
    const zone = textbox("Prüfschwelle Hagelzone");
    for (const bad of ["9", "4,5", "viel"]) {
      fireEvent.change(zone, { target: { value: bad } });
      fireEvent.blur(zone);
      expect(screen.getByRole("alert").textContent).toBe(
        "Bitte einen Wert zwischen 1 und 6 eingeben.",
      );
      expect(zone.getAttribute("aria-invalid")).toBe("true");
    }
    expect(chosen.alertHailZone).toBe(DEFAULT_RISK_PARAMETERS.alertHailZone);
    fireEvent.change(zone, { target: { value: "3" } });
    fireEvent.blur(zone);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("starts from a saved template, the defaults or the open portfolio", async () => {
    await mount();
    choose("Parameter-Vorlage", "Nutzfahrzeuge");
    expect(chosen.vehicleValueCarEur).toBe(55_000);
    choose("Parameter-Vorlage", "Standardwerte");
    expect(chosen).toEqual(DEFAULT_RISK_PARAMETERS);
    choose("Parameter-Vorlage", "Werte des geöffneten Portfolios");
    expect(chosen.vehicleValueCarEur).toBe(30_000);
  });

  it("warns without a detection model and leads to its setup", async () => {
    const { onLeave } = await mount({
      modelStatus: async () => modelStatus(false),
    });
    expect(screen.getByText("Kein Erkennungsmodell installiert")).toBeTruthy();
    fireEvent.click(button("Fahrzeugerkennung einrichten"));
    expect(onLeave).toHaveBeenCalledOnce();
    expect(screen.getByTestId("route").textContent).toBe(
      "/settings?section=data",
    );
  });

  it("offers nothing to change for a portfolio that keeps its parameters", async () => {
    await mount({}, false);
    expect(
      screen.getByText(/werden mit dessen Parametern bewertet/),
    ).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("sites missing from a renewal file", () => {
  it("marks and unmarks sites and shows a long list in pages", () => {
    const seen: string[][] = [];
    const sites = Array.from({ length: 52 }, (_, i) => bareSite(`${i + 1}`));
    function Harness(): React.JSX.Element {
      const [departed, setDeparted] = useState<ReadonlySet<string>>(new Set());
      return (
        <MissingSites
          sites={sites}
          departed={departed}
          onChange={(next) => {
            seen.push([...next]);
            setDeparted(next);
          }}
        />
      );
    }
    renderWithProviders(<Harness />);
    expect(
      screen.getByText("52 Standorte im Bestand, nicht in der Datei"),
    ).toBeTruthy();
    expect(
      screen
        .getAllByRole("checkbox")
        .some((box) => box.getAttribute("aria-checked") === "true"),
    ).toBe(false);
    const first = screen.getByRole("checkbox", {
      name: "„Autohaus 1“ entfernen",
    });
    fireEvent.click(first);
    fireEvent.click(first);
    fireEvent.click(button("2 weitere anzeigen"));
    fireEvent.click(
      screen.getByRole("checkbox", { name: "„Autohaus 52“ entfernen" }),
    );
    expect(seen).toEqual([["1"], [], ["52"]]);
  });
});

describe("the AI suggestion for columns", () => {
  const columns: ImportColumn[] = [
    { name: "Standort", hint: "text", field: "name" },
    { name: "Wo", hint: "text", field: null },
    { name: "Wert", hint: "amount", field: null },
  ];

  async function mount(
    suggestColumnMapping: Window["api"]["suggestColumnMapping"],
  ): Promise<
    ReturnType<typeof renderWithProviders> & {
      onApply: ReturnType<typeof vi.fn>;
    }
  > {
    const onApply = vi.fn(async (_overrides: ColumnOverrides) => undefined);
    const view = renderWithProviders(
      <ColumnAssignment
        columns={columns}
        overrides={{}}
        onApply={onApply}
        defaultOpen
      />,
      {
        api: {
          getSettings: async () => ({
            language: "de",
            llm: { provider: "local", model: "made-up-model" },
          }),
          suggestColumnMapping,
        },
      },
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "KI-Vorschlag" }),
    );
    return { ...view, onApply };
  }

  it("fills only columns nobody assigned, and applies them on request", async () => {
    const { api, onApply } = await mount(async () => ({
      address: "Wo",
      // The file's own header already names this column.
      name: "Wo",
      assetValue: "Wert",
    }));
    await waitFor(() =>
      expect(toasts.at(-1)?.title).toBe(
        "2 Vorschläge eingetragen – bitte prüfen und übernehmen",
      ),
    );
    expect(api.suggestColumnMapping).toHaveBeenCalledWith({
      columns,
      requestId: expect.any(String),
    });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(button("Zuordnung übernehmen"));
    expect(onApply).toHaveBeenCalledWith({ address: "Wo", assetValue: "Wert" });
    await waitFor(() =>
      expect(button("Zuordnung übernehmen")).toHaveProperty("disabled", false),
    );
  });

  it("says when the model has no idea, or failed", async () => {
    await mount(async () => ({ name: "Wo" }));
    await waitFor(() =>
      expect(toasts.at(-1)).toMatchObject({
        kind: "info",
        title: "Die KI hat keine passende Zuordnung gefunden",
      }),
    );
  });

  it("reports a failed suggestion with its reason", async () => {
    await mount(async () => {
      throw new Error("model not loaded");
    });
    await waitFor(() =>
      expect(toasts.at(-1)).toMatchObject({
        kind: "error",
        title: "KI-Vorschlag nicht verfügbar",
        description: "model not loaded",
      }),
    );
  });

  it("can be cancelled, and a late answer changes nothing", async () => {
    const answer = deferred<ColumnOverrides>();
    const { api } = await mount(() => answer.promise);
    fireEvent.click(button("Abbrechen"));
    expect(api.cancelLlmRequest).toHaveBeenCalledOnce();
    await act(async () => answer.resolve({ address: "Wo" }));
    expect(toasts).toEqual([]);
    expect(button("Zuordnung übernehmen")).toHaveProperty("disabled", true);
  });
});

describe("the sample portfolios", () => {
  const open = async (): Promise<ReturnType<typeof vi.fn>> => {
    const onUploadFile = vi.fn();
    renderWithProviders(<SampleDataMenu onUploadFile={onUploadFile} />);
    fireEvent.keyDown(button(/Beispieldaten mit 10 bis 500/), { key: "Enter" });
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "50 Standorte" }),
    );
    return onUploadFile;
  };

  it("imports the chosen size like a file the user picked", async () => {
    const file = new File(["Name"], "sample.csv");
    vi.mocked(loadSampleDataset).mockResolvedValueOnce(file);
    const onUploadFile = await open();
    await waitFor(() => expect(onUploadFile).toHaveBeenCalledWith(file));
    expect(loadSampleDataset).toHaveBeenLastCalledWith(50);
    expect(toasts).toEqual([]);
  });

  it("says so when the sample cannot be loaded", async () => {
    vi.mocked(loadSampleDataset).mockRejectedValueOnce(new Error("no chunk"));
    const onUploadFile = await open();
    await waitFor(() =>
      expect(toasts).toMatchObject([
        {
          kind: "error",
          title: "Die Beispieldaten konnten nicht geladen werden.",
        },
      ]),
    );
    expect(onUploadFile).not.toHaveBeenCalled();
  });
});

describe("importing a file into the portfolio", () => {
  const rows: DealershipInput[] = [
    {
      id: "r1",
      name: "Autohaus Nord",
      address: "Musterweg 1, 99990 Musterstadt",
    },
    { id: "r2", name: "Autohaus Ost", lat: 48, lon: 11 },
  ];
  const parsed = (
    list: DealershipInput[] = rows,
    totalRows = list.length,
  ): ImportResult => ({
    rows: list,
    rowNumbers: list.map((_, i) => i + 2),
    report: {
      format: "csv",
      totalRows,
      importedRows: list.length,
      skippedRows: totalRows - list.length,
      duplicateRows: 0,
      columnMapping: { name: "Name", address: "Adresse" },
      columns: [
        { name: "Name", hint: "text", field: "name" },
        { name: "Adresse", hint: "text", field: "address" },
        { name: "Wo", hint: "text", field: null },
      ],
      issues: [],
      warnings: [],
      createdAt: AT,
    },
  });
  const CSV = "Name;Adresse;Wo\nAutohaus Nord;Musterweg 1;x\n";

  function Harness(): React.JSX.Element {
    const { startImport, dialog } = usePortfolioImport();
    return (
      <>
        <input
          type="file"
          aria-label="Datei wählen"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void startImport(file);
          }}
        />
        {dialog}
      </>
    );
  }
  function mount(api: Api = {}): ReturnType<typeof renderWithProviders> {
    return renderWithProviders(routed(<Harness />), {
      api: {
        parseCsv: async () => parsed(),
        listSessions: async () => [],
        modelStatus: async () => modelStatus(true),
        getSettings: async () => ({ language: "de" }),
        ...api,
      },
    });
  }
  function pick(name: string, content: BlobPart = CSV): void {
    fireEvent.change(textbox("Datei wählen"), {
      target: { files: [new File([content], name)] },
    });
  }

  const refused: Array<[string, string, BlobPart, string]> = [
    ["an empty file", "leer.csv", "", "Die Datei ist leer"],
    ["only white space", "leer.csv", " \n \n", "Die Datei ist leer"],
    [
      "a note without columns",
      "notiz.txt",
      "Bitte anrufen\nDanke\n",
      "Die Datei enthält keine Tabelle",
    ],
    [
      "a binary file",
      "bild.csv",
      new Uint8Array([0x89, 0x50, 0, 0, 0, 1, 0, 0, 2, 0, 0, 0]),
      "Die Datei ist keine CSV- oder Textdatei",
    ],
  ];
  it.each(refused)(
    "refuses %s with its own reason",
    async (_c, name, content, title) => {
      const { api } = mount();
      pick(name, content);
      await waitFor(() =>
        expect(toasts.at(-1)).toMatchObject({ kind: "error", title }),
      );
      expect(api.parseCsv).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  it("tells a broken workbook and a file without any row apart", async () => {
    mount({
      parseXlsx: async () => {
        throw new Error("Can't find end of central directory");
      },
      parseCsv: async () => parsed([], 0),
    });
    pick("bestand.xlsx", "PK");
    await waitFor(() =>
      expect(toasts.at(-1)?.title).toBe(
        "Die Datei ist keine gültige Excel-Datei (.xlsx)",
      ),
    );
    pick("kopf.csv");
    await waitFor(() =>
      expect(toasts.at(-1)).toMatchObject({
        kind: "warning",
        title: "Keine Standortzeilen gefunden",
      }),
    );
    expect(useAppStore.getState().lastImportReport?.totalRows).toBe(0);
  });

  it("reads the file again with an assigned column and remembers it next time", async () => {
    let fail = false;
    const { api } = mount({
      parseCsv: async () => {
        if (fail) throw new Error("gone");
        return parsed();
      },
      startAnalysisJob: async (request: AnalysisJobStart) => ({
        jobId: "j1",
        sessionId: request.sessionId,
        state: "running",
        total: 2,
        done: 0,
        failed: 0,
        running: [],
        startedAt: 1,
      }),
      saveSession: async () => ({ ok: true, revision: 1 }),
    });
    pick("haendler.csv");
    await screen.findByRole("dialog");
    fireEvent.click(button("1 weitere Spalte zuordnen"));
    choose("Feld für Spalte Wo", "Gruppe");
    fail = true;
    fireEvent.click(button("Zuordnung übernehmen"));
    await waitFor(() =>
      expect(toasts.at(-1)).toMatchObject({
        kind: "error",
        title: "Die Datei konnte nicht gelesen werden",
        description: "gone",
      }),
    );
    fail = false;
    await waitFor(() =>
      expect(button("Zuordnung übernehmen")).toHaveProperty("disabled", false),
    );
    fireEvent.click(button("Zuordnung übernehmen"));
    await waitFor(() =>
      expect(api.parseCsv).toHaveBeenLastCalledWith(CSV, { group: "Wo" }),
    );

    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: /^2 Standorte import/ }),
      ).toBeTruthy(),
    );
    fireEvent.click(within(dialog).getByRole("radio", { name: /Neugeschäft/ }));
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^2 Standorte import/ }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(toasts.at(-1)?.kind).toBe("success"));

    vi.mocked(api.parseCsv).mockClear();
    useAppStore.setState({ analyzing: false });
    pick("haendler-neu.csv");
    await screen.findByRole("dialog");
    // Read plainly first, then with last time's assignment.
    expect(api.parseCsv.mock.calls).toEqual([
      [CSV, undefined],
      [CSV, { group: "Wo" }],
    ]);
  });

  describe("and its analysis", () => {
    async function importBoth(): Promise<void> {
      mount();
      useAppStore.setState({ importPortfolio: async () => 0 });
      pick("haendler.csv");
      const dialog = await screen.findByRole("dialog");
      fireEvent.click(
        within(dialog).getByRole("radio", { name: /Neugeschäft/ }),
      );
      fireEvent.click(
        within(dialog).getByRole("button", { name: /^2 Standorte import/ }),
      );
      await waitFor(() => expect(toasts.at(-1)?.kind).toBe("success"));
      toasts.length = 0;
    }
    const finish = (
      state: Partial<ReturnType<typeof useAppStore.getState>> = {},
    ): void => {
      act(() => useAppStore.setState({ analyzing: true }));
      act(() => useAppStore.setState({ analyzing: false, ...state }));
    };

    it("is reported once it has finished, and only once", async () => {
      await importBoth();
      finish();
      expect(toasts).toEqual([
        {
          kind: "success",
          title: expect.stringMatching(/: 2 Standorte analysiert$/),
        },
      ]);
      finish();
      expect(toasts).toHaveLength(1);
    });

    it("is not reported after a cancel or in another portfolio", async () => {
      await importBoth();
      finish({ analysisCancelRequested: true });
      expect(toasts).toEqual([]);
    });
  });
});
