import { describe, expect, it } from "vitest";
import { buildStateTileUrl } from "./imagery-sources";
import {
  archiveCandidate,
  archiveInfoLayers,
  archiveInfoUrl,
  archivesAt,
  candidateStateService,
  parseArchiveFlights,
  STATE_DOP_ARCHIVES,
} from "./state-dop-archive";

const NW = STATE_DOP_ARCHIVES.NW!;
const BY = STATE_DOP_ARCHIVES.BY!;

/** Recorded answer of wms_nw_hist_dop in Köln (December 2026), shortened. */
const NW_ANSWER = `GetFeatureInfo results:

Layer 'nw_hist_dop_info'
  Feature 263513: 
    Bezeichner = '32N3565645'
    Bildflugdatum = '2023-03-01'
    Bodenauflösung Originalbild [m/Pixel] = '0.1'
    Photometrie = 'RGBI'
    Download der Originalkachel = 'hist_dop_2023/epsg_25832/dop10rgbi_32_356_5645_1_nw_2023.jp2'
  Feature 110559: 
    Bezeichner = '32N3565645'
    Bildflugdatum = '2013-06-18'
    Bodenauflösung Originalbild [m/Pixel] = '0.2'
    Photometrie = 'RGBI'
    Download der Originalkachel = 'hist_dop_2013/epsg_25832/dop20rgbi_32_356_5645_1_nw_2013.jp2'
  Feature 65008: 
    Bezeichner = '5007/23'
    Bildflugdatum = '2007-08-06'
    Bodenauflösung Originalbild [m/Pixel] = '0.312500000000000'
    Photometrie = 'RGB'
    Download der Originalkachel = 'hist_dop_2007/epsg_31466/dop30rgb_2566_5644_2_nw_2007.jp2'
  Feature 46611: 
    Bezeichner = '5007/23'
    Bildflugdatum = '1998-07-27'
    Bodenauflösung Originalbild [m/Pixel] = '0.312500000000000'
    Photometrie = 'RGB'
    Download der Originalkachel = 'hist_dop_1998/epsg_31466/dop30rgb_2566_5644_2_nw_1998.jp2'
`;

/** Recorded answer of the Bavarian histdop service in München, shortened. */
const BY_ANSWER = `GetFeatureInfo results:

Layer 'by_dop_2024_h_info'
  Feature 942: 
    ua = '24.08.2024'
    nummer = '124028'
    unr = '0'

Layer 'by_dop_2006_h_info'
  Feature 117: 
    ua = '12.09.2006'
    nummer = '106013'
    unr = '0'

Layer 'by_dop_2003_h_info'
  Feature 15: 
    ua = '14.07.2003'
    nummer = '103013'
    unr = '0'
`;

describe("parseArchiveFlights", () => {
  it("reads NRW's flights with their resolution, from 2000 on", () => {
    expect(parseArchiveFlights(NW, NW_ANSWER)).toEqual([
      { year: 2023, capturedAt: "2023-03-01", resolutionM: 0.1 },
      { year: 2013, capturedAt: "2013-06-18", resolutionM: 0.2 },
      { year: 2007, capturedAt: "2007-08-06", resolutionM: 0.3125 },
    ]);
  });

  it("leaves black-and-white flights out", () => {
    const pan = NW_ANSWER.replace(
      "Photometrie = 'RGBI'",
      "Photometrie = 'PAN'",
    );
    expect(parseArchiveFlights(NW, pan).map((f) => f.year)).toEqual([
      2013, 2007,
    ]);
  });

  it("reads Bayern's per-year layers and German dates", () => {
    expect(parseArchiveFlights(BY, BY_ANSWER)).toEqual([
      { year: 2024, capturedAt: "2024-08-24", resolutionM: 0.2 },
      { year: 2006, capturedAt: "2006-09-12", resolutionM: 0.2 },
      { year: 2003, capturedAt: "2003-07-14", resolutionM: 0.4 },
    ]);
  });

  it("keeps the later flight where two tiles of one year meet", () => {
    const twice = `Layer 'by_dop_2024_h_info'
  Feature 1:
    ua = '02.05.2024'
  Feature 2:
    ua = '24.08.2024'
`;
    expect(parseArchiveFlights(BY, twice)).toEqual([
      { year: 2024, capturedAt: "2024-08-24", resolutionM: 0.2 },
    ]);
  });

  it("finds nothing in an empty or broken answer", () => {
    expect(parseArchiveFlights(NW, "GetFeatureInfo results:\n\n")).toEqual([]);
    expect(parseArchiveFlights(BY, "<html>error</html>")).toEqual([]);
  });
});

