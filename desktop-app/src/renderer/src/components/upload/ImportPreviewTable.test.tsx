// @vitest-environment jsdom
import { useState } from "react";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SiteAnswer } from "@shared/site-questions";
import type { DealershipInput, Settings } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import {
  deferred,
  watchToasts,
  type ShownToast,
} from "@renderer/test/coreFixtures";
import {
  buildPreviewRows,
  editPreviewRow,
  type PreviewRow,
} from "./importPreview";
import { ImportPreviewTable } from "./ImportPreviewTable";

type Api = NonNullable<Parameters<typeof renderWithProviders>[1]>["api"];
type Hits = Awaited<ReturnType<Window["api"]["geocode"]>>;

const hit = (label: string): Hits => [{ label, lat: 48, lon: 11 }];
/** A hit as Nominatim writes it: the house number is its own part. */
const house = (
  number: number,
  street: string,
  town = "99990 Musterstadt",
): Hits => hit(`${number}, ${street}, ${town}`);

const input = (
  id: string,
  address?: string,
  name = `Autohaus ${id}`,
): DealershipInput => ({ id, name, ...(address ? { address } : {}) });

/** The table with the row state the import form keeps around it. */
function Harness({
  initial,
  skipped = [],
}: Readonly<{
  initial: PreviewRow[];
  skipped?: Array<{ row: number; message: string }>;
}>): React.JSX.Element {
  const [rows, setRows] = useState(initial);
  return (
    <ImportPreviewTable
      rows={rows}
      skipped={skipped}
      onPatch={(id, patch) =>
        setRows((list) =>
          list.map((row) =>
            row.row.id !== id
              ? row
              : patch.include !== undefined
                ? { ...row, include: patch.include }
                : editPreviewRow(row, patch),
          ),
        )
      }
      onToggleAll={(include) =>
        setRows((list) => list.map((row) => ({ ...row, include })))
      }
    />
  );
}

function mount(
  rows: DealershipInput[],
  api: Api = {},
): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(
    <Harness
      initial={buildPreviewRows(
        rows,
        rows.map((_, i) => i + 2),
        [],
        [],
      )}
    />,
    { api },
  );
}

const rowOf = (name: string): HTMLElement =>
  screen.getByText(name).closest("tr") as HTMLElement;
const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole("button", { name });

afterEach(() => vi.restoreAllMocks());

