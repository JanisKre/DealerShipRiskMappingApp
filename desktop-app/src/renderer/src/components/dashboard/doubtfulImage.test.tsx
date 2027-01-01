// @vitest-environment jsdom
import { MemoryRouter } from "react-router-dom";
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TFunction } from "i18next";
import type { AnalyzedDealership, DetectionResult } from "@shared/types";
import type { ImagerySelection } from "@shared/imagery-sources";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { NO_IMAGE_METHOD } from "@shared/risk-math";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { DataCompletenessBanner } from "./DataCompletenessBanner";
import { DetectionImageryNote } from "./DetectionImageryNote";
import { buildAttention } from "./detail/attention";

/** Counts that 0.8.2 made on white orthophotos, and how they are repaired. */

const BW = "DOP20 Baden-Württemberg";
const imagery = (more: Partial<ImagerySelection> = {}): ImagerySelection => ({
  mode: "auto",
  chosen: {
    id: "dop:BW",
    kind: "state-dop",
    label: BW,
    capturedAt: "2026-06-01",
    dateSource: "bkg-flight-index",
    resolutionM: 0.2,
    zoom: 20,
    attribution: "© LGL-BW",
    state: "BW",
  },
  reason: "newest",
  candidates: [],
  toleranceDays: 183,
  resolvedAt: "2026-12-01T00:00:00Z",
  ...more,
});
const esriChosen: ImagerySelection["chosen"] = {
  ...imagery().chosen,
  id: "esri:z19",
  kind: "esri",
  label: "Esri World Imagery",
  state: undefined,
};
const site = (
  id: string,
  detection: Partial<DetectionResult>,
  vehicleSource = "none",
): AnalyzedDealership =>
  ({
    id,
    name: id,
    lat: 48.78,
    lon: 9.18,
    detection: {
      vehicleCount: 0,
      confidence: 0.9,
      model: "dealer_vehicles",
      imagery: imagery(),
      ...detection,
    },
    risk: {
      overallScore: 40,
      perils: [],
      eal: 0,
      exposureEur: 0,
      ealBreakdown: { hailDetail: { vehicleSource } },
    },
  }) as unknown as AnalyzedDealership;

const pageText = (): string =>
  (document.body.textContent ?? "").replace(/[\u00a0\u202f]/g, " ");
const banner = (dealerships: AnalyzedDealership[]): void => {
  renderWithProviders(
    <MemoryRouter>
      <DataCompletenessBanner dealerships={dealerships} />
    </MemoryRouter>,
  );
};

const reanalyze = vi.fn(async () => undefined);
beforeEach(() => {
  reanalyze.mockClear();
  useAppStore.setState({ analyzing: false, reanalyzeDealerships: reanalyze });
});

describe("the banner", () => {
  it("reanalyzes missing and doubtful images with one button", () => {
    banner([
      site("blank", {}),
      site("missing", {
        evidence: { method: NO_IMAGE_METHOD },
      } as Partial<DetectionResult>),
      site("checked", { imagery: imagery({ coverage: 1 }) }),
      site("counted", { vehicleCount: 12 }, "detected"),
    ]);
    expect(pageText()).toContain("Bei 1 Standort hat eine frühere Version");
    fireEvent.click(
      screen.getByRole("button", {
        name: "2 Standorte mit fraglichem Bild neu analysieren",
      }),
    );
    expect(reanalyze).toHaveBeenCalledWith(["missing", "blank"]);
  });

  it("appears for a doubtful zero alone, also where the EAL looks complete", () => {
    // An old portfolio can carry an EAL from the asset value.
    banner([site("blank", {}, "assetValue")]);
    expect(pageText()).toContain("1 Standort mit fraglicher Fahrzeugzahl");
    expect(screen.getByRole("button").textContent).toContain(
      "1 Standort mit fraglichem Bild neu analysieren",
    );
  });

  it("offers counts made on a coarse image during an outage", () => {
    const chosen = { ...esriChosen, resolutionM: 0.5 };
    const away = { id: "dop:NW", label: "DOP10 NRW" };
    banner([
      site("outage", {
        vehicleCount: 20,
        imagery: imagery({
          chosen,
          coverage: 1,
          unavailable: [{ ...away, gap: "unreachable" }],
        }),
      }),
      site("no-image-there", {
        vehicleCount: 20,
        imagery: imagery({
          chosen,
          coverage: 1,
          unavailable: [{ ...away, gap: "blank" }],
        }),
      }),
    ]);
    expect(pageText()).toContain("schärferen Luftbild nicht geantwortet");
    fireEvent.click(screen.getByRole("button"));
    expect(reanalyze).toHaveBeenCalledWith(["outage"]);
  });

  it("keeps its wording for images that did not load", () => {
    banner([
      site("missing", {
        evidence: { method: NO_IMAGE_METHOD },
      } as Partial<DetectionResult>),
    ]);
    expect(pageText()).toContain("1 Standort ohne Bild neu analysieren");
    expect(pageText()).not.toContain("frühere Version");
  });
});

