// @vitest-environment jsdom
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_USAGE, type RunRecord } from "@shared/agent-runs";
import type { DealerCase } from "@shared/dealer-case";
import { domainErrorMessage } from "@shared/domain-errors";
import { proposalBasis, type Proposal } from "@shared/proposals";
import { NO_IMAGE_METHOD } from "@shared/risk-math";
import type {
  AnalyzedDealership,
  BoundaryCandidate,
  DealershipInput,
  Settings,
} from "@shared/types";
import { useLocateRunStore } from "@renderer/lib/locateRun";
import { useScreeningRunStore } from "@renderer/lib/screeningRun";
import { useAppStore } from "@renderer/store/appStore";
import { useGoalStore } from "@renderer/store/goalStore";
import { useMapStore } from "@renderer/store/mapStore";
import { useWorkDialogStore } from "@renderer/store/workDialogStore";
import {
  AT,
  LOT,
  analysedSite,
  bareSite,
  boundary,
  deferred,
  detection,
  resetAppStore,
  routed,
  watchToasts,
  type ShownToast,
} from "@renderer/test/coreFixtures";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ProposalList } from "./ProposalList";
import { WorkDialogs } from "./WorkDialogs";
import { WorkStatusCard } from "./WorkStatusCard";

// The aerial image is a map of its own, tested with the site detail.
vi.mock("@renderer/components/dashboard/detail/BoundaryPreview", () => ({
  BoundaryPreview: ({ compare }: { compare: unknown }) => (
    <div data-testid={compare ? "compared" : "preview"} />
  ),
}));

type Api = NonNullable<Parameters<typeof renderWithProviders>[1]>["api"];
type Hits = Awaited<ReturnType<Window["api"]["geocode"]>>;

let toasts: ShownToast[];
const saveSession = vi.fn(async () => undefined);
beforeEach(() => {
  toasts = watchToasts();
  saveSession.mockReset().mockResolvedValue(undefined);
  localStorage.clear();
  resetAppStore({ saveSession });
  useWorkDialogStore.setState({
    open: null,
    only: undefined,
    baselineId: undefined,
  });
  useGoalStore.setState({ goal: null });
  useScreeningRunStore.setState({ running: false });
  useLocateRunStore.setState({
    running: false,
    done: 0,
    total: 0,
    stopRequested: false,
  });
});
afterEach(() => vi.restoreAllMocks());

const app = (): ReturnType<typeof useAppStore.getState> =>
  useAppStore.getState();
const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole("button", { name });
const click = async (name: string | RegExp): Promise<void> => {
  await act(async () => {
    fireEvent.click(button(name));
  });
};
const escape = (): void => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
};
/** What the analysis reports for a row the geocoder does not know. */
const NOT_FOUND = domainErrorMessage("GEOCODE_NOT_FOUND", "Address not found");
const onAnalyse = vi.fn();
const onReview = vi.fn();
async function mount(
  api: Api = {},
): Promise<ReturnType<typeof renderWithProviders>> {
  const view = renderWithProviders(
    routed(
      <>
        <WorkStatusCard onAnalyse={onAnalyse} onReview={onReview} />
        <WorkDialogs />
      </>,
      "/dashboard",
    ),
    {
      api: {
        getSettings: async () => ({ language: "de" }),
        getPolicy: async () => ({
          state: "none",
          path: "policy.json",
          policy: {},
        }),
        ...api,
      },
    },
  );
  await act(async () => undefined);
  return view;
}

const pausedRun = (extra: Partial<RunRecord> = {}): RunRecord => ({
  id: "run-1",
  kind: "locate",
  status: "paused",
  startedAt: AT,
  updatedAt: AT,
  startedBy: "person",
  ai: false,
  done: 1,
  total: 2,
  usage: NO_USAGE,
  ...extra,
});

