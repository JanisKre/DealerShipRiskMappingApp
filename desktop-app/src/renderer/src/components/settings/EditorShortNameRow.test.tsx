// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import {
  expectToast,
  renderApp,
  settle,
  type,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";

// The short name is read once per page load: a fresh module per test.
beforeEach(() => vi.resetModules());

async function show(
  editorShortName?: string,
  api: Partial<DrmApi> = {},
): Promise<FakeApi> {
  const { EditorShortNameRow } = await import("./EditorShortNameRow");
  const view = renderApp(<EditorShortNameRow />, {
    api: {
      getSettings: async () => ({ language: "de", editorShortName }),
      ...api,
    },
  });
  await settle();
  return view.api;
}
const field = (): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>(/^Dein Kürzel/);
const enter = async (value: string): Promise<void> => {
  type(field(), value);
  fireEvent.blur(field());
  await settle();
};

describe("EditorShortNameRow", () => {
  it("shows the stored short name and stores another one", async () => {
    const api = await show("AB");
    expect(field().value).toBe("AB");
    await enter(" AB ");
    expect(api.setSettings).not.toHaveBeenCalled();
    await enter(" CD ");
    expect(api.setSettings).toHaveBeenCalledWith({ editorShortName: "CD" });
    expect(field().value).toBe("CD");
  });

  it("can be emptied", async () => {
    const api = await show("AB");
    await enter("");
    expect(api.setSettings).toHaveBeenCalledWith({ editorShortName: "" });
    expect(field().value).toBe("");
  });

  it("says when it could not be stored", async () => {
    await show(undefined, {
      setSettings: () => Promise.reject(new Error("disk full")),
    });
    await enter("AB");
    await expectToast("Speichern fehlgeschlagen", "disk full");
  });
});
