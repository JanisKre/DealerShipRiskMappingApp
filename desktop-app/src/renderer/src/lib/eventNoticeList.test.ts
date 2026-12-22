import { describe, expect, it } from "vitest";
import i18n from "@renderer/i18n";
import { localDay, noticeFacts, noticeSites } from "@shared/event-notice";
import { eventNoticeList } from "./eventNoticeList";
import { exportedEventOf } from "./eventExportRequest";
import { replayClockLabel } from "./hailTime";
import {
  summarizeEvent,
  type HailEventCell,
  type HailEventDetail,
} from "@shared/hail-events";

const firstAt = Date.UTC(2026, 5, 12, 16, 10);
const hits = [
  {
    id: "a",
    firstAt,
    hailClass: "large" as const,
    distanceKm: 0.5,
    exposureEur: 777_000,
    lossEur: 233_100,
  },
  {
    id: "b",
    firstAt,
    hailClass: "hail" as const,
    distanceKm: 0,
    exposureEur: 1,
    lossEur: 1,
  },
];
const sites = new Map([
  [
    "a",
    {
      name: "Autohaus A",
      address: "Hauptstr. 1, 01219 Dresden",
      contractId: "V-001",
    },
  ],
  ["b", { name: "Autohaus B" }],
]);

describe("copied location list", () => {
  it("carries address, contract number, time and distance, no amounts", () => {
    const text = eventNoticeList(
      i18n.getFixedT("de"),
      { name: "Test", timed: true, hits },
      sites,
    );
    const [, a, b] = text.split("\n");
    const when = `${localDay(firstAt)} ${replayClockLabel(firstAt)}`;
    expect(a).toMatch(
      /^- Autohaus A, Hauptstr\. 1, 01219 Dresden, Vertragsnr\. V-001: /,
    );
    expect(a).toContain(when);
    expect(a).toMatch(/Großhagel, 0[.,]5 km entfernt$/);
    expect(b).toBe(`- Autohaus B: ${when}, Hagel, über dem Standort`);
    expect(text).not.toMatch(/777|233/);
  });

  it("states no date for a footprint without times", () => {
    const text = eventNoticeList(
      i18n.getFixedT("de"),
      { name: "Test", timed: false, hits },
      sites,
    );
    expect(text).not.toContain("2026");
  });

  it("keeps address and contract number out of the AI facts", () => {
    const names = new Map([...sites].map(([id, s]) => [id, s.name]));
    const facts = noticeFacts("Test", noticeSites(hits, names), 1);
    expect(facts).toContain("Autohaus A");
    expect(facts).not.toMatch(/V-001|Hauptstr|01219/);
  });
});

describe("event of an export request", () => {
  const cells: HailEventCell[] = [
    {
      t: firstAt,
      track: 0,
      c: "hail",
      d: 50,
      p: [9, 48],
      b: [9, 48, 9, 48],
      r: [],
    },
  ];
  const detail = (
    id: string,
    source: "radar" | "simulation",
  ): HailEventDetail => ({
    summary: summarizeEvent(id, source, "Name", true, cells),
    cells,
    evidence: {
      source: "",
      retrievedAt: "",
      method: "",
      confidence: 0,
      fallbackUsed: false,
      limitations: [],
    },
  });

  it("names stored events by id and sends only generated cells", () => {
    expect(exportedEventOf(detail("radar-1", "radar"))).toEqual({
      id: "radar-1",
    });
    expect(exportedEventOf(detail("saved-1", "simulation"))).toEqual({
      id: "saved-1",
    });
    expect(exportedEventOf(detail("sim-1", "simulation"), 12)).toEqual({
      source: "simulation",
      name: "Name",
      cells,
      searched: 12,
    });
  });
});