describe("checking the addresses of an import", () => {
  it("looks every address up by address and name and shows how exactly it was found", async () => {
    const { api } = mount(
      [
        input("Nord", "Musterweg 1, 99990 Musterstadt"),
        input("Ost", "Musterweg 2, 99990 Musterstadt"),
        input("West", "Musterweg 3, 99990 Musterstadt"),
        input("Fern", "Musterweg 4, 99990 Musterstadt"),
      ],
      {
        geocode: async (query: string) => {
          if (query.includes("Musterweg 1")) return house(1, "Musterweg");
          if (query.includes("Musterweg 2"))
            return hit("Musterweg, 99990 Musterstadt");
          if (query.includes("Musterweg 3"))
            return house(3, "Musterweg", "88888 Beispielhausen");
          throw new Error("offline");
        },
      },
    );
    expect(
      within(rowOf("Autohaus Nord")).getByText(
        "Wird über die Adresse verortet",
      ),
    ).toBeTruthy();

    fireEvent.click(button("Adressen prüfen (4)"));
    await screen.findByText("Prüfung fehlgeschlagen");

    expect(api.geocode).toHaveBeenCalledWith(
      "Musterweg 1, 99990 Musterstadt",
      "Autohaus Nord",
    );
    expect(
      within(rowOf("Autohaus Ost")).getByText(
        "Nur die Straße gefunden, nicht Nr. 2 – der Standort wird ungenau verortet",
      ),
    ).toBeTruthy();
    expect(
      within(rowOf("Autohaus West")).getByText(
        "Gefunden in PLZ 88888 statt 99990 – bitte prüfen",
      ),
    ).toBeTruthy();
    // The rough hits now count as rows that need a look; the exact one not.
    fireEvent.click(button("Nur mit Hinweisen (2)"));
    expect(screen.queryByText("Autohaus Nord")).toBeNull();
    expect(screen.getByText("Autohaus Ost")).toBeTruthy();
    // Everything has an answer: nothing is left to check.
    expect(
      screen.queryByRole("button", { name: /Adressen prüfen/ }),
    ).toBeNull();
  });

  it("stops after the running lookup when asked to", async () => {
    const first = deferred<Hits>();
    const { api } = mount(
      [
        input("Nord", "Musterweg 1, 99990 Musterstadt"),
        input("Ost", "Musterweg 2, 99990 Musterstadt"),
      ],
      { geocode: () => first.promise },
    );
    fireEvent.click(button("Adressen prüfen (2)"));
    expect(
      within(rowOf("Autohaus Nord")).getByText("Wird geprüft…"),
    ).toBeTruthy();
    fireEvent.click(button("Prüfung anhalten"));
    await act(async () => first.resolve(house(1, "Musterweg")));

    expect(button("Adressen prüfen (1)")).toBeTruthy();
    expect(api.geocode).toHaveBeenCalledTimes(1);
  });

  it("drops an answer for an address that was edited meanwhile", async () => {
    const answer = deferred<Hits>();
    mount([input("Nord", "Musterweg 1, 99990 Musterstadt")], {
      geocode: () => answer.promise,
    });
    fireEvent.click(button("Adressen prüfen (1)"));
    fireEvent.click(button("„Autohaus Nord“ bearbeiten"));
    fireEvent.change(screen.getByLabelText("Adresse"), {
      target: { value: "Neuer Weg 9, 99990 Musterstadt" },
    });
    fireEvent.click(button("Übernehmen"));
    await act(async () => answer.resolve(house(1, "Musterweg")));

    expect(screen.queryByText("1, Musterweg, 99990 Musterstadt")).toBeNull();
    // The new text has not been looked up.
    expect(button("Adressen prüfen (1)")).toBeTruthy();
  });
});

describe("correcting an address the geocoder does not know", () => {
  /** Finds only the spelled-out street. */
  const spelledOut = async (query: string): Promise<Hits> =>
    /straße/i.test(query) ? hit(query.replace(/^(\S+) (\d+)/, "$2, $1")) : [];

  it("offers the corrected spelling and takes it over on a click", async () => {
    mount([input("Nord", "Musterstr. 1, 99990 Musterstadt")], {
      geocode: spelledOut,
    });
    fireEvent.click(button("Adressen prüfen (1)"));
    await screen.findByText("Korrekturvorschlag (Abkürzung ausgeschrieben)");
    expect(screen.getByText("Adresse nicht gefunden")).toBeTruthy();

    fireEvent.click(button("Übernehmen"));
    expect(screen.queryByText(/Korrekturvorschlag/)).toBeNull();
    expect(screen.queryByText("Musterstr. 1, 99990 Musterstadt")).toBeNull();
    // Found now, so there is nothing left to check or to look at.
    expect(screen.queryByText("Adresse nicht gefunden")).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Adressen prüfen/ }),
    ).toBeNull();
  });

  it("keeps the address of the file when the suggestion is dismissed", async () => {
    mount([input("Nord", "Musterstr. 1, 99990 Musterstadt")], {
      geocode: spelledOut,
    });
    fireEvent.click(button("Adressen prüfen (1)"));
    fireEvent.click(await screen.findByRole("button", { name: "Verwerfen" }));
    expect(screen.queryByText(/Korrekturvorschlag/)).toBeNull();
    expect(screen.getByText("Musterstr. 1, 99990 Musterstadt")).toBeTruthy();
    expect(screen.getByText("Adresse nicht gefunden")).toBeTruthy();
  });

  it("accepts several pure spelling fixes in one step", async () => {
    mount(
      [
        input("Nord", "Musterstr. 1, 99990 Musterstadt"),
        input("Ost", "Beispielstr. 2, 99991 Beispielhausen"),
      ],
      { geocode: spelledOut },
    );
    fireEvent.click(button("Adressen prüfen (2)"));
    await screen.findByText("2 Adressen weichen nur in der Schreibweise ab");
    fireEvent.click(button("2 Korrekturen übernehmen"));
    expect(screen.queryByText(/Korrekturvorschlag/)).toBeNull();
    for (const old of ["Musterstr. 1", "Beispielstr. 2"])
      expect(
        screen.queryByText(new RegExp(old.replace(".", "\\."))),
      ).toBeNull();
  });

  it("warns when the suggestion was confirmed only on the street", async () => {
    mount([input("Nord", "Musterstr. 7, 99990 Musterstadt")], {
      geocode: async (query: string) =>
        /straße/i.test(query) ? hit("Musterstraße, 99990 Musterstadt") : [],
    });
    fireEvent.click(button("Adressen prüfen (1)"));
    expect(
      await screen.findByText(
        "Nur die Straße gefunden, nicht Nr. 7 – der Standort wird ungenau verortet",
      ),
    ).toBeTruthy();
  });
});

