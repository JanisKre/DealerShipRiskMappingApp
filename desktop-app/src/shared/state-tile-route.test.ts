import { describe, expect, it } from "vitest";
import { STATE_DOP_SERVICES, type ImageryCandidate } from "./imagery-sources";
import {
  isStateTileUrl,
  parseStateTileUrl,
  stateTileRoute,
} from "./state-tile-route";

const candidate = (extra: Partial<ImageryCandidate>): ImageryCandidate => ({
  id: "x",
  kind: "state-dop",
  label: "x",
  capturedAt: null,
  dateSource: "none",
  resolutionM: 0.2,
  zoom: 18,
  attribution: "",
  ...extra,
});
const filled = (
  template: string | null,
  z = 18,
  x = 137_736,
  y = 90_507,
): string =>
  template!
    .replace("{z}", `${z}`)
    .replace("{x}", `${x}`)
    .replace("{y}", `${y}`);

describe("stateTileRoute", () => {
  it("names the service by state and variant, never by URL", () => {
    expect(stateTileRoute(candidate({ state: "BW" }))).toBe(
      "app://bundle/state-tile/BW/primary/0/0/0/{z}/{x}/{y}",
    );
    expect(
      stateTileRoute(
        candidate({ state: "BW", endpoint: "alternate", drawZoom: 20 }),
      ),
    ).toBe("app://bundle/state-tile/BW/alternate/0/0/20/{z}/{x}/{y}");
    expect(stateTileRoute(candidate({ state: "BE", vintage: 2025 }))).toBe(
      "app://bundle/state-tile/BE/primary/2025/0/0/{z}/{x}/{y}",
    );
    expect(
      stateTileRoute(candidate({ state: "NW", vintage: 2019, archive: true })),
    ).toBe("app://bundle/state-tile/NW/primary/2019/1/0/{z}/{x}/{y}");
  });

  it("is null for other sources and for Sachsen's own grid", () => {
    expect(stateTileRoute(candidate({ kind: "esri" }))).toBeNull();
    expect(stateTileRoute(candidate({ kind: "custom" }))).toBeNull();
    expect(stateTileRoute(candidate({ state: "HH" }))).toBeNull();
    expect(stateTileRoute(candidate({ state: "SN" }))).toBeNull();
  });

  it("is understood again, for every service it is built for", () => {
    const all = Object.values(STATE_DOP_SERVICES).flatMap((s) => [
      candidate({ state: s!.state }),
      // A year or level the service does not list is left out.
      candidate({ state: s!.state, vintage: 1999, drawZoom: 7 }),
      ...(s!.vintages ?? []).map((v) =>
        candidate({ state: s!.state, vintage: v.year }),
      ),
      ...(s!.alternate
        ? [candidate({ state: s!.state, endpoint: "alternate", drawZoom: 20 })]
        : []),
    ]);
    all.push(candidate({ state: "BY", vintage: 2015, archive: true }));
    for (const c of all) {
      const template = stateTileRoute(c);
      if (!template) continue;
      const parsed = parseStateTileUrl(filled(template));
      expect(parsed).toMatchObject({
        candidate: { state: c.state },
        z: 18,
        x: 137_736,
        y: 90_507,
      });
      expect(
        stateTileRoute(candidate(parsed!.candidate)),
        "same address again",
      ).toBe(template);
    }
  });
});

describe("parseStateTileUrl", () => {
  const base = "app://bundle/state-tile";

  it.each([
    "BW/primary/0/0/0/18/1/1/",
    "BW/primary/0/0/0/18/1",
    "BW/primary/0/0/0/18/1/1?x=https://evil.example",
    "BW/primary/0/0/0/18/1/1#x",
    "XX/primary/0/0/0/18/1/1",
    "bw/primary/0/0/0/18/1/1",
    "__proto__/primary/0/0/0/18/1/1",
    "HH/primary/0/0/0/18/1/1",
    "SN/primary/0/0/0/18/1/1",
    "BW/other/0/0/0/18/1/1",
    "NW/alternate/0/0/0/18/1/1",
    "BE/primary/2023/0/0/18/1/1",
    "BW/primary/0/0/20/18/1/1",
    "BW/alternate/0/0/19/18/1/1",
    "BW/primary/2019/1/0/18/1/1",
    "NW/primary/0/1/0/18/1/1",
    "NW/primary/1960/1/0/18/1/1",
    "NW/alternate/2019/1/0/18/1/1",
    "BW/primary/0/2/0/18/1/1",
    "BW/primary/0/0/0/23/1/1",
    "BW/primary/0/0/0/2/4/1",
    "BW/primary/0/0/0/2/1/4",
    "BW/primary/0/0/0/18/-1/1",
    "BW/primary/0/0/0/18/01/1",
    "BW/primary/0/0/0/18/1.5/1",
    "BW/primary/0/0/0/18/1e3/1",
    "BW/primary/0/0/0/18/%31/1",
    "../index.html",
  ])("refuses %s", (path) => {
    expect(parseStateTileUrl(`${base}/${path}`)).toBeNull();
  });

  it("refuses other hosts and schemes", () => {
    const path = "state-tile/BW/primary/0/0/0/18/1/1";
    expect(parseStateTileUrl(`app://bundle/${path}`)).not.toBeNull();
    expect(parseStateTileUrl(`app://other/${path}`)).toBeNull();
    expect(parseStateTileUrl(`https://bundle/${path}`)).toBeNull();
    expect(isStateTileUrl(`app://bundle/${path}`)).toBe(true);
    expect(isStateTileUrl("app://bundle/index.html")).toBe(false);
  });
});
