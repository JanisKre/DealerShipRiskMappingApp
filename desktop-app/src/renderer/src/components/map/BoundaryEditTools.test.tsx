// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressParcels } from "@shared/parcel-picker";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  CENTER,
  editableSites,
  makeParcel,
  makeRisk,
  makeSite,
  plain,
  settle,
} from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { BoundaryEditingNotice } from "./BoundaryEditTools";
import { useParcelPickerStore } from "./parcelPickerStore";

const east = makeParcel(CENTER.lat, CENTER.lon + 0.001);
const found: AddressParcels = {
  status: "found",
  query: "Nebenweg 4, 99999 Musterstadt",
  matchedBy: "address",
  origin: "cadastre",
  parcels: [east],
};
const onFrame = vi.fn();

function Notice({ siteId = "a" }: { siteId?: string | null }): ReactNode {
  const site = useAppStore(
    (s) => s.dealerships.find((d) => d.id === siteId) ?? null,
  );
  return <BoundaryEditingNotice site={site} onFrame={onFrame} />;
}

const show = (
  siteId: string | null = "a",
  api: Partial<Window["api"]> = {},
): ReturnType<typeof renderWithProviders> =>
  renderWithProviders(<Notice siteId={siteId} />, {
    api: { scoreRisk: async () => makeRisk(), ...api },
  });
const text = (): string => plain(document.body.textContent);
const choose = (tool: string): void => {
  fireEvent.click(screen.getByRole("radio", { name: tool }));
};
const lookup = async (address: string): Promise<void> => {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: address } });
  fireEvent.click(screen.getByRole("button", { name: "Suchen" }));
  await settle();
};
const site = (): ReturnType<typeof makeSite> =>
  useAppStore.getState().dealerships[0];

beforeEach(() => {
  onFrame.mockReset();
  editableSites(makeSite("a"));
  useMapStore.getState().setEditing(true);
});