describe("the AI suggestion for addresses still not found", () => {
  const settings = (llm: Settings["llm"]): Settings => ({
    language: "de",
    llm,
  });
  const cloud = settings({
    provider: "custom",
    model: "made-up-model",
    baseUrl: "https://ai.example.com/v1",
  });
  const local = settings({ provider: "local", model: "made-up-model" });
  const noPolicy = async (): ReturnType<Window["api"]["getPolicy"]> => ({
    state: "none",
    path: "policy.json",
    policy: {},
  });
  const unknown = input("Nord", "Irgendwo 1, 99990 Musterstadt");
  let toasts: ShownToast[];

  async function checked(api: Api): Promise<ReturnType<typeof mount>> {
    toasts = watchToasts();
    const view = mount([unknown], {
      geocode: async (query: string) =>
        query.startsWith("Richtiger Weg") ? hit(query) : [],
      getPolicy: noPolicy,
      ...api,
    });
    fireEvent.click(button("Adressen prüfen (1)"));
    await screen.findByText("Adresse nicht gefunden");
    return view;
  }

  it("sends addresses to a cloud provider only after the opt-in for it", async () => {
    const { api } = await checked({
      getSettings: async () => cloud,
      suggestAddressRepairs: async ({ rows }) =>
        rows.map((r) => ({
          id: r.id,
          address: "Richtiger Weg 1, 99990 Musterstadt",
        })),
    });
    const ask = await screen.findByRole("button", {
      name: "KI-Vorschlag für 1 Adresse holen",
    });
    expect(ask).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByLabelText(/an ai\.example\.com senden/));
    fireEvent.click(ask);

    await screen.findByText("Korrekturvorschlag der KI");
    expect(api.suggestAddressRepairs).toHaveBeenCalledWith({
      rows: [{ id: "Nord", address: "Irgendwo 1, 99990 Musterstadt" }],
      consentOrigin: "https://ai.example.com",
    });
    expect(toasts.at(-1)).toMatchObject({
      kind: "success",
      title: "1 Vorschlag der KI, vom Geocoder gefunden",
    });
    fireEvent.click(button("Übernehmen"));
    expect(screen.queryByText("Irgendwo 1, 99990 Musterstadt")).toBeNull();
  });

  it("asks a local model directly and says when it has no usable answer", async () => {
    const { api } = await checked({
      getSettings: async () => local,
      suggestAddressRepairs: async () => [
        { id: "Nord", address: "Auch falsch 1, 99990 Musterstadt" },
      ],
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "KI-Vorschlag für 1 Adresse" }),
    );
    await waitFor(() =>
      expect(toasts.at(-1)).toMatchObject({
        kind: "info",
        title: "Die KI hat keine Adresse gefunden, die der Geocoder bestätigt.",
      }),
    );
    expect(api.suggestAddressRepairs).toHaveBeenCalledWith({
      rows: [{ id: "Nord", address: "Irgendwo 1, 99990 Musterstadt" }],
    });
    expect(screen.queryByText("Korrekturvorschlag der KI")).toBeNull();
  });

  it("reports a failed request and stays usable", async () => {
    await checked({
      getSettings: async () => local,
      suggestAddressRepairs: async () => {
        throw new Error("model not loaded");
      },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "KI-Vorschlag für 1 Adresse" }),
    );
    await waitFor(() =>
      expect(toasts.at(-1)).toMatchObject({
        kind: "error",
        title: "KI-Vorschlag nicht verfügbar",
        description: "model not loaded",
      }),
    );
    expect(button("KI-Vorschlag für 1 Adresse")).toHaveProperty(
      "disabled",
      false,
    );
  });

  it("is not offered when the policy cannot be read", async () => {
    await checked({
      getSettings: async () => local,
      getPolicy: async () => {
        throw new Error("unreadable");
      },
    });
    expect(screen.queryByRole("button", { name: /KI-Vorschlag/ })).toBeNull();
  });
});

