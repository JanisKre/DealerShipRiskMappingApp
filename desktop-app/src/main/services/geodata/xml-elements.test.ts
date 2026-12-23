import { describe, expect, it } from "vitest";
import {
  onlyFeatureMembers,
  parseLandUseAreas,
  parseLandUseSections,
  parseParcelFeatures,
  parsePolygons,
} from "./alkis-parse";
import { parseOfficialBuildings } from "./alkis-buildings.service";
import { parseLod2Chunk } from "./bavaria-lod2.service";
import { parseBerlinLandUse } from "./berlin-parcel-attributes";
import {
  parseBremenAddresses,
  parseBremenLandUse,
} from "./bremen-parcel-attributes";
import { parseBwAddressPoints, parseBwLandUse } from "./bw-parcel-attributes";
import { parseSaarlandLandUse } from "./saarland-parcel-attributes";
import { wfsMembers, xmlElements } from "./xml-elements";

describe("xmlElements", () => {
  it("gives each element with and without its tags", () => {
    expect(
      xmlElements('<a n="1">x</a> <a>y</a><a>', /<a\b[^<>]*>/g, /<\/a>/g),
    ).toEqual([
      { outer: '<a n="1">x</a>', inner: "x" },
      { outer: "<a>y</a>", inner: "y" },
    ]);
    expect(
      wfsMembers("<wfs:member>1</wfs:member><wfs:member a='b'>2</wfs:member>"),
    ).toEqual(["1", "2"]);
  });

  it("reads cut-off answers in linear time", { timeout: 5_000 }, () => {
    // Opening tags without an end; patterns over whole elements took
    // minutes here.
    const many = (tag: string): string => tag.repeat(200_000);
    expect(wfsMembers(many("<wfs:member>"))).toEqual([]);
    expect(wfsMembers(many("<wfs:member "))).toEqual([]);
    expect(parseParcelFeatures(many("<wfs:member>"))).toEqual([]);
    expect(parsePolygons(many("<gml:Polygon>"))).toEqual([]);
    expect(parseLandUseSections(many("<wfs:member>"))).toEqual([]);
    expect(parseLandUseAreas(many("<landUseArea>"))).toEqual([]);
    expect(
      onlyFeatureMembers(many("<ave:Flurstueck gml:id="), "Flurstueck"),
    ).not.toContain("<wfs:member>");
    for (const parse of [
      parseOfficialBuildings,
      parseBerlinLandUse,
      parseBwLandUse,
      parseBwAddressPoints,
      parseSaarlandLandUse,
    ])
      expect(parse(many("<wfs:member>")), parse.name).toEqual([]);
    expect(
      parseBremenAddresses(many("<AX_GeoreferenzierteGebaeudeadresse ")),
    ).toEqual([]);
    expect(parseBremenLandUse(many("<AX_Wald gml:id="))).toEqual([]);
    expect(
      parseLod2Chunk(
        `<bldg:Building >${many("<bldg:GroundSurface>")}</bldg:Building>`,
      ).footprints,
    ).toEqual([]);
    expect(
      parsePolygons(
        `<gml:Polygon><gml:exterior>${many("<gml:posList ")}</gml:exterior></gml:Polygon>`,
      ),
    ).toEqual([]);
  });
});