describe("archive requests", () => {
  it("asks only the archives whose state may hold the point", () => {
    expect(archivesAt(50.94, 6.96).map((a) => a.state)).toEqual(["NW"]);
    expect(archivesAt(48.137, 11.575).map((a) => a.state)).toEqual(["BY"]);
    expect(archivesAt(52.52, 13.4)).toEqual([]);
  });

  it("asks Bayern's per-year info layers in WMS 1.1.1", () => {
    expect(archiveInfoLayers(BY).split(",")).toHaveLength(2025 - 2003 + 1);
    const url = new URL(archiveInfoUrl(BY, 48.137, 11.575));
    expect(url.searchParams.get("VERSION")).toBe("1.1.1");
    expect(url.searchParams.get("SRS")).toBe("EPSG:3857");
    expect(url.searchParams.get("X")).toBe("50");
    const [x0, y0, x1, y1] = url.searchParams
      .get("BBOX")!
      .split(",")
      .map(Number);
    expect(x1 - x0).toBeCloseTo(100, 1);
    expect((x0 + x1) / 2).toBeCloseTo(1288523.1, 0);
    expect((y0 + y1) / 2).toBeCloseTo(6129677.1, 0);
  });

  it("asks NRW's one info layer in WMS 1.3.0", () => {
    const url = new URL(archiveInfoUrl(NW, 50.94, 6.96));
    expect(url.searchParams.get("LAYERS")).toBe("nw_hist_dop_info");
    expect(url.searchParams.get("CRS")).toBe("EPSG:3857");
    expect(url.searchParams.get("I")).toBe("50");
    expect(url.searchParams.get("FEATURE_COUNT")).toBe("100");
  });
});

describe("archive candidates", () => {
  const flight = { year: 2019, capturedAt: "2019-06-17", resolutionM: 0.1 };
  const candidate = archiveCandidate(NW, flight, 20, 2026);

  it("is a dated state image marked as an archive flight", () => {
    expect(candidate).toMatchObject({
      id: "dop-archive:NW:2019",
      kind: "state-dop",
      label: "Historische DOP NRW 2019",
      capturedAt: "2019-06-17",
      dateSource: "state-flight-index",
      resolutionM: 0.1,
      state: "NW",
      vintage: 2019,
      archive: true,
      attribution: "© GeoBasis-DE / NRW (2026), dl-de/zero-2-0",
    });
  });

  it("draws from the archive's year layer, not the current orthophoto", () => {
    const service = candidateStateService(candidate)!;
    expect(service.layer).toBe("nw_hist_dop_2019");
    const url = new URL(buildStateTileUrl(service, 20, 534_000, 347_000));
    expect(url.hostname).toBe("www.wms.nrw.de");
    expect(url.pathname).toBe("/geobasis/wms_nw_hist_dop");
    expect(url.searchParams.get("LAYERS")).toBe("nw_hist_dop_2019");
  });

  it("leaves the current orthophoto with its own service", () => {
    const current = { ...candidate, archive: undefined, vintage: undefined };
    expect(candidateStateService(current)?.layer).toBe("nw_dop_rgb");
    expect(
      candidateStateService({ ...current, state: "BW", endpoint: "alternate" })
        ?.url,
    ).toContain("WMTS_LGL-BW");
  });
});