describe("clearing addresses", () => {
  const rows: DealershipInput[] = [
    {
      id: "r1",
      name: "Autohaus Eins",
      address: "Musterstr.1, 99990 Musterstadt",
    },
    {
      id: "r2",
      name: "Autohaus Zwei",
      address: "Nirgendwo 9, 99991 Musterdorf",
    },
    { id: "r3", name: "Autohaus Drei" },
  ];
  /** Only the spelled-out street is known to the geocoder. */
  const geocode = async (query: string): Promise<Hits> =>
    query.startsWith("Musterstraße 1,")
      ? [{ label: "1, Musterstraße, 99990 Musterstadt", lat: 50, lon: 10 }]
      : [];

  beforeEach(() => {
    resetAppStore({
      saveSession,
      pendingAnalysis: rows,
      analysisErrors: Object.fromEntries(
        rows.map((row) => [row.id, NOT_FOUND]),
      ),
    });
    useWorkDialogStore.setState({ open: "addresses" });
  });

  it("proposes the corrected spelling and leaves the rest to the user", async () => {
    const { api } = await mount({ geocode });
    expect(screen.getByText("3 Zeilen ohne Vorschlag")).toBeTruthy();
    expect(screen.getByText("Keine Adresse in der Datei")).toBeTruthy();
    await click("3 Adressen suchen");
    await waitFor(() =>
      expect(toasts.at(-1)?.title).toBe("Für 1 Zeile einen Ort gefunden"),
    );
    expect(api.geocode).toHaveBeenCalledWith(
      "Musterstraße 1, 99990 Musterstadt",
      "Autohaus Eins",
    );
    expect(app().proposals).toMatchObject([
      {
        siteId: "r1",
        source: "rule",
        change: { lat: 50, lon: 10, exact: true },
      },
    ]);
    expect(screen.getByText("2 Zeilen ohne Vorschlag")).toBeTruthy();
    // No row moved yet, and the finished run is on record.
    expect(app().pendingAnalysis).toHaveLength(3);
    expect(app().runs).toMatchObject([{ kind: "locate", status: "finished" }]);

    await click("Erneut suchen");
    await waitFor(() =>
      expect(toasts.at(-1)?.title).toMatch(/^Keinen weiteren Ort gefunden/),
    );
  });

  it("shows the progress and stops on request", async () => {
    const first = deferred<Hits>();
    await mount({ geocode: () => first.promise });
    await click("3 Adressen suchen");
    expect(screen.getByText("Adressen werden gesucht: 0 von 3")).toBeTruthy();
    await click("Anhalten");
    expect(button("Anhalten")).toHaveProperty("disabled", true);
    await act(async () => first.resolve([]));
    await waitFor(() => expect(app().runs[0].status).toBe("paused"));
    expect(button("Suche fortsetzen")).toBeTruthy();
  });

  it("places a row by hand", async () => {
    await mount();
    fireEvent.click(
      screen.getAllByRole("button", { name: "Von Hand verorten" })[1],
    );
    const dialog = screen.getByRole("dialog", { name: "Adresse korrigieren" });
    expect(dialog.textContent).toContain("Autohaus Zwei");
    escape();
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Adresse korrigieren" }),
      ).toBeNull(),
    );
    expect(
      screen.getByRole("dialog", { name: "Adressen klären" }),
    ).toBeTruthy();
  });

  it("offers the AI only after the rules, and its places stay proposals", async () => {
    useAppStore.setState({ runs: [pausedRun({ status: "finished" })] });
    const settings: Settings = {
      language: "de",
      llm: { provider: "local", model: "made-up-model" },
    };
    const { api } = await mount({
      getSettings: async () => settings,
      geocode: async (query: string) =>
        query === "Richtiger Weg 9, 99991 Musterdorf"
          ? [{ label: "9, Richtiger Weg, 99991 Musterdorf", lat: 51, lon: 9 }]
          : [],
      suggestAddressRepairs: async () => [
        { id: "r1", address: "Auch falsch 1, 99990 Musterstadt" },
        { id: "r2", address: "Richtiger Weg 9, 99991 Musterdorf" },
      ],
    });
    fireEvent.click(
      await screen.findByRole("button", {
        name: "KI-Vorschlag für 2 Adressen",
      }),
    );
    await waitFor(() => expect(app().proposals).toHaveLength(1));
    // The row without an address is not sent, nor any name.
    expect(api.suggestAddressRepairs).toHaveBeenCalledWith({
      rows: [
        { id: "r1", address: rows[0].address },
        { id: "r2", address: rows[1].address },
      ],
    });
    expect(app().proposals[0]).toMatchObject({
      siteId: "r2",
      source: "ai",
      status: "open",
      change: { lat: 51, lon: 9, exact: false },
    });
    expect(
      await screen.findByText(/KI-Vorschlag · in der Adresssuche/),
    ).toBeTruthy();
  });

  it("is limited to the rows of a goal and says when all have a place", async () => {
    useWorkDialogStore.setState({ open: "addresses", only: ["r2"] });
    await mount();
    expect(screen.getByText("1 Zeile ohne Vorschlag")).toBeTruthy();
    expect(screen.queryByText("Autohaus Eins")).toBeNull();
    act(() => useAppStore.setState({ pendingAnalysis: [] }));
    expect(screen.getByText("Jede Zeile hat ihren Ort.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /suchen/ })).toBeNull();
  });

  it("reports that the results could not be saved", async () => {
    saveSession.mockRejectedValue(new Error("disk full"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await mount({ geocode });
    await click("3 Adressen suchen");
    await waitFor(() =>
      expect(toasts.at(-1)).toMatchObject({
        kind: "error",
        description: "disk full",
      }),
    );
    expect(button("Erneut suchen")).toBeTruthy();
  });
});

describe("proposed changes", () => {
  const site = analysedSite("Nord", {
    address: "Alter Weg 1",
    lat: 48,
    lon: 11,
  });
  const proposal = (
    id: string,
    change: Proposal["change"],
    extra: Partial<Proposal> = {},
  ): Proposal => ({
    id,
    siteId: "Nord",
    at: AT,
    source: "rule",
    change,
    basis: proposalBasis(change, site),
    status: "open",
    ...extra,
  });
  const address = (exact: boolean): Proposal["change"] => ({
    kind: "address",
    address: "Neuer Weg 2",
    lat: 49,
    lon: 12,
    exact,
  });
  const show = (proposals: Proposal[]): void => {
    resetAppStore({ saveSession, dealerships: [site], proposals });
    renderWithProviders(
      <ProposalList proposals={proposals} empty="Nichts offen" />,
    );
  };
  const text = (): string =>
    (document.body.textContent ?? "").replace(/\u00a0/g, " ");

  it("show every kind of value as the app writes it", () => {
    show([
      proposal("count", {
        kind: "contract",
        field: "declaredVehicles",
        value: 1200,
      }),
      proposal("group", {
        kind: "contract",
        field: "group",
        value: "Gruppe Süd",
      }),
      proposal("place", address(false)),
      proposal(
        "answer",
        {
          kind: "dealerAnswer",
          question: "hailNet",
          value: "no",
          quote: "Wir haben keine Netze.",
        },
        { reason: "reply", source: "ai", by: "test-model" },
      ),
    ]);
    expect(text()).toContain("nicht angegeben → 1.200");
    expect(text()).toContain("nicht angegeben → Gruppe Süd");
    expect(text()).toContain("Alter Weg 1 → Neuer Weg 2");
    expect(text()).toContain("Kein Treffer auf der Hausnummer selbst");
    expect(text()).toContain("nicht beantwortet → nein");
    expect(text()).toContain("Wörtlich vom Händler: „Wir haben keine Netze.“");
    expect(text()).toContain(
      "KI-Vorschlag (test-model) · aus der Antwort des Händlers gelesen",
    );
  });

  it("are accepted together only where the rules are certain", async () => {
    const proposals = [
      proposal("sure-1", address(true)),
      proposal("sure-2", { kind: "reanalyse" }),
      proposal("near", address(false)),
    ];
    show(proposals);
    const accept = vi.fn(async (_ids: string[]) => ({
      accepted: 1,
      failed: { "sure-2": "busy" },
    }));
    act(() => useAppStore.setState({ acceptProposals: accept }));
    await click("2 sichere Treffer übernehmen");
    expect(accept).toHaveBeenCalledWith(["sure-1", "sure-2"]);
    expect(toasts.at(-1)).toMatchObject({
      kind: "warning",
      title: "1 Änderung wurde nicht ausgeführt",
      description: "Eine Analyse läuft. Versuche es danach noch einmal.",
    });
  });

  it.each([
    [
      "stale",
      "Der Wert hat sich seitdem geändert, deshalb bleibt der neuere stehen.",
    ],
    ["whatever", "Versuche es noch einmal; der Standort ist unverändert."],
  ])("say why one was not carried out: %s", async (reason, description) => {
    show([proposal("p", address(true))]);
    act(() =>
      useAppStore.setState({
        acceptProposals: async () => ({ accepted: 0, failed: { p: reason } }),
      }),
    );
    await click("Übernehmen");
    expect(toasts.at(-1)?.description).toBe(description);
  });

  it("can be rejected, and a failed save is reported", async () => {
    show([proposal("p", address(true))]);
    await click("Ablehnen");
    expect(app().proposals[0].status).toBe("rejected");
    act(() =>
      useAppStore.setState({
        rejectProposals: async () => {
          throw new Error("disk full");
        },
      }),
    );
    await click("Ablehnen");
    expect(toasts.at(-1)).toMatchObject({
      kind: "error",
      title: "Speichern fehlgeschlagen",
    });
  });

  it("stay listed when decided, newest first, with an undo where there is one", async () => {
    show([
      proposal("old", address(true), {
        status: "rejected",
        decidedAt: "2026-12-01T10:00:00.000Z",
      }),
      proposal(
        "new",
        { kind: "contract", field: "deductibleEur", value: 500 },
        {
          status: "accepted",
          decidedAt: "2026-12-02T10:00:00.000Z",
          before: { value: 1000 },
        },
      ),
      proposal("gone", address(true), {
        siteId: "weg",
        status: "undone",
        decidedAt: "2026-11-01T10:00:00.000Z",
      }),
    ]);
    expect(screen.getByText("Nichts offen")).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(
      [
        "ÜbernommenAutohaus Nord · Selbstbehalt (€)Rückgängig",
        "AbgelehntAutohaus Nord · Adresse",
        "Rückgängig gemachtStandort nicht mehr im Bestand · Adresse",
      ],
    );
    // Changed again since: the newer value stays.
    await click("Rückgängig");
    expect(toasts.at(-1)?.title).toBe("1 Änderung wurde nicht ausgeführt");
  });
});

describe("checking boundaries side by side", () => {
  const candidate: BoundaryCandidate = {
    source: "alkis",
    provider: "alkis-parcel",
    areaSqm: 7200,
    confidence: 0.6,
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [11, 48],
          [11.002, 48],
          [11.002, 48.002],
          [11, 48],
        ],
      ],
    },
  };
  const inDoubt = (
    id: string,
    extra: Partial<AnalyzedDealership> = {},
  ): AnalyzedDealership =>
    analysedSite(id, {
      boundary: boundary({
        reviewRequired: true,
        confidence: 0.5,
        candidates: [candidate],
      }),
      ...extra,
    });
  const tile = (name: string): ReturnType<typeof within> =>
    within(screen.getByRole("region", { name }));

  it("adopts another computed outline after looking at it", async () => {
    const updateBoundaryAndRescore = vi.fn(async () => undefined);
    const saveBoundaryEdit = vi.fn(async () => undefined);
    resetAppStore({
      saveSession,
      dealerships: [inDoubt("Nord")],
      updateBoundaryAndRescore,
      saveBoundaryEdit,
    });
    useWorkDialogStore.setState({ open: "boundaries" });
    await mount();
    const nord = tile("Autohaus Nord");
    const other = nord.getByRole("button", { name: /7\.200 m²/ });
    fireEvent.click(other);
    expect(nord.getByTestId("compared")).toBeTruthy();
    fireEvent.click(other);
    expect(nord.queryByTestId("compared")).toBeNull();
    fireEvent.click(other);
    await act(async () => {
      fireEvent.click(nord.getByRole("button", { name: "Umriss übernehmen" }));
    });
    expect(updateBoundaryAndRescore).toHaveBeenCalledWith(
      "Nord",
      expect.objectContaining({
        provider: "alkis-parcel",
        areaSqm: 7200,
        polygon: candidate.polygon,
      }),
    );
    expect(saveBoundaryEdit).toHaveBeenCalledWith("Nord");
    expect(toasts.at(-1)?.title).toMatch(
      /übernommen; die Fahrzeuge wurden neu/,
    );
  });

  it("keeps the outline open when the decision could not be saved", async () => {
    resetAppStore({
      saveSession,
      dealerships: [inDoubt("Nord")],
      confirmBoundary: async () => {
        throw new Error("disk full");
      },
    });
    useWorkDialogStore.setState({ open: "boundaries" });
    await mount();
    await click("Grenze passt");
    expect(toasts.at(-1)).toMatchObject({
      kind: "error",
      title: "Speichern fehlgeschlagen",
    });
    expect(button("Grenze passt")).toHaveProperty("disabled", false);
  });

  it("pages through many and opens a site on the map", async () => {
    resetAppStore({
      saveSession,
      dealerships: Array.from({ length: 7 }, (_, i) => inDoubt(`${i + 1}`)),
    });
    useWorkDialogStore.setState({ open: "boundaries" });
    await mount();
    expect(screen.getAllByTestId("preview")).toHaveLength(6);
    expect(screen.getByText("7 von 7 noch offen")).toBeTruthy();
    expect(button("Zurück")).toHaveProperty("disabled", true);
    await click("Weiter");
    expect(screen.getAllByTestId("preview")).toHaveLength(1);
    expect(screen.getByText(/Seite 2 von 2/)).toBeTruthy();
    await click("Zurück");
    expect(screen.getAllByTestId("preview")).toHaveLength(6);

    fireEvent.click(
      tile("Autohaus 2").getByRole("button", { name: "Standort öffnen" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("route").textContent).toBe("/");
    expect(app().selectedId).toBe("2");
    expect(useMapStore.getState().detailDialogId).toBe("2");
  });

  it("says how often the AI agreed with what was decided", async () => {
    const answered = (
      id: string,
      value: string,
      kind: "boundaryConfirmed" | "boundaryChanged",
    ): AnalyzedDealership =>
      analysedSite(id, {
        siteAnswers: [
          {
            question: "boundaryFits",
            source: "model",
            value,
            at: "2026-12-01T00:00:00.000Z",
          },
        ],
        history: [{ kind, at: "2026-12-02T00:00:00.000Z" }],
      });
    resetAppStore({
      saveSession,
      dealerships: [
        answered("1", "yes", "boundaryConfirmed"),
        answered("2", "yes", "boundaryChanged"),
        answered("3", "no", "boundaryConfirmed"),
      ],
    });
    useWorkDialogStore.setState({ open: "boundaries" });
    await mount();
    fireEvent.click(button(/Wie oft lag die KI wie du\?.*1 von 3/));
    expect(screen.getByText(/du hast sie geändert: 1\./)).toBeTruthy();
  });
});

describe("the work status", () => {
  const due: DealerCase = {
    id: "case",
    topic: "questionnaire",
    status: "sent",
    createdAt: "2026-01-01T08:00:00Z",
    createdBy: "person",
    contact: "info@autohaus.example",
    sentAt: "2026-01-01T09:00:00Z",
    dueAt: "2026-01-15",
  };

  it("shows nothing for an empty portfolio", async () => {
    await mount();
    expect(screen.queryByText(/prüffertig/)).toBeNull();
  });

  it("leads to each kind of open work and back", async () => {
    const change = { kind: "reanalyse" } as const;
    const site = analysedSite("Nord", {
      dealerCases: [due],
      address: "Musterweg 1",
    });
    resetAppStore({
      saveSession,
      dealerships: [site],
      pendingAnalysis: [
        { id: "r1", name: "Ohne Ort", address: "Nirgendwo 1" },
        bareSite("Wartet"),
      ],
      analysisErrors: { r1: NOT_FOUND },
      proposals: [
        {
          id: "p",
          siteId: "Nord",
          at: AT,
          source: "rule",
          change,
          basis: proposalBasis(change, site),
          status: "open",
        },
      ],
    });
    await mount();
    const dialogs: Array<[string, string]> = [
      ["1 Adresse klären", "Adressen klären"],
      ["1 Vorschlag entscheiden", "Vorgeschlagene Änderungen"],
      ["1 Händlervorgang bearbeiten", "Händlervorgänge"],
      ["1 Standort entscheiden", "Entscheidungen"],
    ];
    for (const [open, title] of dialogs) {
      await click(open);
      expect(screen.getByRole("dialog").textContent).toContain(title);
      escape();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
    await click("1 Standort analysieren");
    expect(onAnalyse).toHaveBeenCalledOnce();
  });

  it("starts the review with the sites that have open points", async () => {
    // No aerial image could be loaded, so nothing was counted.
    resetAppStore({
      saveSession,
      dealerships: [
        analysedSite("Ohne Bild", {
          detection: detection(0, {
            evidence: {
              source: "test",
              retrievedAt: AT,
              method: NO_IMAGE_METHOD,
              confidence: 0,
              fallbackUsed: true,
              limitations: [],
            },
          }),
        }),
      ],
    });
    await mount();
    await click("Hinweise an 1 Standort prüfen");
    expect(onReview).toHaveBeenCalledWith(["Ohne Bild"]);
  });

  it("resumes a paused address search in its dialog", async () => {
    resetAppStore({
      saveSession,
      pendingAnalysis: [{ id: "r1", name: "Ohne Ort", address: "Nirgendwo 1" }],
      analysisErrors: { r1: NOT_FOUND },
      runs: [pausedRun()],
    });
    await mount({ geocode: async () => [] });
    await click("Fortsetzen");
    expect(
      screen.getByRole("dialog", { name: "Adressen klären" }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(app().runs).toMatchObject([
        { id: "run-1", status: "finished", done: 2, total: 2 },
      ]),
    );
  });

  it("does not resume a screening run while another one is running", async () => {
    resetAppStore({
      saveSession,
      dealerships: [analysedSite("Nord")],
      runs: [pausedRun({ kind: "screening" })],
    });
    useScreeningRunStore.setState({ running: true });
    await mount();
    await click("Fortsetzen");
    expect(toasts.at(-1)?.title).toMatch(/^Gerade läuft schon eine Analyse/);
  });

  it("says when a run could not be discarded", async () => {
    saveSession.mockRejectedValue(new Error("disk full"));
    resetAppStore({
      saveSession,
      dealerships: [analysedSite("Nord")],
      runs: [pausedRun()],
    });
    await mount();
    await click("Verwerfen");
    expect(toasts.at(-1)).toMatchObject({
      kind: "error",
      title: "Speichern fehlgeschlagen",
    });
  });
});

describe("messages to dealers", () => {
  const openCases = async (dealerCase: DealerCase): Promise<void> => {
    resetAppStore({
      saveSession,
      dealerships: [analysedSite("Nord", { dealerCases: [dealerCase] })],
    });
    useWorkDialogStore.setState({ open: "dealers" });
    await mount({ writeClipboardText: async () => ({ ok: true }) });
    fireEvent.click(screen.getByText("Autohaus Nord"));
  };
  const sent: DealerCase = {
    id: "case",
    topic: "questionnaire",
    status: "sent",
    createdAt: "2026-01-01T08:00:00Z",
    createdBy: "person",
    contact: "info@autohaus.example",
    sentAt: "2026-01-01T09:00:00Z",
    remindedAt: "2026-01-16T09:00:00Z",
    dueAt: "2026-01-30",
  };
  const stored = (): DealerCase => app().dealerships[0].dealerCases![0];

  it("store the address when the field is left, and only a usable one", async () => {
    await openCases({ ...sent, contact: undefined });
    const contact = screen.getByLabelText("E-Mail-Adresse des Händlers");
    fireEvent.change(contact, { target: { value: "kein Kontakt" } });
    fireEvent.blur(contact);
    expect(contact.getAttribute("aria-invalid")).toBe("true");
    expect(saveSession).not.toHaveBeenCalled();
    fireEvent.change(contact, { target: { value: "neu@autohaus.example" } });
    await act(async () => {
      fireEvent.blur(contact);
    });
    expect(stored().contact).toBe("neu@autohaus.example");
  });

  it("show when they went out and when the reminder did", async () => {
    await openCases(sent);
    expect(
      screen.getByText(/Gesendet am 01\.01\.2026, Erinnerung am 16\.01\.2026/),
    ).toBeTruthy();
  });

  it("report a failed save", async () => {
    await openCases(sent);
    saveSession.mockRejectedValue(new Error("disk full"));
    await click("Erinnerung gesendet");
    expect(toasts.at(-1)).toMatchObject({
      kind: "error",
      title: "Speichern fehlgeschlagen",
      description: "disk full",
    });
  });
});

describe("a goal", () => {
  const measured: Settings = {
    language: "de",
    llm: { provider: "claude", model: "claude-opus-5-6", hasApiKey: true },
  };
  const ask = async (sentence: string): Promise<void> => {
    fireEvent.change(await screen.findByLabelText("Ziel in einem Satz"), {
      target: { value: sentence },
    });
    await click("Schritte vorschlagen");
  };

  beforeEach(() => {
    resetAppStore({
      saveSession,
      dealerships: [
        analysedSite("Nord", {
          boundary: boundary({ reviewRequired: true, polygon: LOT }),
        }),
      ],
      pendingAnalysis: [bareSite("Wartet")],
    });
  });

  it("can be cancelled while the model works, and its failure is shown", async () => {
    const answer = deferred<never>();
    const { api } = await mount({
      getSettings: async () => measured,
      translateGoal: () => answer.promise,
    });
    await click("Ziel festlegen");
    await ask("Mach alles prüffertig");
    await click("Abbrechen");
    expect(api.cancelLlmRequest).toHaveBeenCalledOnce();
    expect(useGoalStore.getState().goal).toBeNull();

    api.translateGoal.mockRejectedValueOnce(new Error("model overloaded"));
    await ask("Mach alles prüffertig");
    expect(await screen.findByText(/model overloaded/)).toBeTruthy();
    // Typing takes the message away.
    fireEvent.change(screen.getByLabelText("Ziel in einem Satz"), {
      target: { value: "Mach" },
    });
    expect(screen.queryByText(/model overloaded/)).toBeNull();
  });

  it("names open work left out of it, and can be set anew", async () => {
    await mount({
      getSettings: async () => measured,
      translateGoal: async () => ({
        plan: { steps: ["analyse"], filter: {} },
      }),
    });
    await click("Ziel festlegen");
    await ask("Analysiere alles");
    expect(screen.getByText("„Analysiere alles“")).toBeTruthy();
    const other = screen.getByText(
      "Nicht im Ziel, aber hier offen",
    ).parentElement!;
    expect(other.textContent).toContain("1 Grenze prüfen");
    await click("Neues Ziel");
    expect(useGoalStore.getState().goal).toBeNull();
    expect(screen.getByLabelText("Ziel in einem Satz")).toBeTruthy();
  });

  it("starts the analysis of its sites and reports a failed start", async () => {
    const resumeAnalysis = vi.fn(async () => {
      throw new Error("queue gone");
    });
    useAppStore.setState({ resumeAnalysis });
    useGoalStore.setState({
      goal: { ids: ["Wartet", "Nord"], steps: ["analyse"], withoutZone: 2 },
    });
    await mount();
    await click("Ziel fortsetzen");
    expect(
      screen.getByText(/2 weitere Standorte haben noch keine Hagelzone/),
    ).toBeTruthy();
    await click(/^Starten/);
    expect(resumeAnalysis).toHaveBeenCalledWith(["Wartet"]);
    expect(useWorkDialogStore.getState().open).toBeNull();
    expect(toasts.at(-1)?.kind).toBe("error");
  });

  it("says when no site fits", async () => {
    useGoalStore.setState({
      goal: { ids: [], steps: ["analyse"], withoutZone: 0 },
    });
    await mount();
    await click("Ziel fortsetzen");
    expect(
      screen.getByText("Kein Standort passt zu dieser Auswahl."),
    ).toBeTruthy();
  });
});
