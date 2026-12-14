// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, screen } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";
import { ReviewDecisionSection } from "@renderer/components/dashboard/detail/ReviewDecisionSection";
import {
  installFakeApi,
  renderWithProviders,
} from "@renderer/test/renderWithProviders";
import { loadEditorShortName, saveEditorShortName } from "./editorShortName";

describe("editor short name", () => {
  it("prefills the site's review field with the name set in the settings (D39)", async () => {
    const api = {
      getSettings: async () => ({ editorShortName: "" }) as never,
      setSettings: async () => ({}) as never,
    };
    installFakeApi(api);
    // Read once at startup, empty …
    expect(await loadEditorShortName()).toBeUndefined();
    // … then set on the settings page.
    await saveEditorShortName("UC");
    expect(await loadEditorShortName()).toBe("UC");

    renderWithProviders(
      <ReviewDecisionSection
        d={
          { id: "a", name: "Autohaus", lat: 51, lon: 13 } as AnalyzedDealership
        }
      />,
      { api },
    );
    // After the hook's own load has settled, the name is still there.
    await act(async () => {
      await loadEditorShortName();
    });
    expect(screen.getByLabelText<HTMLInputElement>("Kürzel").value).toBe("UC");
  });
});
