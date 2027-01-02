// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  HailCandidateAssessment,
  HailClusterSummary,
  HailModelStatus,
  HailPortfolioSummary,
  HailProgress,
} from "@shared/hail-engine/contract";
import { useAppStore } from "@renderer/store/appStore";
import {
  makeRisk,
  makeSite,
  NOW,
  openMenu,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import { HailEnginePanel } from "./HailEnginePanel";

const status = (more: Partial<HailModelStatus> = {}): HailModelStatus => ({
  installed: true,
  directory: "modell",
  modelVersion: "test-1",
  created: null,
  provenance: null,
  storms: 1_000,
  seasons: 100,
  error: null,
  ...more,
});
const MISSING = status({
  installed: false,
  modelVersion: null,
  storms: null,
  seasons: null,
});
const cluster = (
  memberIds: string[],
  more: Partial<HailClusterSummary> = {},
): HailClusterSummary => ({
  clusterId: memberIds.join("-"),
  memberIds,
  vehicles: 240,
  stormsPerYear: 0.25,
  meanSitesHitPerStorm: 1.5,
  carsHit1in200: 100,
  oep200Eur: 500_000,
  tailEur: 400_000,
  shareOfPortfolioTail: 0.4,
  accumulationClass: "high",
  ...more,
});
const levels = (value: number): HailPortfolioSummary["oepEur"] => ({
  "10": 1,
  "50": 2,
  "100": 3,
  "200": value,
});
const summary = (
  clusters: HailClusterSummary[],
  more: Partial<HailPortfolioSummary> = {},
): HailPortfolioSummary => ({
  modelVersion: "test-1",
  sites: [],
  offGridIds: [],
  annualMeanEur: 12_345,
  aepEur: levels(900_000),
  oepEur: levels(800_000),
  portfolioTailEur: 700_000,
  tailShareOfSeasons: 0.05,
  classThresholds: { mid: 0.01, high: 0.05 },
  clusters,
  computedAt: NOW,
  ...more,
});
const assessment = (
  id: string,
  more: Partial<HailCandidateAssessment> = {},
): HailCandidateAssessment => ({
  id,
  onGrid: true,
  hazardIndex: 1,
  lambda: 0.125,
  lambdaS: 0.1,
  lambdaM: 0.02,
  lambdaL: 0.005,
  pS: 0.8,
  pM: 0.16,
  pL: 0.04,
  pAnyEventPerYear: 0.1,
  ealReferenceEur: 1_000,
  joinedClusterId: null,
  joinedClusterMemberIds: [],
  clusterClassBefore: null,
  clusterClassAfter: "low",
  clusterTailBeforeEur: 0,
  clusterTailAfterEur: 0,
  clusterShareOfPortfolio: 0.01,
  clusterOep200AfterEur: 0,
  portfolioOep200ChangeEur: 0,
  portfolioTailChangeEur: 2_500,
  tailContributionEur: 0,
  hazardFlag: false,
  accumulationFlag: false,
  light: "green",
  ...more,
});

/** Two sites in the book (the second is worth more) and one prospect. */
const PORTFOLIO = [
  makeSite("a", { insured: true }),
  makeSite("b", {
    insured: true,
    lat: 51.01,
    risk: makeRisk(1, { exposureEur: 9_000_000 }),
  }),
  makeSite("neu", { lat: 52 }),
];

interface Shown {
  api: ReturnType<typeof renderDashboard>["api"];
  onSelect: ReturnType<typeof vi.fn>;
  onShowLocations: ReturnType<typeof vi.fn>;
}
async function open(
  api: Partial<Window["api"]> = {},
  portfolio = PORTFOLIO,
): Promise<Shown> {
  const onSelect = vi.fn();
  const onShowLocations = vi.fn();
  useAppStore.setState({ dealerships: portfolio });
  function Live(): React.JSX.Element {
    return (
      <HailEnginePanel
        portfolio={useAppStore((s) => s.dealerships)}
        onSelect={onSelect}
        onShowLocations={onShowLocations}
      />
    );
  }
  const { api: calls } = renderDashboard(<Live />, {
    onHailModelProgress: () => () => undefined,
    hailModelStatus: async () => status(),
    hailModelPortfolio: async () => summary([cluster(["a", "b"])]),
    hailModelAssess: async () => ({ modelVersion: "test-1", assessments: [] }),
    ...api,
  });
  await settle();
  return { api: calls, onSelect, onShowLocations };
}
const press = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
async function calculate(): Promise<void> {
  press("Kumulation berechnen");
  await settle();
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("the hail model", () => {
  it("is installed from here", async () => {
    const { api } = await open({
      hailModelStatus: async () => MISSING,
      hailModelInstall: async () => null as never,
    });
    expect(screen.getByText("Kein Hagelmodell installiert")).toBeTruthy();
    // Cancelling the folder dialog changes nothing.
    press("Hagelmodell installieren…");
    await settle();
    expect(screen.getByText("Kein Hagelmodell installiert")).toBeTruthy();
    api.hailModelInstall.mockResolvedValue(status());
    press("Hagelmodell installieren…");
    await settle();
    expect(screen.getByText("Hagelmodell test-1 installiert")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Kumulation berechnen" }),
    ).toBeTruthy();
  });

  it("says when an installed one cannot be used, and why a new one is refused", async () => {
    await open({
      hailModelStatus: async () => ({ ...MISSING, error: "checksum" }),
      hailModelInstall: async () => {
        throw new Error("wrong folder");
      },
    });
    expect(
      screen.getByText("Das installierte Hagelmodell ist nicht nutzbar"),
    ).toBeTruthy();
    press("Hagelmodell installieren…");
    await settle();
    expect(screen.getByText("Hagelmodell nicht installiert")).toBeTruthy();
    expect(screen.getByText("wrong folder")).toBeTruthy();
  });

  it("is removed only after a second yes", async () => {
    const { api } = await open({ hailModelRemove: async () => MISSING });
    const ask = async (): Promise<HTMLElement> => {
      openMenu(screen.getByRole("button", { name: "Hagelmodell verwalten" }));
      fireEvent.click(
        screen.getByRole("menuitem", { name: "Hagelmodell entfernen…" }),
      );
      await settle();
      return screen.getByRole("dialog", { name: "Hagelmodell entfernen?" });
    };
    fireEvent.click(
      within(await ask()).getByRole("button", { name: "Abbrechen" }),
    );
    await settle();
    expect(api.hailModelRemove).not.toHaveBeenCalled();
    fireEvent.click(
      within(await ask()).getByRole("button", { name: "Entfernen" }),
    );
    await settle();
    expect(screen.getByText("Hagelmodell entfernt")).toBeTruthy();
    expect(screen.getByText("Kein Hagelmodell installiert")).toBeTruthy();
  });

  it("stays when it cannot be removed", async () => {
    await open({
      hailModelRemove: async () => {
        throw new Error("file in use");
      },
    });
    openMenu(screen.getByRole("button", { name: "Hagelmodell verwalten" }));
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Hagelmodell entfernen…" }),
    );
    await settle();
    press("Entfernen");
    await settle();
    expect(screen.getByText("Hagelmodell nicht entfernt")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Kumulation berechnen" }),
    ).toBeTruthy();
  });
});

describe("the calculation", () => {
  it("runs the book first, then the new business, and shows the progress", async () => {
    let report: (progress: HailProgress) => void = () => {};
    const unsubscribe = vi.fn();
    let finish: (value: HailPortfolioSummary) => void = () => {};
    const { api } = await open({
      onHailModelProgress: (listener) => {
        report = listener;
        return unsubscribe;
      },
      hailModelPortfolio: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    expect(pageText()).toContain(
      "2 Standorte im Bestandsgeschäft, 1 im Neugeschäft.",
    );
    await calculate();
    expect(
      api.hailModelPortfolio.mock.calls[0][0].map(
        (site: { id: string }) => site.id,
      ),
    ).toEqual(["a", "b"]);
    act(() => report({ done: 1, total: 2 }));
    expect(
      screen.getByRole("progressbar", {
        name: /^Bestandsgeschäft: 1 von 2 Standorten/,
      }),
    ).toBeTruthy();
    expect(api.hailModelAssess).not.toHaveBeenCalled();
    finish(summary([]));
    await settle();
    expect(
      api.hailModelAssess.mock.calls[0][0].candidates.map(
        (site: { id: string }) => site.id,
      ),
    ).toEqual(["neu"]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("gives the loss levels and the classes of the clusters", async () => {
    await open({
      hailModelPortfolio: async () =>
        summary(
          [cluster(["a", "b"]), cluster(["c"], { accumulationClass: "low" })],
          { offGridIds: ["d"] },
        ),
    });
    await calculate();
    const text = pageText();
    for (const amount of ["12.345 €", "800.000 €", "900.000 €", "700.000 €"])
      expect(text).toContain(amount);
    expect(text).toContain("Cluster nach Klasse: 1 hoch, 0 mittel, 1 niedrig.");
    expect(text).toContain("1 Cluster haben zwei oder mehr Standorte");
    expect(text).toContain("1 Standort liegt außerhalb des Modellgebiets.");
  });

  it("is marked as outdated when the sites change", async () => {
    await open();
    await calculate();
    const text = "Standorte haben sich seit der letzten Berechnung geändert.";
    expect(screen.queryByText(text)).toBeNull();
    act(() => useAppStore.setState({ dealerships: PORTFOLIO.slice(0, 2) }));
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("says why it failed", async () => {
    await open({
      hailModelPortfolio: async () => {
        throw new Error("out of memory");
      },
    });
    await calculate();
    expect(screen.getByText("Hagelkumulation nicht berechnet")).toBeTruthy();
    expect(screen.getByText("out of memory")).toBeTruthy();
  });

  it("needs existing business, and counts sites outside Germany", async () => {
    await open({}, [
      makeSite("neu"),
      makeSite("fern", { hailPostalCode: undefined, hailZone: undefined }),
    ]);
    expect(
      screen.getByRole("button", { name: "Kumulation berechnen" }),
    ).toHaveProperty("disabled", true);
    expect(pageText()).toContain("Bestandsgeschäft markieren");
    expect(pageText()).toContain(
      "1 Standort ohne bekannte deutsche Postleitzahl zählt nicht mit",
    );
  });
});

describe("the clusters", () => {
  it("are named after the largest site and unfold to their sites", async () => {
    const { onSelect, onShowLocations } = await open();
    await calculate();
    const row = screen.getByRole("row", { name: /Autohaus B ?\+ 1 weiterer/ });
    expect(pageText(row)).toContain("500.000 €");
    expect(pageText(row)).toContain("40 %");
    expect(pageText(row)).toContain("hoch");
    press("Standorte von „Autohaus B“ zeigen");
    press("Details zu Autohaus A öffnen");
    expect(onSelect).toHaveBeenCalledWith(PORTFOLIO[0]);
    fireEvent.click(within(row).getByRole("button", { name: "Karte" }));
    expect(onShowLocations).toHaveBeenCalledWith(["a", "b"]);
    fireEvent.click(row);
    expect(
      screen.queryByRole("button", { name: "Details zu Autohaus A öffnen" }),
    ).toBeNull();
  });

  it("show ten at first", async () => {
    await open({
      hailModelPortfolio: async () =>
        summary(
          Array.from({ length: 12 }, (_, i) =>
            cluster(["a", "b"], { clusterId: `c${i}` }),
          ),
        ),
    });
    await calculate();
    expect(screen.getAllByRole("row")).toHaveLength(11);
    press("Alle 12 anzeigen");
    expect(screen.getAllByRole("row")).toHaveLength(13);
    press("Weniger anzeigen");
    expect(screen.getAllByRole("row")).toHaveLength(11);
  });
});

describe("the new business", () => {
  async function check(more: Partial<HailCandidateAssessment>): Promise<{
    text: string;
    onSelect: Shown["onSelect"];
  }> {
    const { onSelect } = await open({
      hailModelAssess: async () => ({
        modelVersion: "test-1",
        assessments: [assessment("neu", more)],
      }),
    });
    await calculate();
    const region = screen.getByRole("region", {
      name: "Neugeschäft gegen das Bestandsgeschäft",
    });
    return {
      text: pageText(within(region).getByRole("row", { name: /Autohaus NEU/ })),
      onSelect,
    };
  }

  it("is checked against the book, with the reasons for a red light", async () => {
    const { text, onSelect } = await check({
      joinedClusterMemberIds: ["a", "b"],
      clusterClassBefore: "mid",
      clusterClassAfter: "high",
      clusterShareOfPortfolio: 0.123,
      hazardFlag: true,
      hazardIndex: 1.8,
      accumulationFlag: true,
      light: "red",
    });
    expect(text).toContain("0,125");
    expect(text).toContain("80 % / 16 % / 4 %");
    expect(text).toContain("Autohaus B");
    expect(text).toContain("mittel→hoch");
    expect(text).toContain("dann 12,3 % des Portfolios");
    expect(text).toContain("2.500 €");
    expect(text).toContain("rot");
    expect(text).toContain("hohe Hagelgefährdung (1,8 × Mittel)");
    expect(text).toContain("hohe Kumulation");
    press("Details zu Autohaus NEU öffnen");
    expect(onSelect).toHaveBeenCalledWith(PORTFOLIO[2]);
  });

  it("stands alone without a cluster nearby", async () => {
    const { text } = await check({ pS: null, pM: null, pL: null });
    expect(text).toContain("–");
    expect(text).toContain("keinem");
    expect(text).toContain("grün");
    expect(text).toContain("unauffällig");
  });

  it("is not judged outside the model's area", async () => {
    const { text } = await check({ onGrid: false });
    expect(text).toContain("Außerhalb des Gebiets des Hagelmodells");
    expect(text).not.toContain("grün");
  });
});