describe("the site's notices", () => {
  const keys = (d: AnalyzedDealership): string[] =>
    buildAttention(
      ((key: string) => key) as unknown as TFunction,
      d,
      [d],
      DEFAULT_RISK_PARAMETERS,
      () => undefined,
      () => undefined,
      undefined,
      () => void reanalyze(),
    ).map((item) => item.key);

  it("say at the top that the image was too coarse or incomplete", () => {
    const complete = imagery({ coverage: 1 });
    const partial = imagery({ coverage: 0.72 });
    const limitations = [
      "Imagery resolution 0.5 m/px is coarser than the detector supports (≤ 0.25 m/px); the vehicle count is likely too low",
    ];
    const count = (more: Partial<DetectionResult>): string[] =>
      keys(site("a", { vehicleCount: 20, ...more }));
    expect(count({ imagery: complete })).not.toContain("lowCount");
    expect(count({ imagery: partial })).toContain("lowCount");
    expect(
      count({
        imagery: complete,
        evidence: { limitations } as DetectionResult["evidence"],
      }),
    ).toContain("lowCount");
    // The number entered by hand does not depend on the image.
    expect(count({ imagery: partial, manualVehicleCount: 31 })).not.toContain(
      "lowCount",
    );
  });

  it("offer a new analysis when the sharper image was only away", () => {
    const notices = (gap: "unreachable" | "blank"): string[] =>
      buildAttention(
        ((key: string) => key) as unknown as TFunction,
        site("a", {
          vehicleCount: 20,
          imagery: imagery({
            chosen: { ...esriChosen, resolutionM: 0.5 },
            coverage: 1,
            unavailable: [{ id: "dop:NW", label: "DOP10 NRW", gap }],
          }),
          evidence: {
            limitations: [
              "Imagery resolution 0.5 m/px is coarser than the detector supports (≤ 0.25 m/px); the vehicle count is likely too low",
            ],
          } as DetectionResult["evidence"],
        }),
        [],
        DEFAULT_RISK_PARAMETERS,
        () => undefined,
        () => undefined,
        undefined,
        () => void reanalyze(),
      ).flatMap((n) => (n.key === "lowCount" ? [n.action?.label ?? "-"] : []));
    expect(notices("unreachable")).toEqual(["review.reanalyze"]);
    // The service has no image there: asking again changes nothing.
    expect(notices("blank")).toEqual(["-"]);
  });

  it("say that a count may come from a blank image", () => {
    expect(keys(site("a", {}))).toContain("doubtfulImage");
    expect(
      keys(
        site("a", {
          vehicleCount: 9,
          evidence: { retrievedAt: "2026-12-20T10:00:00Z" },
        } as Partial<DetectionResult>),
      ),
    ).toContain("doubtfulImage");
    expect(
      keys(site("a", { imagery: imagery({ coverage: 1 }) })),
    ).not.toContain("doubtfulImage");
    expect(keys(site("a", { manualVehicleCount: 0 }))).not.toContain(
      "doubtfulImage",
    );
  });
});

describe("the image note", () => {
  const note = (
    selection: ImagerySelection,
    more: Partial<DetectionResult> = {},
  ): string => {
    renderWithProviders(
      <DetectionImageryNote
        detection={
          site("a", { vehicleCount: 12, imagery: selection, ...more }).detection
        }
      />,
    );
    return pageText();
  };

  it("names a source without an image once, whatever its endpoints", () => {
    const text = note(
      imagery({
        chosen: esriChosen,
        coverage: 1,
        unavailable: [
          { id: "dop:BW", label: BW, gap: "blank" },
          { id: "dop:BW", label: BW, endpoint: "alternate", gap: "blank" },
        ],
      }),
    );
    expect(text.split("lieferte hier kein Bild").length - 1).toBe(1);
    expect(text).toContain("gezählt wurde auf „Esri World Imagery“");
    expect(text).not.toContain("Bild unvollständig");
  });

  it("does not report a source whose second endpoint was used", () => {
    const text = note(
      imagery({
        coverage: 1,
        unavailable: [{ id: "dop:BW", label: BW, gap: "blank" }],
      }),
    );
    expect(text).not.toContain("lieferte hier");
  });

  it("says when part of the image is missing", () => {
    expect(note(imagery({ coverage: 0.949 }))).toContain(
      "Bild unvollständig: Nur 94 % des Ausschnitts",
    );
  });

  it("says when the image is coarser than the detector supports", () => {
    const evidence = {
      limitations: [
        "Imagery resolution 0.31 m/px is coarser than the detector supports (≤ 0.25 m/px); the vehicle count is likely too low",
      ],
    } as unknown as DetectionResult["evidence"];
    const coarse = "die Fahrzeugzahl ist wahrscheinlich zu niedrig.";
    const esri = imagery({ chosen: esriChosen, coverage: 1 });
    expect(note(esri, { evidence })).toContain(coarse);
    document.body.replaceChildren();
    // A count entered by hand is not too low because of the image.
    expect(note(esri, { evidence, manualVehicleCount: 40 })).not.toContain(
      coarse,
    );
  });
});
