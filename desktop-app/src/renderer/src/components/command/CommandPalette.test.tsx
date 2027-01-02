// @vitest-environment jsdom
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import i18n from "@renderer/i18n";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  analyzedSite,
  renderApp,
  route,
  settle,
  site,
  expectToast,
  toasts,
  type,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";
import { CommandPalette } from "./CommandPalette";

const NORD = analyzedSite("nord", "Autohaus Nordlicht", 9_000, {
  address: "Musterweg 1, 12345 Musterstadt, Deutschland",
});
const SUED = site("sued", "Autohaus Südwind");

beforeEach(() => {
  useAppStore.setState({ dealerships: [NORD, SUED] });
});

function Host(): React.JSX.Element {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        öffnen
      </button>
      <CommandPalette open={open} onOpenChange={setOpen} />
    </>
  );
}

function open(api: Partial<DrmApi> = {}): FakeApi {
  return renderApp(<Host />, { at: "/settings", api }).api;
}

const search = (): HTMLElement =>
  screen.getByPlaceholderText("Suchen oder Befehl eingeben…");

async function run(name: string | RegExp): Promise<void> {
  fireEvent.click(screen.getByRole("option", { name }));
  await settle();
}

describe("finding a command", () => {
  it("finds a page by a word that stands for it", () => {
    open();
    type(search(), "Fahrzeugwert");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Parameter",
    ]);
  });

  it("says when nothing matches", () => {
    open();
    type(search(), "qwertz");
    expect(screen.getByText("Keine Treffer.")).toBeTruthy();
  });

  it("selects the language, not a location with that word in its address", () => {
    open();
    type(search(), "Deutsch");
    const [first] = screen.getAllByRole("option");
    expect(first.textContent).toBe("Deutsch");
    expect(first.getAttribute("aria-selected")).toBe("true");
  });

  it("puts a location first that fits better than any command", () => {
    open();
    type(search(), "Südwind");
    expect(screen.getAllByRole("option")[0].textContent).toBe(
      "Autohaus Südwind",
    );
  });
});

describe("running a command", () => {
  it("shows a location on the map and closes", async () => {
    open();
    await run(/Autohaus Nordlicht/);
    expect(useAppStore.getState().selectedId).toBe("nord");
    expect(route()).toBe("/");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens a page", async () => {
    open();
    await run("Dashboard");
    expect(route()).toBe("/dashboard");
  });

  it("starts an empty portfolio after saving the open one", async () => {
    const api = open();
    await run("Neues Portfolio");
    expect(api.saveSession).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().dealerships).toEqual([]);
    expect(route()).toBe("/");
  });

  it.each([
    ["Standortliste ein-/ausblenden", "locationsPanelOpen"],
    ["KI-Assistent ein-/ausblenden", "chatPanelOpen"],
  ] as const)("toggles a panel (%s) and shows its state", async (name, key) => {
    useMapStore.setState({ [key]: false });
    open();
    expect(screen.getByRole("option", { name }).textContent).toBe(name);
    await run(name);
    expect(useMapStore.getState()[key]).toBe(true);
    expect(route()).toBe("/");
    fireEvent.click(screen.getByText("öffnen"));
    expect(
      screen.getByRole("option", { name: new RegExp(name) }).textContent,
    ).toBe(`${name}An`);
  });

  it("switches a map layer", async () => {
    const before = useMapStore.getState().layers.parcels;
    open();
    await run(/Flurstücke/);
    expect(useMapStore.getState().layers.parcels).toBe(!before);
  });

  it("changes the colours", async () => {
    open();
    await run("Dunkel");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    fireEvent.click(screen.getByText("öffnen"));
    await run("Hell");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("stores and applies another language", async () => {
    const api = open();
    await run("English");
    expect(api.setSettings).toHaveBeenCalledWith({ language: "en" });
    await waitFor(() => expect(i18n.language).toBe("en"));
  });

  it("keeps the language when it could not be stored", async () => {
    open({ setSettings: () => Promise.reject(new Error("disk full")) });
    await run("English");
    expect(i18n.language).toBe("de");
    await expectToast("Die Sprache ließ sich nicht ändern");
    await expectToast("disk full");
  });
});

describe("importing a portfolio", () => {
  it("reads the chosen file and asks where its rows go", async () => {
    const api = open({
      parseCsv: async () => ({
        rows: [{ id: "w", name: "Autohaus Westtor", address: "Musterweg 2" }],
        report: {
          format: "csv",
          totalRows: 1,
          importedRows: 1,
          skippedRows: 0,
          duplicateRows: 0,
          columnMapping: { name: "Name", address: "Adresse" },
          issues: [],
          warnings: [],
          createdAt: "2026-03-02T09:00:00.000Z",
        },
      }),
    });
    await run("Portfolio importieren (CSV / Excel)…");
    const picker =
      document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(
      ["Name;Adresse\nAutohaus Westtor;Musterweg 2"],
      "west.csv",
    );
    fireEvent.change(picker, { target: { files: [file] } });
    const dialog = await screen.findByRole("dialog");
    expect(api.parseCsv.mock.calls[0][0]).toContain("Autohaus Westtor");
    expect(dialog.textContent).toContain("west");
  });

  it("does nothing when no file was chosen", async () => {
    const api = open();
    const picker =
      document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(picker, { target: { files: [] } });
    await settle();
    expect(api.parseCsv).not.toHaveBeenCalled();
    expect(toasts()).toBe("");
  });
});
