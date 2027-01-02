// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import type { PlaceSuggestion } from "@shared/ipc-schema";
import { useDealerDirectoryStore } from "@renderer/store/dealerDirectoryStore";
import { useMapStore } from "@renderer/store/mapStore";
import { deferred, routed } from "@renderer/test/coreFixtures";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { Omnibox } from "./Omnibox";

type Found = Awaited<ReturnType<Window["api"]["placesAutocomplete"]>>;
type Props = React.ComponentProps<typeof Omnibox>;

const place = (
  n: number,
  extra: Partial<PlaceSuggestion> = {},
): PlaceSuggestion => ({
  label: `Autohaus ${n}, Musterweg ${n}, Musterstadt`,
  lat: 48 + n / 100,
  lon: 11,
  ...extra,
});
const found = (
  suggestions: PlaceSuggestion[],
  extra: Partial<Found> = {},
): Found => ({
  suggestions,
  onlineUnavailable: false,
  proxySignInMissing: false,
  ...extra,
});

function mount(
  props: Partial<Props> = {},
  search: () => Promise<Found> = async () => found([place(1), place(2)]),
): ReturnType<typeof renderWithProviders> & {
  onPickAddress: Mock<Props["onPickAddress"]>;
  onAskQuestion: Mock<Props["onAskQuestion"]>;
} {
  const onPickAddress = vi.fn<Props["onPickAddress"]>();
  const onAskQuestion = vi.fn<Props["onAskQuestion"]>();
  const view = renderWithProviders(
    routed(
      <Omnibox
        onPickAddress={onPickAddress}
        onAskQuestion={onAskQuestion}
        {...props}
      />,
    ),
    {
      api: {
        placesAutocomplete: search,
        dealerDirectoryStatus: async () => null,
        dealerDirectoryUpdate: async () => null,
      },
    },
  );
  return { ...view, onPickAddress, onAskQuestion };
}

const field = (): HTMLInputElement =>
  screen.getByRole<HTMLInputElement>("textbox");
const type = (value: string): void => {
  fireEvent.change(field(), { target: { value } });
};
/** Lets the debounce pass and the answer arrive. */
const settle = (ms = 300): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const toAddress = (): void => {
  fireEvent.click(screen.getByRole("radio", { name: "Adresssuche" }));
};
const send = (): HTMLElement => screen.getByRole("button", { name: "Senden" });

