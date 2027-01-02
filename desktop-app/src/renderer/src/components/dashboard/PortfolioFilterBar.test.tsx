// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { AnalyzedDealership } from "@shared/types";
import { computeAccumulationClusters } from "@shared/risk-math";
import { useAppStore } from "@renderer/store/appStore";
import { useDecisionStore } from "@renderer/store/decisionStore";
import {
  choose,
  makeBoundary,
  makeHailDetail,
  makeRisk,
  makeSite,
  openMenu,
  outline,
  pageText,
  renderDashboard,
} from "@renderer/test/dashboardFixtures";
import { applyMetaFilters, PortfolioFilterBar } from "./PortfolioFilterBar";

const SITES = [
  makeSite("a", {
    insured: true,
    group: "Gruppe Blau",
    salesPartner: "Agentur Eins",
    subPortfolio: "Nord",
    siteAnswers: [
      {
        question: "hailNet",
        value: "yes",
        source: "underwriter",
        at: "2026-12-01T00:00:00.000Z",
      },
    ],
  }),
  makeSite("b", {
    lat: 51.001,
    boundary: makeBoundary({ reviewRequired: true }),
    hailZone: 5,
    risk: makeRisk(1, {
      exposureEur: 9_000_000,
      ealBreakdown: {
        hail: 1,
        total: 1,
        hailDetail: makeHailDetail({ zone: 5 }),
      },
    }),
  }),
  makeSite("c", {
    lat: 48,
    boundary: makeBoundary({ source: "synthetic", polygon: outline(13, 48) }),
    risk: undefined,
    detection: undefined,
    hailZone: undefined,
    hailPostalCode: undefined,
  }),
];

/** The bar above the names of the sites that pass it. */
function Page({
  sites,
}: Readonly<{ sites: AnalyzedDealership[] }>): React.JSX.Element {
  const filters = useAppStore((s) => s.filters);
  return (
    <>
      <PortfolioFilterBar dealerships={sites} />
      <output>
        {applyMetaFilters(sites, filters)
          .map((d) => d.id)
          .join(" ")}
      </output>
    </>
  );
}
const show = (sites = SITES): void => {
  useAppStore.setState({ dealerships: sites });
  renderDashboard(<Page sites={sites} />);
};
const shown = (): string => screen.getByRole("status").textContent;
const field = (name: string): HTMLElement =>
  screen.getByRole("combobox", { name });

beforeEach(() => {
  useDecisionStore.setState({ loaded: true });
});

describe("the filters of the dashboard", () => {
  it.each([
    ["Hagelzone", "Zone 5 (1)", "b", "Zone 5"],
    ["Hagelzone", "Ohne Zone (1)", "c", "Ohne Zone"],
    ["Analysestatus", "Analysiert (2)", "a b", "Analysiert"],
    ["Analysestatus", "Ausstehend (1)", "c", "Ausstehend"],
    ["Analysestatus", "Grenze prüfen (1)", "b", "Grenze prüfen"],
    ["Hagelschutz", "Hagelschutz erkennbar (1)", "a", "Hagelschutz erkennbar"],
    ["Geschäftsart", "Bestandsgeschäft (1)", "a", "Bestandsgeschäft"],
    ["Geschäftsart", "Neugeschäft (2)", "b c", "Neugeschäft"],
    ["Teilportfolio", "Nord", "a", "Nord"],
    ["Vertriebspartner", "Agentur Eins", "a", "Agentur Eins"],
    ["Gruppe", "Gruppe Blau", "a", "Gruppe Blau"],
    [
      "Grenzquelle",
      "Geschätzte Grenze (Kreis) (1)",
      "c",
      "Geschätzte Grenze (Kreis)",
    ],
  ])("%s: %s leaves %s", (name, option, ids, label) => {
    show();
    choose(field(name), option);
    expect(shown()).toBe(ids);
    // The closed field names the choice without the count.
    expect(pageText(field(name))).toBe(label);
    openMenu(field(name));
    fireEvent.keyDown(screen.getAllByRole("option")[0], { key: "Enter" });
    expect(shown()).toBe("a b c");
  });

  it("add up, and go together with one click", () => {
    show();
    choose(field("Analysestatus"), "Analysiert (2)");
    choose(field("Geschäftsart"), "Neugeschäft (2)");
    expect(shown()).toBe("b");
    fireEvent.click(
      screen.getByRole("button", { name: "Filter zurücksetzen" }),
    );
    expect(shown()).toBe("a b c");
    expect(
      screen.queryByRole("button", { name: "Filter zurücksetzen" }),
    ).toBeNull();
  });

  it("name an accumulation after its largest site", () => {
    const { parameters, setFilters } = useAppStore.getState();
    const [cluster] = computeAccumulationClusters(
      SITES,
      parameters.accumulationRadiusKm,
      parameters,
    );
    setFilters({ clusterId: cluster.clusterId });
    show();
    expect(pageText()).toContain("Kumulation: Autohaus B + 1 weiterer");
    // Its sites are gone: the filter stays visible, so it can be removed.
    act(() => setFilters({ clusterId: "AC-gone" }));
    expect(pageText()).toContain("AC-gone");
  });

  it("are not there when every site is alike", () => {
    show([makeSite("a"), makeSite("b", { lat: 48 })]);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(shown()).toBe("a b");
  });
});
