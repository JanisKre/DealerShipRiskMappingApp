// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { RelocateDialog } from "./RelocateDialog";

const site = {
  id: "a",
  name: "Autohaus Nord",
  address: "Autohaus Nord, Alte Str. 1, 01067 Dresden",
  lat: 51,
  lon: 13,
} as AnalyzedDealership;
const relocate = vi.fn();
const onOpenChange = vi.fn();

function mount(): void {
  renderWithProviders(
    <MemoryRouter>
      <RelocateDialog d={site} open onOpenChange={onOpenChange} />
    </MemoryRouter>,
  );
}
const apply = (): HTMLButtonElement =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Korrigieren" });

async function typePoint(text: string): Promise<void> {
  fireEvent.change(screen.getByRole("combobox"), { target: { value: text } });
  fireEvent.click(await screen.findByRole("option"));
}

beforeEach(() => {
  relocate.mockReset().mockResolvedValue(true);
  onOpenChange.mockReset();
  useAppStore.setState({
    dealerships: [
      site,
      { id: "b", name: "Autohaus Süd", lat: 48.0005, lon: 11 },
    ] as AnalyzedDealership[],
    analyzing: false,
    analyzingIds: [],
    pendingAnalysis: [],
    relocateDealership: relocate,
  });
});

describe("RelocateDialog", () => {
  it("waits for a change and says so", () => {
    mount();
    expect(apply().disabled).toBe(true);
    expect(screen.getByText("Noch nichts geändert.")).toBeTruthy();
  });

  it("moves to typed coordinates, drops the far address and warns", async () => {
    mount();
    await typePoint("48.0, 11.0");
    expect(screen.getByText(/Anderes Gelände/)).toBeTruthy();
    expect(
      screen.getByText(/Autohaus Süd liegt nur 56 m entfernt/),
    ).toBeTruthy();
    const address = screen.getByLabelText<HTMLInputElement>("Adresse");
    expect(address.value).toBe("");
    fireEvent.change(address, { target: { value: "Neue Str. 5, 80331 M" } });
    fireEvent.click(apply());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(relocate).toHaveBeenCalledWith("a", {
      address: "Neue Str. 5, 80331 M",
      lat: 48,
      lon: 11,
    });
  });

  it("keeps the stored address form for a small shift", async () => {
    mount();
    await typePoint("51.0005, 13.0");
    fireEvent.click(apply());
    await waitFor(() => expect(relocate).toHaveBeenCalled());
    expect(relocate.mock.calls[0][1].address).toBe(site.address);
  });

  it("stays open with the entries when the analysis fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    relocate.mockRejectedValue(new Error("offline"));
    mount();
    fireEvent.change(screen.getByLabelText("Adresse"), {
      target: { value: "Alte Str. 2, 01067 Dresden" },
    });
    expect(screen.getByText("Gleiches Gelände")).toBeTruthy();
    fireEvent.click(apply());
    expect(
      await screen.findByText("Autohaus Nord wurde nicht geändert"),
    ).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLInputElement>("Adresse").value).toBe(
      "Alte Str. 2, 01067 Dresden",
    );
  });

  it("is blocked while an analysis runs", () => {
    useAppStore.setState({ analyzing: true });
    mount();
    expect(apply().disabled).toBe(true);
    expect(screen.getByText(/laufende Analyse/)).toBeTruthy();
  });

  it("gives an unlocated row a place, starting from the file's address", async () => {
    const locateInput = vi.fn(async () => undefined);
    const row = { id: "u", name: "Autohaus Ohneort", address: "Weg 99, Ort" };
    useAppStore.setState({
      locateInput,
      // Another batch runs; this row already failed in it.
      analyzing: true,
      analysisErrors: { u: "Address could not be resolved: Weg 99" },
    });
    renderWithProviders(
      <MemoryRouter>
        <RelocateDialog d={row} open onOpenChange={onOpenChange} />
      </MemoryRouter>,
    );
    const search = screen.getByRole<HTMLInputElement>("combobox");
    expect(search.value).toBe("Weg 99, Ort");
    const analyze = screen.getByRole<HTMLButtonElement>("button", {
      name: "Analysieren",
    });
    expect(analyze.disabled).toBe(true);
    expect(screen.getByText(/Wähle einen Treffer/)).toBeTruthy();
    await typePoint("47.0, 11.0");
    expect(screen.queryByText(/Anderes Gelände/)).toBeNull();
    fireEvent.click(analyze);
    expect(locateInput).toHaveBeenCalledWith("u", {
      address: "Weg 99, Ort",
      lat: 47,
      lon: 11,
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
