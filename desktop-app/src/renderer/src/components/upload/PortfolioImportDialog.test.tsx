// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ImportResult } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { usePortfolioImport } from "./PortfolioImportDialog";

const notifyMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  dismiss: vi.fn(),
  failed: vi.fn(),
}));
vi.mock("@renderer/lib/notify", () => ({ notify: notifyMock }));

const CSV =
  "Name;Adresse\nAutohaus Nord;Weg 1, 01219 Dresden\nBMW Süd;Weg 2, 20095 Hamburg\n";

function parsed(rows: ImportResult["rows"]): ImportResult {
  return {
    rows,
    rowNumbers: rows.map((_, i) => i + 2),
    report: {
      format: "csv",
      totalRows: rows.length,
      importedRows: rows.length,
      skippedRows: 0,
      duplicateRows: 0,
      columnMapping: { name: "Name", address: "Adresse" },
      columns: [],
      issues: [],
      warnings: [],
      createdAt: "2026-12-14T00:00:00.000Z",
    },
  } as ImportResult;
}

const twoRows = parsed([
  { id: "1", name: "Autohaus Nord", address: "Weg 1, 01219 Dresden" },
  { id: "2", name: "BMW Süd", address: "Weg 2, 20095 Hamburg" },
] as ImportResult["rows"]);

function Harness({
  onImported,
}: {
  onImported?: () => void;
}): React.JSX.Element {
  const { startImport, dialog } = usePortfolioImport(onImported);
  return (
    <MemoryRouter>
      <input
        type="file"
        aria-label="Datei wählen"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void startImport(file);
        }}
      />
      {dialog}
    </MemoryRouter>
  );
}

function mount(
  result: ImportResult | Error = twoRows,
): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(<Harness />, {
    api: {
      parseCsv: async () => {
        if (result instanceof Error) throw result;
        return result;
      },
      listSessions: async () => [],
    },
  });
}

function chooseFile(name: string, content = CSV): void {
  const file = new File([content], name, { type: "text/csv" });
  fireEvent.change(screen.getByLabelText("Datei wählen"), {
    target: { files: [file] },
  });
}

const importPortfolio = vi.fn(async () => 0);
const saveSnapshot = vi.hoisted(() =>
  vi.fn(async () => ({ id: "stand", name: "Bestand – Stand" })),
);
vi.mock("@renderer/lib/comparisonSnapshot", () => ({
  saveComparisonSnapshot: saveSnapshot,
}));

beforeEach(() => {
  vi.clearAllMocks();
  importPortfolio.mockImplementation(async () => 0);
  useAppStore.setState({
    dealerships: [],
    pendingAnalysis: [],
    analyzing: false,
    importPortfolio,
  });
});