describe("the editing notice", () => {
  it("is there while boundaries are edited and ends with „Fertig“", () => {
    show();
    expect(screen.getByRole("radio", { name: "Punkte" })).toHaveProperty(
      "ariaChecked",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Fertig" }));
    expect(useMapStore.getState().editing).toBe(false);
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("starts every edit with the corner points", () => {
    show();
    choose("Flurstücke");
    expect(useParcelPickerStore.getState().tool).toBe("parcels");
    // A second click on the active tool keeps it.
    choose("Flurstücke");
    expect(useParcelPickerStore.getState().tool).toBe("parcels");
    act(() => useMapStore.getState().setEditing(false));
    act(() => useMapStore.getState().setEditing(true));
    expect(useParcelPickerStore.getState().tool).toBe("points");
  });

  it("asks for a location before parcels or an address can be used", () => {
    show(null);
    choose("Flurstücke");
    expect(text()).toMatch(/Wähle .*Standort/);
    choose("Adresse");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it.each([
    ["loading", "Flurstücke werden geladen…"],
    ["unavailable", "Die Flurstücke konnten nicht geladen werden."],
    ["empty", "Hier liefert das Kataster keine Flurstücke."],
    ["success", "Tippe ein Flurstück an"],
  ] as const)("says what the parcel service does: %s", (status, line) => {
    show();
    choose("Flurstücke");
    act(() => useParcelPickerStore.setState({ siteId: "a", status }));
    expect(text()).toContain(line);
  });

  it("adds that parcels may be missing or were read from a picture", () => {
    show();
    choose("Flurstücke");
    const missing = "nicht alle Flurstücke geliefert";
    const traced = "aus der Flurkarte nachgezeichnet";
    act(() =>
      useParcelPickerStore.setState({ siteId: "a", status: "success" }),
    );
    expect(text()).not.toContain(missing);
    expect(text()).not.toContain(traced);
    act(() =>
      useParcelPickerStore.setState({
        status: "partial",
        origin: "parcelMap",
      }),
    );
    expect(text()).toContain(missing);
    expect(text()).toContain(traced);
    // The parcels of another site say nothing about this one.
    act(() => useParcelPickerStore.setState({ siteId: "b" }));
    expect(text()).toContain("Flurstücke werden geladen…");
  });
});

describe("adding the parcels of a further address", () => {
  it("previews the parcels, then adds them and keeps the address", async () => {
    const success = vi.spyOn(notify, "success");
    const { api } = show("a", { parcelsForAddress: async () => found });
    choose("Adresse");
    expect(screen.getByRole("button", { name: "Suchen" })).toHaveProperty(
      "disabled",
      true,
    );
    await lookup("Nebenweg 4");
    expect(api.parcelsForAddress).toHaveBeenCalledWith(
      "Nebenweg 4",
      CENTER.lat,
      CENTER.lon,
      "Musterweg 1, 99999 Musterstadt-A",
    );
    expect(text()).toContain("Nebenweg 4, 99999 Musterstadt");
    expect(text()).toContain("7.800");
    // The map shows the outline together with the new parcels.
    expect(onFrame).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(onFrame.mock.calls[0][0])).toContain("10.4015");
    const before = site().boundary!;
    expect(before.source).toBe("alkis");

    fireEvent.click(screen.getByRole("button", { name: "Hinzufügen" }));
    await settle();
    expect(site().boundary!.source).toBe("manual");
    expect(site().boundary!.areaSqm).toBeGreaterThan(before.areaSqm);
    expect(site().siteAddresses).toEqual([found.query]);
    expect(useParcelPickerStore.getState().parcels).toEqual([east]);
    expect(success.mock.calls[0][0]).toContain(found.query);
    expect(screen.getByRole("textbox")).toHaveProperty("value", "");
  });

  it("leaves the outline alone when the preview is discarded", async () => {
    show("a", {
      parcelsForAddress: async () => ({ ...found, matchedBy: "point" }),
    });
    choose("Adresse");
    await lookup("Nebenweg 4");
    const before = site().boundary;
    fireEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
    expect(screen.queryByRole("button", { name: "Hinzufügen" })).toBeNull();
    expect(site().boundary).toBe(before);
  });

  it("forgets the preview with the tool", async () => {
    show("a", { parcelsForAddress: async () => found });
    choose("Adresse");
    await lookup("Nebenweg 4");
    choose("Punkte");
    expect(useParcelPickerStore.getState().preview).toBeNull();
  });

  it("says when the address is inside the outline already", async () => {
    show("a", {
      parcelsForAddress: async () => ({
        ...found,
        parcels: [makeParcel(CENTER.lat, CENTER.lon)],
      }),
    });
    choose("Adresse");
    await lookup("Musterweg 1");
    expect(text()).toContain("liegen schon in der Grenze");
    expect(screen.queryByRole("button", { name: "Hinzufügen" })).toBeNull();
  });

  it.each([
    ["invalid", "Bitte Straße und Hausnummer angeben."],
    ["notFound", "Nebenweg 4 wurde in der Nähe des Standorts nicht gefunden."],
    ["noParcels", "Für Nebenweg 4 hat das Kataster kein passendes Flurstück."],
    ["unavailable", "Das Kataster ist gerade nicht erreichbar."],
  ] as const)("explains a lookup without parcels: %s", async (status, line) => {
    show("a", {
      parcelsForAddress: async () => ({
        status,
        query: "Nebenweg 4",
        parcels: [],
      }),
    });
    choose("Adresse");
    await lookup("Nebenweg 4");
    expect(text()).toContain(line);
    expect(onFrame).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Hinzufügen" })).toBeNull();
  });

  it("reports an error of the lookup and can be used again", async () => {
    const failed = vi.spyOn(notify, "failed");
    show("a", {
      parcelsForAddress: async () => {
        throw new Error("offline");
      },
    });
    choose("Adresse");
    await lookup("Nebenweg 4");
    expect(failed.mock.calls[0][1]).toBe("Adresssuche fehlgeschlagen");
    expect(screen.getByRole("button", { name: "Suchen" })).toHaveProperty(
      "disabled",
      false,
    );
  });
});
