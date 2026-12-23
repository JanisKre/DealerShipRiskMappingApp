import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetchWithResilience: vi.fn() }));
vi.mock("../core/http.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/http.service")>()),
  fetchWithResilience: mocks.fetchWithResilience,
}));

import {
  ringAreaSqm,
  unprojectPoint,
  type LonLat,
} from "../boundary/boundary-geometry";
import type { ParcelFeature } from "./alkis-parse";
import { parseBerlinLandUse } from "./berlin-parcel-attributes";
import {
  BREMEN_ATTRIBUTE_LAYERS,
  landUseRequestBody,
  parseBremenAddresses,
  parseBremenLandUse,
} from "./bremen-parcel-attributes";
import {
  attachParcelAttributes,
  withAttributeLayers,
} from "./parcel-attributes";
import {
  classifyHilucs,
  parseSaarlandLandUse,
} from "./saarland-parcel-attributes";

const ORIGIN: LonLat = [8.8, 53.08];
const at = (e: number, n: number): LonLat => unprojectPoint([e, n], ORIGIN);
function rect(w: number, s: number, e: number, n: number): LonLat[] {
  return [at(w, s), at(e, s), at(e, n), at(w, n), at(w, s)];
}
const list = (ring: LonLat[]): string =>
  `<gml:LinearRing><gml:posList>${ring.map(([lon, lat]) => `${lat} ${lon}`).join(" ")}</gml:posList></gml:LinearRing>`;
const gml = (ring: LonLat[], hole?: LonLat[]): string =>
  `<gml:Polygon><gml:exterior>${list(ring)}</gml:exterior>${hole ? `<gml:interior>${list(hole)}</gml:interior>` : ""}</gml:Polygon>`;
const collection = (...members: string[]): string =>
  `<wfs:FeatureCollection>${members.map((m) => `<wfs:member>${m}</wfs:member>`).join("")}</wfs:FeatureCollection>`;
const parcel = (ring: LonLat[]): ParcelFeature => ({
  ring,
  areaSqm: ringAreaSqm(ring),
  state: "Bremen",
});

const BREMEN_ADDRESS = `<adv:AX_GeoreferenzierteGebaeudeadresse gml:id="x">
  <adv:postleitzahl>28199</adv:postleitzahl><adv:strassenname>Musterweg</adv:strassenname>
  <adv:hausnummer>12</adv:hausnummer>
  <adv:position><gml:Point><gml:pos>${at(10, 10)[1]} ${at(10, 10)[0]}</gml:pos></gml:Point></adv:position>
</adv:AX_GeoreferenzierteGebaeudeadresse>`;

beforeEach(() => {
  mocks.fetchWithResilience.mockReset();
});

describe("address and land use beside the parcels (cascade v18)", () => {
  it("reads Bremen's building addresses", () => {
    const [address] = parseBremenAddresses(collection(BREMEN_ADDRESS));
    expect(address.street).toBe("Musterweg");
    expect(address.number).toBe("12");
    expect(address.point[0]).toBeCloseTo(at(10, 10)[0], 6);
  });

  it("asks Bremen for all land-use types in one request", () => {
    const body = landUseRequestBody(53.08, 8.8, 250);
    expect(body).toContain("AX_IndustrieUndGewerbeflaeche");
    expect(body).toContain("AX_Strassenverkehr");
    const [area] = parseBremenLandUse(
      collection(
        `<adv:AX_IndustrieUndGewerbeflaeche gml:id="y"><adv:position>${gml(rect(0, 0, 20, 20))}</adv:position></adv:AX_IndustrieUndGewerbeflaeche>`,
      ),
    );
    expect(area.use).toBe("commercial");
  });

  it("reads Berlin's land use from the ALKIS object type", () => {
    const xml = collection(
      `<alkis:t><alkis:bezeich>AX_Strassenverkehr</alkis:bezeich><alkis:geom>${gml(rect(0, 0, 9, 9))}</alkis:geom></alkis:t>`,
      `<alkis:t><alkis:bezeich>AX_Wohnbauflaeche</alkis:bezeich><alkis:geom>${gml(rect(9, 0, 20, 9))}</alkis:geom></alkis:t>`,
    );
    expect(parseBerlinLandUse(xml).map((area) => area.use)).toEqual([
      "traffic",
      "residential",
    ]);
  });

  it("sorts Saarland's INSPIRE codes, the specific ones before the general", () => {
    expect(classifyHilucs("3_TertiaryProduction")).toBe("commercial");
    expect(classifyHilucs("3_4_4_OpenAirRecreationalAreas")).toBe("open");
    expect(classifyHilucs("4_1_1_RoadTransport")).toBe("traffic");
    expect(classifyHilucs("4_2_LogisticalAndStorageServices")).toBe("other");
    expect(classifyHilucs("5_1_PermanentResidentialUse")).toBe("residential");
    const xml = collection(
      `<elu:ExistingLandUseObject><elu:geometry>${gml(rect(0, 0, 9, 9))}</elu:geometry><elu:hilucsLandUse xlink:href="http://inspire.ec.europa.eu/codelist/HILUCSValue/2_SecondaryProduction"/></elu:ExistingLandUseObject>`,
    );
    expect(parseSaarlandLandUse(xml)[0].use).toBe("commercial");
  });

  it("does not take the block inside a road network for road", () => {
    const [plot] = attachParcelAttributes(
      [parcel(rect(0, 0, 40, 40))],
      [],
      [
        {
          ring: rect(-20, -20, 60, 60),
          holes: [rect(-1, -1, 41, 41)],
          use: "traffic",
        },
        { ring: rect(-1, -1, 41, 41), use: "commercial" },
      ],
    );
    expect(plot.landUse).toEqual({ commercial: 1 });
  });

  it("keeps the parcels and says so when a layer does not answer", async () => {
    mocks.fetchWithResilience.mockImplementation(
      async (_url: string, init: RequestInit) =>
        init.method === "POST"
          ? { ok: false }
          : new Response(collection(BREMEN_ADDRESS)),
    );
    const { parcels, layerFailed } = await withAttributeLayers(
      BREMEN_ATTRIBUTE_LAYERS,
      [parcel(rect(0, 0, 40, 40))],
      ORIGIN[1],
      ORIGIN[0],
      250,
    );
    expect(layerFailed).toBe(true);
    expect(parcels[0].address).toBe("Musterweg 12");
    expect(parcels[0].landUse).toBeUndefined();
  });
});