describe("portfolio import dialog", () => {
  it("previews the rows of a chosen file", async () => {
    const { api } = mount();
    chooseFile("haendler.csv");
    const dialog = await screen.findByRole("dialog");
    expect(api.parseCsv).toHaveBeenCalledTimes(1);
    expect(
      within(dialog).getByText(
        /haendler\.csv: 2 von 2 Zeilen lassen sich importieren/,
      ),
    ).toBeTruthy();
    expect(within(dialog).getByText("Autohaus Nord")).toBeTruthy();
    expect(within(dialog).getByText("BMW Süd")).toBeTruthy();
    // The new portfolio is named after the file.
    expect(
      (within(dialog).getByLabelText("Name des Portfolios") as HTMLInputElement)
        .value,
    ).toBe("haendler");
  });

  it("asks for the business type before it lets the import start", async () => {
    mount();
    chooseFile("haendler.csv");
    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", {
      name: "2 Standorte importieren",
    });
    expect(confirm).toHaveProperty("disabled", true);
    expect(within(dialog).getByText(/Geschäftsart wählen/)).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("radio", {
        name: /Gesamtes Portfolio ist Bestandsgeschäft/,
      }),
    );
    expect(confirm).toHaveProperty("disabled", false);
  });

  it("renews without a business choice and says what it updates (D26)", async () => {
    useAppStore.setState({
      dealerships: [
        {
          id: "x",
          name: "Autohaus Nord",
          address: "Weg 1, 01219 Dresden",
          lat: 51,
          lon: 13,
          insured: false,
        } as never,
      ],
    });
    mount(
      parsed([
        { id: "1", name: "Autohaus Nord", address: "Weg 1, 01219 Dresden" },
      ] as ImportResult["rows"]),
    );
    chooseFile("verlaengerung.csv");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("radio", { name: /Bestand aktualisieren/ }),
    );
    expect(
      within(dialog).getByText("Geschäftsart der neuen Standorte"),
    ).toBeTruthy();
    // Only an updated site: nothing to classify, the button can be pressed.
    const confirm = within(dialog).getByRole("button", {
      name: "1 Standort aktualisieren",
    });
    expect(confirm).toHaveProperty("disabled", false);
    fireEvent.click(confirm);
    await waitFor(() => expect(importPortfolio).toHaveBeenCalledTimes(1));
    expect(importPortfolio.mock.calls[0]).toMatchObject([
      { target: "renew", business: "file" },
    ]);
    // Last year's state is saved before anything is overwritten.
    expect(saveSnapshot.mock.invocationCallOrder[0]).toBeLessThan(
      importPortfolio.mock.invocationCallOrder[0],
    );
    // The work that follows stays on the list until the user ends it.
    expect(useAppStore.getState().runs).toMatchObject([
      {
        kind: "renewal",
        status: "paused",
        ai: false,
        renewal: { baselineId: "stand" },
      },
    ]);
  });

  it("renews nothing when the previous state cannot be saved", async () => {
    saveSnapshot.mockRejectedValueOnce(new Error("disk full"));
    useAppStore.setState({
      dealerships: [
        {
          id: "x",
          name: "Autohaus Nord",
          address: "Weg 1, 01219 Dresden",
          lat: 51,
          lon: 13,
        } as never,
      ],
    });
    mount(
      parsed([
        { id: "1", name: "Autohaus Nord", address: "Weg 1, 01219 Dresden" },
      ] as ImportResult["rows"]),
    );
    chooseFile("verlaengerung.csv");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("radio", { name: /Bestand aktualisieren/ }),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "1 Standort aktualisieren" }),
    );
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(1));
    expect(importPortfolio).not.toHaveBeenCalled();
  });

  it("lists sites missing from the file and removes only confirmed ones (UW-12)", async () => {
    const stored = (id: string, name: string, address: string): never =>
      ({ id, name, address, lat: 51, lon: 13 }) as never;
    useAppStore.setState({
      dealerships: [
        stored("x", "Autohaus Nord", "Weg 1, 01219 Dresden"),
        stored("y", "Autohaus Siegle", "Ring 5, 70173 Stuttgart"),
        stored("z", "Autohaus Euler", "Allee 7, 60311 Frankfurt"),
      ],
    });
    mount(
      parsed([
        { id: "1", name: "Autohaus Nord", address: "Weg 1, 01219 Dresden" },
      ] as ImportResult["rows"]),
    );
    chooseFile("verlaengerung.csv");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText(/nicht in der Datei/)).toBeNull();
    fireEvent.click(
      within(dialog).getByRole("radio", { name: /Bestand aktualisieren/ }),
    );
    expect(
      within(dialog).getByText("2 Standorte im Bestand, nicht in der Datei"),
    ).toBeTruthy();
    const siegle = within(dialog).getByRole("checkbox", {
      name: "„Autohaus Siegle“ entfernen",
    });
    // Kept unless the user says otherwise.
    expect(siegle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(siegle);
    fireEvent.click(
      within(dialog).getByRole("button", { name: "1 Standort aktualisieren" }),
    );
    // Nothing happens before the removal is confirmed.
    expect(importPortfolio).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Löschen" }));
    await waitFor(() => expect(importPortfolio).toHaveBeenCalledTimes(1));
    expect(importPortfolio.mock.calls[0]).toMatchObject([
      { target: "renew", removeIds: ["y"] },
    ]);
  });

  it("removes nothing when the missing sites are left alone", async () => {
    useAppStore.setState({
      dealerships: [
        { id: "x", name: "Autohaus Nord", address: "Weg 1, 01219 Dresden" },
        {
          id: "y",
          name: "Autohaus Siegle",
          address: "Ring 5, 70173 Stuttgart",
        },
      ].map((d) => ({ ...d, lat: 51, lon: 13 }) as never),
    });
    mount(
      parsed([
        { id: "1", name: "Autohaus Nord", address: "Weg 1, 01219 Dresden" },
      ] as ImportResult["rows"]),
    );
    chooseFile("verlaengerung.csv");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("radio", { name: /Bestand aktualisieren/ }),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "1 Standort aktualisieren" }),
    );
    await waitFor(() => expect(importPortfolio).toHaveBeenCalledTimes(1));
    const [options] = importPortfolio.mock.calls[0] as unknown as [object];
    expect(options).not.toHaveProperty("removeIds");
  });

  it("says why a yearly limit column stays unassigned (UW-13)", async () => {
    const result = parsed(twoRows.rows);
    result.report.columns = [
      {
        name: "Jahreshöchstentschädigung",
        hint: "amount",
        field: null,
        notice: "annualLimit",
      },
    ];
    mount(result);
    chooseFile("haendler.csv");
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/nur mit einer Höchstentschädigung je Ereignis/),
    ).toBeTruthy();
  });

  it("imports the ticked rows and reports the result", async () => {
    const onImported = vi.fn();
    renderWithProviders(<Harness onImported={onImported} />, {
      api: { parseCsv: async () => twoRows, listSessions: async () => [] },
    });
    importPortfolio.mockImplementation(async () => 0);
    chooseFile("haendler.csv");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("radio", {
        name: /Gesamtes Portfolio ist Neugeschäft/,
      }),
    );
    // Leave the second row out.
    fireEvent.click(
      within(dialog).getByRole("checkbox", { name: "„BMW Süd“ importieren" }),
    );
    expect(within(dialog).getByText("1 von 2 ausgewählt")).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "1 Standort importieren" }),
    );
    await waitFor(() => expect(importPortfolio).toHaveBeenCalledTimes(1));
    const [options] = importPortfolio.mock.calls[0] as unknown as [
      {
        rows: { name: string }[];
        business: string;
        name: string;
        target: string;
      },
    ];
    expect(options.rows.map((r) => r.name)).toEqual(["Autohaus Nord"]);
    expect(options).toMatchObject({
      business: "new",
      name: "haendler",
      target: "current",
    });
    await waitFor(() => expect(notifyMock.success).toHaveBeenCalled());
    expect(notifyMock.success.mock.calls[0][0]).toMatch(/1 Standort in „/);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onImported).toHaveBeenCalledTimes(1);
  });

  it("counts sites that failed as not analyzed once the analysis ends (VB-8)", async () => {
    mount();
    chooseFile("haendler.csv");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("radio", {
        name: /Gesamtes Portfolio ist Neugeschäft/,
      }),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "2 Standorte importieren" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    notifyMock.success.mockClear();
    useAppStore.setState({ analyzing: true, analysisErrors: {} });
    useAppStore.setState({
      analyzing: false,
      analysisErrors: { "2": "Adresse nicht gefunden" },
    });
    expect(notifyMock.success).not.toHaveBeenCalled();
    expect(notifyMock.warning).toHaveBeenCalledTimes(1);
    expect(notifyMock.warning.mock.calls[0][0]).toMatch(
      /“: 1 von 2 Standorten analysiert$/,
    );
    expect(notifyMock.warning.mock.calls[0][1]).toEqual({
      description:
        "1 Standort ließ sich nicht analysieren – siehe Standortliste.",
    });
  });

  it("imports nothing when the dialog is cancelled", async () => {
    mount();
    chooseFile("haendler.csv");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(importPortfolio).not.toHaveBeenCalled();
  });

  it("refuses a file type the parser does not read", async () => {
    const { api } = mount();
    chooseFile("bild.png", "x");
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    expect(notifyMock.error.mock.calls[0][0]).toBe(
      "Dieser Dateityp lässt sich nicht importieren",
    );
    expect(api.parseCsv).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says so when a file has no usable rows, without opening the dialog", async () => {
    mount(parsed([]));
    chooseFile("leer.csv");
    await waitFor(() => expect(notifyMock.warning).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reports a parser failure instead of opening the dialog", async () => {
    mount(new Error("kaputt"));
    chooseFile("haendler.csv");
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("where the rows go and which sheet is read", () => {
  it("asks for the destination when the portfolio only has waiting rows", async () => {
    useAppStore.setState({
      sessionName: "Makler A",
      pendingAnalysis: [{ id: "w", name: "Wartend", address: "Weg 9" }],
    });
    mount();
    chooseFile("makler-b.csv");
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("radio", { name: /Makler A/ }),
    ).toBeTruthy();
    // Nothing located yet: there is no site a renewal could update.
    expect(
      within(dialog).queryByRole("radio", { name: /aktualisieren/ }),
    ).toBeNull();
    fireEvent.click(
      within(dialog).getByRole("radio", {
        name: /Gesamtes Portfolio ist Bestandsgeschäft/,
      }),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: /importieren/ }),
    );
    await waitFor(() =>
      expect(importPortfolio).toHaveBeenCalledWith(
        expect.objectContaining({ target: "new", name: "makler-b" }),
      ),
    );
  });

  it("offers the other sheets of a workbook", async () => {
    const tables = [
      { name: "Süd", rows: 2 },
      { name: "Nord", rows: 12 },
    ];
    const parseXlsx = vi.fn(
      async (_file: string, _columns?: unknown, sheet = "Süd") => ({
        ...twoRows,
        report: { ...twoRows.report, sheet: { name: sheet, tables } },
      }),
    );
    renderWithProviders(<Harness />, {
      api: { parseXlsx, listSessions: async () => [] },
    });
    chooseFile("bestand.xlsx");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/2 Tabellenblätter/)).toBeTruthy();
    fireEvent.keyDown(
      within(dialog).getByRole("combobox", { name: "Tabellenblatt" }),
      { key: "Enter" },
    );
    fireEvent.click(screen.getByRole("option", { name: "Nord (12 Zeilen)" }));
    await waitFor(() =>
      expect(parseXlsx).toHaveBeenLastCalledWith(
        expect.any(String),
        {},
        "Nord",
      ),
    );
  });
});
