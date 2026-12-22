// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { A2uiSurface } from "@shared/a2ui";
import type { AnalyzedDealership } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { A2uiSurfaceView } from "./A2uiSurfaceView";

const surface = {
  surfaceId: "s",
  title: "Test",
  components: [
    { id: "root", component: "Column", children: ["sites"] },
    {
      id: "sites",
      component: "KpiCard",
      title: "Standorte",
      value: { "@call": "aggregate", args: { measure: "count", filter: {} } },
    },
  ],
} as unknown as A2uiSurface;

function text(narrowed: boolean, declined = false): string {
  const { container, unmount } = renderWithProviders(
    <A2uiSurfaceView
      surface={surface}
      dealerships={
        [
          { id: "a", name: "A", lat: 51, lon: 13 },
          ...(declined
            ? [
                {
                  id: "b",
                  name: "B",
                  lat: 51,
                  lon: 13,
                  review: { status: "decline", at: "2026-12-01T00:00:00Z" },
                },
              ]
            : []),
        ] as AnalyzedDealership[]
      }
      narrowed={narrowed}
      onOpenLocation={vi.fn()}
    />,
  );
  const shown = container.textContent ?? "";
  unmount();
  return shown;
}

describe("A2uiSurfaceView", () => {
  it("says whole portfolio only while no filter narrows it", () => {
    expect(text(false)).toMatch(/portfolio/i);
    expect(text(true)).not.toMatch(/portfolio/i);
    expect(text(true)).toContain("Aktueller Filter");
  });

  it("says how many declined sites a figure leaves out", () => {
    const shown = text(false, true);
    // Title, the value 1, the note.
    expect(shown).toContain("Standorte11 abgelehnter Standort zählt nicht mit");
    expect(text(false)).not.toContain("abgelehnt");
  });
});