describe("editing and choosing rows", () => {
  const two = [
    input("Nord", "Musterweg 1, 99990 Musterstadt"),
    input("Ost", "Musterweg 2, 99990 Musterstadt"),
  ];

  it("saves an edit with Enter and drops it with Escape or Cancel", () => {
    mount(two);
    const edit = (): void => {
      fireEvent.click(button(/^„Autohaus (Nord|Neu)“ bearbeiten$/));
    };
    edit();
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Autohaus Neu" },
    });
    fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Enter" });
    expect(screen.getByText("Autohaus Neu")).toBeTruthy();

    edit();
    fireEvent.change(screen.getByLabelText("Adresse"), {
      target: { value: "Anderer Weg 5, 99990 Musterstadt" },
    });
    fireEvent.keyDown(screen.getByLabelText("Adresse"), { key: "Enter" });
    expect(screen.getByText("Anderer Weg 5, 99990 Musterstadt")).toBeTruthy();

    for (const leave of [
      () => fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Escape" }),
      () =>
        fireEvent.keyDown(screen.getByLabelText("Adresse"), { key: "Escape" }),
      () => fireEvent.click(button("Abbrechen")),
    ]) {
      edit();
      fireEvent.change(screen.getByLabelText("Name"), {
        target: { value: "Verworfen" },
      });
      leave();
      expect(screen.queryByText("Verworfen")).toBeNull();
      expect(screen.getByText("Autohaus Neu")).toBeTruthy();
    }
  });

  it("ticks single rows and all rows that can be placed", () => {
    mount([...two, input("Ohne")]);
    fireEvent.click(button(/Nur mit Hinweisen/));
    expect(screen.getByText("2 von 3 ausgewählt")).toBeTruthy();
    const all = screen.getByRole("checkbox", { name: "Alle auswählen" });
    expect(all.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByRole("checkbox", { name: "„Autohaus Ohne“ importieren" }),
    ).toHaveProperty("disabled", true);

    fireEvent.click(
      screen.getByRole("checkbox", { name: "„Autohaus Nord“ importieren" }),
    );
    expect(screen.getByText("1 von 3 ausgewählt")).toBeTruthy();
    expect(all.getAttribute("aria-checked")).toBe("false");
  });

  it("lists long imports in pages", () => {
    mount(
      Array.from({ length: 60 }, (_, i) =>
        input(`${i}`, `Musterweg ${i + 1}, 99990 Musterstadt`),
      ),
    );
    expect(screen.queryByText("Autohaus 55")).toBeNull();
    fireEvent.click(button("10 weitere anzeigen"));
    expect(screen.getByText("Autohaus 55")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /weitere anzeigen/ }),
    ).toBeNull();
  });
});

