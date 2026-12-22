// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import {
  currentEditor,
  saveEditorShortName,
} from "@renderer/lib/editorShortName";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ReviewDecisionSection } from "./ReviewDecisionSection";

function site(extra: Partial<AnalyzedDealership> = {}): AnalyzedDealership {
  return {
    id: "a",
    name: "Autohaus",
    lat: 51,
    lon: 13,
    ...extra,
  } as AnalyzedDealership;
}

function mount(d: AnalyzedDealership): ReturnType<typeof renderWithProviders> {
  useAppStore.setState({ dealerships: [d] });
  return renderWithProviders(<ReviewDecisionSectionLive id={d.id} />, {
    api: {
      getSettings: async () => ({ editorShortName: "" }) as never,
      setSettings: async () => ({}) as never,
      saveSession: async () => ({}) as never,
      saveSessionChanges: async () => ({ ok: false }) as never,
    },
  });
}

/** Reads the site from the store, like the detail dialog does. */
function ReviewDecisionSectionLive({ id }: { id: string }): React.JSX.Element {
  const d = useAppStore((s) => s.dealerships.find((x) => x.id === id)!);
  return <ReviewDecisionSection d={d} />;
}

beforeEach(() => {
  useAppStore.setState({ dealerships: [] });
});

describe("ReviewDecisionSection", () => {
  it("says no decision exists yet", () => {
    mount(site());
    expect(screen.getByText("Noch nicht entschieden.")).toBeTruthy();
  });

  it("says when a renewal came after the decision (UW-12)", () => {
    mount(
      site({
        review: { status: "decline", at: "2026-01-05T10:00:00Z" },
        history: [
          {
            kind: "contractChanged",
            field: "assetValue",
            value: "renewal",
            at: "2026-12-10T10:00:00Z",
          },
        ],
      }),
    );
    expect(
      screen.getByText(/Zeit vor der Bestandsaktualisierung/),
    ).toBeTruthy();
  });

  it("saves a clicked status and records it in the history", async () => {
    const { api } = mount(site());
    fireEvent.click(screen.getByRole("radio", { name: "Ablehnen" }));
    await waitFor(() =>
      expect(useAppStore.getState().dealerships[0].review?.status).toBe(
        "decline",
      ),
    );
    const [d] = useAppStore.getState().dealerships;
    expect(d.history?.[0]).toMatchObject({
      kind: "reviewStatusChanged",
      value: "decline",
    });
    expect(api.saveSession).toHaveBeenCalled();
  });

  it("saves the reason on blur, trimmed", async () => {
    mount(site());
    const box = screen.getByRole("textbox", { name: /Begründung/i });
    fireEvent.change(box, { target: { value: "  Netz bis Mai " } });
    fireEvent.blur(box);
    await waitFor(() =>
      expect(useAppStore.getState().dealerships[0].review?.reason).toBe(
        "Netz bis Mai",
      ),
    );
  });

  it("stores the editor short name through the settings", async () => {
    const { api } = mount(site());
    const input = screen.getByRole("textbox", { name: /Kürzel/i });
    fireEvent.change(input, { target: { value: "JK" } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(api.setSettings).toHaveBeenCalledWith({ editorShortName: "JK" }),
    );
  });

  it("adds a short name entered right after the decision to it", async () => {
    await saveEditorShortName("");
    mount(site());
    fireEvent.click(screen.getByRole("radio", { name: "Ablehnen" }));
    expect(await screen.findByText(/ohne Kürzel/)).toBeTruthy();
    const input = screen.getByRole("textbox", { name: /Kürzel/i });
    fireEvent.change(input, { target: { value: "AB" } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(useAppStore.getState().dealerships[0].review?.editor).toBe("AB"),
    );
    // The one entry of the decision, completed; no second one.
    expect(useAppStore.getState().dealerships[0].history).toEqual([
      expect.objectContaining({ value: "decline", editor: "AB" }),
    ]);
  });

  it("never signs an older decision with a new short name", async () => {
    await saveEditorShortName("");
    mount(site({ review: { status: "write", at: "2026-01-05T10:00:00Z" } }));
    const input = screen.getByRole("textbox", { name: /Kürzel/i });
    fireEvent.change(input, { target: { value: "CD" } });
    fireEvent.blur(input);
    await waitFor(() => expect(currentEditor()).toBe("CD"));
    expect(
      useAppStore.getState().dealerships[0].review?.editor,
    ).toBeUndefined();
  });
});