beforeEach(() => {
  vi.useFakeTimers();
  useDealerDirectoryStore.setState({ status: null, update: null });
  useMapStore.setState({ view: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("adding a location by its address", () => {
  it("searches once typing pauses, near the map's view", async () => {
    useMapStore.setState({ view: { center: [50, 9], zoom: 11 } });
    const { api } = mount({ modes: ["address"] });
    type("Mu");
    await settle();
    expect(api.placesAutocomplete).not.toHaveBeenCalled();

    type("Must");
    await settle(200);
    type(" Musterweg ");
    await settle(299);
    expect(api.placesAutocomplete).not.toHaveBeenCalled();
    await settle(1);
    expect(api.placesAutocomplete).toHaveBeenCalledTimes(1);
    expect(api.placesAutocomplete).toHaveBeenCalledWith("Musterweg", {
      lat: 50,
      lon: 9,
      zoom: 11,
    });
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });

  it("adds the clicked suggestion and empties the field", async () => {
    const { onPickAddress } = mount({ modes: ["address"] });
    expect(send()).toHaveProperty("disabled", true);
    type("Musterweg");
    await settle();
    fireEvent.click(screen.getAllByRole("option")[1]);
    expect(onPickAddress).toHaveBeenCalledWith({
      label: place(2).label,
      lat: 48.02,
      lon: 11,
    });
    expect(field().value).toBe("");
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("adds the highlighted suggestion with the arrow keys and Enter", async () => {
    const { onPickAddress } = mount({ modes: ["address"] });
    type("Musterweg");
    await settle();
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onPickAddress).toHaveBeenCalledWith(
      expect.objectContaining({ label: place(2).label }),
    );
  });

  it("adds the first suggestion with the send button", async () => {
    const { onPickAddress } = mount({ modes: ["address"] });
    type("Musterweg");
    await settle();
    fireEvent.click(send());
    expect(onPickAddress).toHaveBeenCalledWith(
      expect.objectContaining({ label: place(1).label }),
    );
  });

  it("closes the list with Escape or a click elsewhere and reopens it on focus", async () => {
    const { onPickAddress } = mount({ modes: ["address"] });
    type("Musterweg");
    await settle();
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(screen.queryByRole("option")).toBeNull();
    fireEvent.focus(field());
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("option")).toBeNull();
    // With the list closed, Enter still adopts the best hit.
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onPickAddress).toHaveBeenCalledOnce();
  });

  it("shows eight places at first and more on demand", async () => {
    mount({ modes: ["address"] }, async () =>
      found(Array.from({ length: 11 }, (_, i) => place(i + 1))),
    );
    type("Autohaus");
    await settle();
    expect(screen.queryByText("Autohaus 9")).toBeNull();
    fireEvent.click(screen.getByText("3 weitere Treffer anzeigen (noch 3)"));
    expect(screen.getByText("Autohaus 9")).toBeTruthy();
    expect(screen.queryByText(/weitere Treffer/)).toBeNull();
    expect(document.activeElement).toBe(field());
  });

  it("ignores an answer that arrives after the text changed", async () => {
    const slow = deferred<Found>();
    const answers = [slow.promise, Promise.resolve(found([place(7)]))];
    mount({ modes: ["address"] }, () => answers.shift()!);
    type("Muster");
    await settle();
    type("Musterstadt");
    await settle();
    await act(async () => slow.resolve(found([place(3)])));
    expect(screen.getByText("Autohaus 7")).toBeTruthy();
    expect(screen.queryByText("Autohaus 3")).toBeNull();
  });
});

describe("what the address search says when something is missing", () => {
  const noHits: Array<[string, Partial<Found>, RegExp]> = [
    ["nothing was found", {}, /^Keine Treffer$/],
    [
      "the online search is down",
      { onlineUnavailable: true },
      /nicht erreichbar, und lokal gibt es keinen Treffer/,
    ],
    [
      "the proxy sign-in is missing",
      { onlineUnavailable: true, proxySignInMissing: true },
      /Anmeldung am Proxy fehlt/,
    ],
  ];
  it.each(noHits)("when %s", async (_case, extra, text) => {
    mount({ modes: ["address"] }, async () => found([], extra));
    type("Musterweg");
    await settle();
    expect(screen.getByRole("status").textContent).toMatch(text);
    expect(send()).toHaveProperty("disabled", true);
  });

  it("marks local hits while the online search is down", async () => {
    mount({ modes: ["address"] }, async () =>
      found([place(1, { sources: ["overture"] })], { onlineUnavailable: true }),
    );
    type("Musterweg");
    await settle();
    expect(screen.getByRole("status").textContent).toContain(
      "nur Treffer aus dem lokalen Händlerverzeichnis",
    );
    // The licence line names every source of the list.
    expect(screen.getByText(/OpenStreetMap · Photon/).textContent).toContain(
      "Overture Maps",
    );
  });

  it("says that the search failed, without the technical message", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mount({ modes: ["address"] }, async () => {
      throw new Error("Error invoking remote method 'places:autocomplete'");
    });
    type("Musterweg");
    await settle();
    expect(screen.getByText("Suche fehlgeschlagen")).toBeTruthy();
    expect(screen.queryByText(/remote method/)).toBeNull();
  });

  it("links to the settings when a newer dealer directory exists", async () => {
    useDealerDirectoryStore.setState({
      update: {
        latestRelease: "2026-12-17.0",
        checkedAt: "2026-12-20",
        updateAvailable: true,
      },
    });
    mount({ modes: ["address"] });
    type("Musterweg");
    await settle();
    expect(
      screen.getByText(/Neues Overture-Release 2026-12-17\.0 verfügbar/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Aktualisieren" }));
    expect(screen.getByTestId("route").textContent).toBe("/settings");
  });

  it("reads the directory's state once when it is not known yet", async () => {
    useDealerDirectoryStore.setState({ status: undefined });
    const { api } = mount({ modes: ["address"] });
    await settle(0);
    expect(api.dealerDirectoryStatus).toHaveBeenCalledOnce();
    expect(useDealerDirectoryStore.getState().status).toBeNull();
  });
});

describe("asking the chat", () => {
  it("sends the question with Enter and empties the field", () => {
    const { onAskQuestion, api } = mount({ modes: ["chat"] });
    type("  Welche Standorte sind offen?  ");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onAskQuestion).toHaveBeenCalledWith("Welche Standorte sind offen?");
    expect(field().value).toBe("");
    expect(api.placesAutocomplete).not.toHaveBeenCalled();
  });

  it("keeps the question when it was refused, and sends no empty one", () => {
    const { onAskQuestion } = mount({ modes: ["chat"] });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onAskQuestion).not.toHaveBeenCalled();
    onAskQuestion.mockReturnValue(false);
    type("Warum?");
    fireEvent.click(send());
    expect(field().value).toBe("Warum?");
  });

  it("switches between chat and address and keeps the chosen mode", async () => {
    const { api } = mount();
    toAddress();
    expect(field().placeholder).toBe("Adresse hinzufügen…");
    // A second click on the active mode does not leave it empty.
    toAddress();
    type("Musterweg");
    await settle();
    expect(api.placesAutocomplete).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    expect(field().placeholder).toBe("Frage an die KI stellen…");
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("turns the send button into a stop button while an answer runs", () => {
    const onStop = vi.fn();
    mount({ modes: ["chat"], onStop, compact: true });
    expect(screen.queryByRole("button", { name: "Senden" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Antwort stoppen" }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("starts from an offered sentence with the caret behind it", async () => {
    mount({ modes: ["chat"], draft: { text: "Dashboard mit ", key: 1 } });
    await settle(20);
    expect(field().value).toBe("Dashboard mit ");
    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe("Dashboard mit ".length);
  });
});

describe("importing a file from the composer", () => {
  it("passes the chosen file on and accepts the same one again", async () => {
    const onUploadFile = vi.fn();
    const { container } = mount({ modes: ["chat"], onUploadFile });
    const picker =
      container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const open = vi.spyOn(picker, "click");
    fireEvent.click(
      screen.getByRole("button", { name: "CSV / Excel importieren" }),
    );
    expect(open).toHaveBeenCalledOnce();

    const file = new File(["Name"], "haendler.csv");
    await act(async () => {
      fireEvent.change(picker, { target: { files: [file] } });
    });
    expect(onUploadFile).toHaveBeenCalledWith(file);
    expect(picker.value).toBe("");
  });
});