describe("what the preview says about a row", () => {
  it("names duplicates, doubtful coordinates and bad postcodes", () => {
    const rows = [
      { ...input("Nord", "Musterweg 1, 99990 Musterstadt") },
      { ...input("Kopie", "Musterweg 1, 99990 Musterstadt") },
      { ...input("Tausch"), lat: 11, lon: 48 },
      { ...input("Paris"), lat: 48.8, lon: 2.3 },
      { ...input("Ort"), lat: 48, lon: 11 },
      input("Kurz", "Musterweg 2, 9999 Musterstadt"),
      input("Ohne", "Musterweg 3, Musterstadt"),
    ];
    renderWithProviders(
      <Harness
        initial={buildPreviewRows(rows, undefined, [], []).map((row, i) => ({
          ...row,
          ...(i === 1 ? { duplicateOfRow: 2, possibleDuplicateOfRow: 2 } : {}),
          ...(i === 0 ? { duplicateOfExisting: "Autohaus Alt" } : {}),
          ...(i === 5
            ? { postcodeWarning: { kind: "malformed", found: "9999" } }
            : {}),
          ...(i === 6 ? { postcodeWarning: { kind: "missing" } } : {}),
        }))}
        skipped={[{ row: 9, message: "Row has no name" }]}
      />,
    );
    const text = (name: string): string => rowOf(name).textContent ?? "";
    expect(text("Autohaus Nord")).toContain(
      "Schon im Portfolio als „Autohaus Alt“ – wird übersprungen",
    );
    expect(text("Autohaus Kopie")).toContain("Dublette von Zeile 2");
    expect(text("Autohaus Kopie")).toContain("gleiche Adresse, anderer Name");
    expect(text("Autohaus Tausch")).toContain("Breite/Länge vertauscht?");
    expect(text("Autohaus Paris")).toContain("außerhalb Deutschlands");
    expect(text("Autohaus Kurz")).toContain(
      "„9999“ ist keine fünfstellige PLZ",
    );
    expect(text("Autohaus Ohne")).toContain("PLZ fehlt");
    expect(screen.getByText("1 Zeile nicht übernommen")).toBeTruthy();

    // All rows are shown once the filter is off, the clean one as well.
    fireEvent.click(button("Nur mit Hinweisen (6)"));
    expect(text("Autohaus Ort")).toContain("Koordinaten aus der Datei");
  });

  it("shows which contract values a renewal row changes", () => {
    const [base] = buildPreviewRows([input("Nord")], [2], [], []);
    const answer = (value: string): SiteAnswer => ({
      question: "hailNet",
      value,
      source: "dealer",
      at: "2026-12-01",
    });
    const matched: PreviewRow = {
      ...base,
      include: true,
      renewal: {
        match: { kind: "matched", existingId: "s1", by: "address" },
        existingName: "Autohaus Alt",
        changes: [{ field: "deductibleEur", before: 1000, after: 2500 }],
        answers: [{ after: answer("yes") }],
      },
    };
    const same: PreviewRow = {
      ...base,
      row: input("Gleich"),
      include: true,
      renewal: {
        match: { kind: "matched", existingId: "s2", by: "name" },
        existingName: "Autohaus Gleich",
        changes: [],
      },
    };
    const unclear: PreviewRow = {
      ...base,
      row: input("Unklar", "Musterweg 1, 99990 Musterstadt"),
      placement: "address",
      renewal: {
        match: { kind: "ambiguous", by: "name", count: 2 },
        changes: [],
      },
    };
    renderWithProviders(<Harness initial={[matched, same, unclear]} />);
    expect(rowOf("Autohaus Unklar").textContent).toContain(
      "Passt zu 2 Standorten mit diesem Namen – nicht zugeordnet",
    );
    fireEvent.click(button("Nur mit Hinweisen (1)"));
    const nord = rowOf("Autohaus Nord").textContent ?? "";
    expect(nord).toContain("Aktualisiert „Autohaus Alt“ (gleiche Adresse)");
    expect(nord).toMatch(/1\.000\s€\s→\s2\.500\s€/);
    expect(nord).toMatch(/–\s→\sja/);
    expect(rowOf("Autohaus Gleich").textContent).toContain(
      "Keine Änderung der Vertragsdaten",
    );
  });
});
