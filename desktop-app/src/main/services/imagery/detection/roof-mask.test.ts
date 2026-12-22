import { describe, expect, it } from "vitest";
import type { DetectionResult } from "@shared/types";
import { unprojectPoint, type LonLat } from "../../boundary/boundary-geometry";
import type { OsmEvidence } from "../../boundary/osm-overpass";
import {
  excludeRoofDetections,
  mergeOfficialBuildings,
  officialRoofRings,
  roofOverlay,
  roofRings,
} from "./roof-mask";

const ORIGIN: LonLat = [8.51, 49.45];

function rect(w: number, s: number, e: number, n: number): LonLat[] {
  const ring = (
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
    ] as Array<[number, number]>
  ).map((p) => unprojectPoint(p, ORIGIN));
  ring.push(ring[0]);
  return ring;
}

function detectionAt(points: Array<[number, number]>): DetectionResult {
  return {
    vehicleCount: points.length,
    confidence: 0.8,
    model: "test",
    classCounts: { car: points.length, van: 0, truck: 0, bus: 0 },
    boxes: points.map((p) => {
      const [lon, lat] = unprojectPoint(p, ORIGIN);
      return {
        x: 0,
        y: 0,
        w: 0.01,
        h: 0.01,
        score: 0.8,
        classLabel: "car",
        lon,
        lat,
      };
    }),
    evidence: {
      source: "test",
      retrievedAt: "2026-10-18T00:00:00Z",
      method: "test",
      confidence: 0.8,
      fallbackUsed: false,
      limitations: [],
    },
  };
}

const hall = rect(0, 0, 40, 20);

describe("roof mask", () => {
  it("drops detections well inside a building and keeps the yard", () => {
    // Two on the solar roof, one in the yard, one hugging the wall.
    const result = excludeRoofDetections(
      detectionAt([
        [10, 10],
        [30, 12],
        [20, -15],
        [20, 0.5],
      ]),
      [hall],
    );
    expect(result.vehicleCount).toBe(2);
    expect(result.classCounts?.car).toBe(2);
    expect(result.evidence?.limitations.join(" ")).toMatch(/2 detection/);
  });

  it("keeps a densely packed roof as a parking deck the cadastre does not name", () => {
    // 40 × 50 m deck (2,000 m²) with 40 cars on it, one per 50 m²,
    // and a hall with three roof fixtures.
    const deck = rect(100, 0, 140, 50);
    const onDeck: Array<[number, number]> = [];
    for (let x = 103; x < 140; x += 5) {
      for (let y = 3; y < 50; y += 10) onDeck.push([x, y]);
    }
    const result = excludeRoofDetections(
      detectionAt([...onDeck, [10, 10], [20, 10], [30, 10]]),
      [hall, deck],
    );
    expect(result.vehicleCount).toBe(onDeck.length);
    expect(result.evidence?.limitations.join(" ")).toMatch(/parking deck/);
  });

  it("still masks a large roof with scattered fixtures", () => {
    const roof = rect(100, 0, 200, 100);
    const fixtures: Array<[number, number]> = [];
    for (let i = 0; i < 20; i += 1) fixtures.push([105 + i * 4.5, 50]);
    const result = excludeRoofDetections(detectionAt(fixtures), [roof]);
    expect(result.vehicleCount).toBe(0);
  });

  it("masks a roof fixture at the wall between two adjoining buildings", () => {
    const annex = rect(40, 0, 60, 20);
    const masked = excludeRoofDetections(
      // On the inner wall, at an outer wall near it, and outside.
      detectionAt([
        [39, 10],
        [41, 10],
        [40.5, 1],
        [30, -3],
      ]),
      [hall, annex],
    );
    expect(masked.vehicleCount).toBe(2);
  });

  it("keeps a vehicle in the gap or yard beside a second building", () => {
    const detached = rect(41, 0, 60, 20);
    const input = detectionAt([
      [39.5, 10],
      [40.5, 10],
      [41.5, 10],
    ]);
    expect(excludeRoofDetections(input, [hall, detached])).toBe(input);
  });

  it("leaves the detection untouched without footprints", () => {
    const detection = detectionAt([[10, 10]]);
    expect(excludeRoofDetections(detection, [])).toBe(detection);
  });

  it("does not mask rooftop or multi-storey car parks", () => {
    const evidence: OsmEvidence = {
      areas: [
        {
          kind: "building",
          ring: hall,
          tags: { building: "industrial" },
          osmType: "way",
          osmId: 1,
        },
        {
          kind: "parking",
          ring: rect(100, 0, 140, 40),
          tags: { building: "parking" },
          osmType: "way",
          osmId: 2,
        },
        {
          kind: "parking",
          ring: rect(200, 0, 240, 40),
          tags: { building: "retail", parking: "rooftop" },
          osmType: "way",
          osmId: 3,
        },
        {
          kind: "parking",
          ring: rect(300, 0, 340, 40),
          tags: { amenity: "parking" },
          osmType: "way",
          osmId: 4,
        },
      ],
      lines: [],
      addressNodes: [],
      namedPlaces: [],
    };
    expect(roofRings(evidence)).toEqual([hall]);
  });
});

describe("official roof rings", () => {
  const office = rect(0, 0, 40, 20);
  const carPark = rect(100, 0, 140, 40);
  const osmCarPark: OsmEvidence = {
    areas: [
      {
        kind: "parking",
        ring: rect(98, -2, 142, 42),
        tags: { building: "parking" },
        osmType: "way",
        osmId: 9,
      },
    ],
    lines: [],
    addressNodes: [],
    namedPlaces: [],
  };

  it("leaves out car parks the cadastre names by function", () => {
    expect(
      officialRoofRings(
        [
          { ring: office, parkingRoof: false, functionKnown: true },
          { ring: carPark, parkingRoof: true, functionKnown: true },
        ],
        null,
      ),
    ).toEqual([office]);
  });

  it("leaves out footprints of unknown function that overlap an OSM car park", () => {
    expect(
      officialRoofRings(
        [
          { ring: office, parkingRoof: false, functionKnown: false },
          { ring: carPark, parkingRoof: false, functionKnown: false },
        ],
        osmCarPark,
      ),
    ).toEqual([office]);
  });

  it("trusts a known function over an overlapping OSM car park", () => {
    // The cadastre says office; OSM's tag is the weaker claim.
    expect(
      officialRoofRings(
        [{ ring: carPark, parkingRoof: false, functionKnown: true }],
        osmCarPark,
      ),
    ).toEqual([carPark]);
  });

  it("names the footprint sources in the provenance", () => {
    const result = excludeRoofDetections(
      detectionAt([[10, 10]]),
      [office],
      2,
      "OSM buildings + ALKIS buildings NRW",
    );
    expect(result.evidence?.method).toMatch(
      /roof mask \(OSM buildings \+ ALKIS buildings NRW\)$/,
    );
  });
});

describe("courtyards", () => {
  it("keeps a vehicle parked in a building's courtyard", () => {
    // 100 m × 100 m block with a 40 m × 40 m courtyard in the middle.
    const d = 100 / 111_320;
    const outer: Array<[number, number]> = [
      [13, 52],
      [13 + d * 1.6, 52],
      [13 + d * 1.6, 52 + d],
      [13, 52 + d],
      [13, 52],
    ];
    const c0 = 0.3 * d;
    const c1 = 0.7 * d;
    const hole: Array<[number, number]> = [
      [13 + c0 * 1.6, 52 + c0],
      [13 + c1 * 1.6, 52 + c0],
      [13 + c1 * 1.6, 52 + c1],
      [13 + c0 * 1.6, 52 + c1],
      [13 + c0 * 1.6, 52 + c0],
    ];
    const detection = {
      vehicleCount: 2,
      confidence: 0.8,
      model: "test",
      boxes: [
        // In the courtyard.
        {
          x: 0,
          y: 0,
          w: 0,
          h: 0,
          score: 0.8,
          classLabel: "car",
          lon: 13 + 0.5 * d * 1.6,
          lat: 52 + 0.5 * d,
        },
        // On the roof ring.
        {
          x: 0,
          y: 0,
          w: 0,
          h: 0,
          score: 0.8,
          classLabel: "car",
          lon: 13 + 0.15 * d * 1.6,
          lat: 52 + 0.15 * d,
        },
      ],
    } as unknown as DetectionResult;
    const masked = excludeRoofDetections(
      detection,
      [{ ring: outer, holes: [hole] }],
      2,
    );
    expect(masked.vehicleCount).toBe(1);
  });
});

describe("roof overlay", () => {
  const office = rect(0, 0, 40, 20);
  const deck = rect(100, 0, 140, 50);
  const carPark = rect(200, 0, 240, 40);
  const osm = (
    ...areas: Array<{ ring: LonLat[]; tags: Record<string, string> }>
  ): OsmEvidence => ({
    areas: areas.map((a, i) => ({
      kind: "building",
      osmType: "way",
      osmId: i + 1,
      ...a,
    })),
    lines: [],
    addressNodes: [],
    namedPlaces: [],
  });
  const point = (p: [number, number]): LonLat => unprojectPoint(p, ORIGIN);
  const onDeck: LonLat[] = [];
  for (let x = 103; x < 140; x += 5) {
    for (let y = 3; y < 50; y += 10) onDeck.push(point([x, y]));
  }

  it("marks masked roofs and car parks the way the mask treats them", () => {
    const { buildings } = roofOverlay(
      osm(
        { ring: office, tags: { building: "retail" } },
        { ring: carPark, tags: { building: "parking" } },
      ),
      [],
      [],
    );
    expect(buildings.map((b) => [b.ring, b.role, b.source])).toEqual([
      [office, "roof", "osm"],
      [carPark, "parking", "osm"],
    ]);
  });

  it("calls a densely packed roof a deck, judged on the stored detections", () => {
    const roles = (vehicles: LonLat[]): string[] =>
      roofOverlay(
        osm(
          { ring: office, tags: { building: "retail" } },
          { ring: deck, tags: { building: "commercial" } },
        ),
        [],
        vehicles,
      ).buildings.map((b) => b.role);
    expect(roles(onDeck)).toEqual(["roof", "deck"]);
    // Below the deck rule's minimum the roof stays masked.
    expect(roles(onDeck.slice(0, 5))).toEqual(["roof", "roof"]);
  });

  it("counts stored detections on masking roofs, not those on decks or in the yard", () => {
    const { vehiclesOnRoofs } = roofOverlay(
      osm(
        { ring: office, tags: { building: "retail" } },
        { ring: deck, tags: { building: "commercial" } },
      ),
      [],
      [
        ...onDeck,
        point([10, 10]), // on the office roof
        point([30, 10]), // on the office roof
        point([20, 0.5]), // hugging the wall: inside the 2 m inset
        point([20, -15]), // in the yard
      ],
    );
    expect(vehiclesOnRoofs).toBe(2);
  });

  it("draws a building mapped by OSM and the cadastre once, with the official outline", () => {
    const official = rect(-1, -1, 41, 21);
    const { buildings } = roofOverlay(
      osm({ ring: office, tags: { building: "retail" } }),
      [{ ring: official, parkingRoof: false, functionKnown: true }],
      [],
    );
    expect(buildings).toEqual([
      { ring: official, source: "state", role: "roof" },
    ]);
  });

  it("draws one roof for a building both official sources have, even an L", () => {
    const angle = [
      [0, 0],
      [40, 0],
      [40, 8],
      [8, 8],
      [8, 40],
      [0, 40],
      [0, 0],
    ].map((p) => unprojectPoint(p as [number, number], ORIGIN));
    const { buildings } = roofOverlay(
      null,
      [
        { ring: angle, parkingRoof: false, functionKnown: true, origin: "bkg" },
        { ring: [...angle], parkingRoof: false, functionKnown: true },
      ],
      [],
    );
    expect(buildings).toEqual([{ ring: angle, source: "bkg", role: "roof" }]);
  });

  it("widens the official outline by an extension only OSM has", () => {
    const { buildings } = roofOverlay(
      osm({ ring: rect(0, 0, 60, 20), tags: { building: "retail" } }),
      [
        {
          ring: office,
          parkingRoof: false,
          functionKnown: true,
          origin: "bkg",
        },
      ],
      [],
    );
    expect(buildings).toHaveLength(1);
    expect(buildings[0].source).toBe("bkg");
    const east = Math.max(...buildings[0].ring.map((p) => p[0]));
    expect(east).toBeCloseTo(unprojectPoint([60, 0], ORIGIN)[0], 6);
  });

  it("does not draw an OSM outline traced a few metres off as a second roof", () => {
    const { buildings } = roofOverlay(
      osm({ ring: rect(3, 2, 43, 22), tags: { building: "retail" } }),
      [
        {
          ring: office,
          parkingRoof: false,
          functionKnown: true,
          origin: "bkg",
        },
      ],
      [],
    );
    expect(buildings).toEqual([{ ring: office, source: "bkg", role: "roof" }]);
  });

  it("names the tiles as source and passes the building function on", () => {
    const { buildings } = roofOverlay(
      null,
      [
        {
          ring: office,
          parkingRoof: false,
          functionKnown: true,
          origin: "bkg",
          label: "Betriebsgebäude",
        },
        {
          ring: carPark,
          parkingRoof: true,
          functionKnown: true,
          origin: "bkg",
          label: "Parkhaus",
        },
      ],
      [],
    );
    expect(buildings).toEqual([
      { ring: office, source: "bkg", role: "roof", label: "Betriebsgebäude" },
      { ring: carPark, source: "bkg", role: "parking", label: "Parkhaus" },
    ]);
  });

  it("keeps a deck when only the OSM twin of the building collected the detections", () => {
    const official = rect(99, -1, 141, 51);
    const { buildings } = roofOverlay(
      osm({ ring: deck, tags: { building: "commercial" } }),
      [{ ring: official, parkingRoof: false, functionKnown: true }],
      onDeck,
    );
    expect(buildings).toEqual([
      { ring: official, source: "state", role: "deck" },
    ]);
  });

  it("shows cadastral car parks as parking unless a masking outline covers them", () => {
    const { buildings } = roofOverlay(
      null,
      [
        { ring: office, parkingRoof: false, functionKnown: true },
        { ring: carPark, parkingRoof: true, functionKnown: true },
      ],
      [],
    );
    expect(buildings.map((b) => b.role)).toEqual(["roof", "parking"]);

    // OSM maps the same car park as a plain building: the mask removes the
    // detections there, so it is shown as a roof.
    const covered = roofOverlay(
      osm({ ring: carPark, tags: { building: "yes" } }),
      [{ ring: carPark, parkingRoof: true, functionKnown: true }],
      [],
    ).buildings;
    expect(covered.map((b) => [b.role, b.source])).toEqual([["roof", "osm"]]);
  });

  it("keeps courtyards of official footprints", () => {
    const hole = rect(10, 5, 30, 15);
    const { buildings } = roofOverlay(
      null,
      [
        {
          ring: office,
          holes: [hole],
          parkingRoof: false,
          functionKnown: true,
        },
      ],
      [],
    );
    expect(buildings[0].holes).toEqual([hole]);
  });

  it("uses the same footprints and order as the mask: what it shows as roof is masked", () => {
    const evidence = osm({ ring: office, tags: { building: "retail" } });
    const official = [
      {
        ring: rect(300, 0, 340, 20),
        parkingRoof: false,
        functionKnown: true,
        origin: "bkg" as const,
      },
      { ring: carPark, parkingRoof: true, functionKnown: true },
    ];
    const points: Array<[number, number]> = [
      [10, 10], // OSM roof
      [320, 10], // official roof
      [220, 20], // car park
      [20, -15], // yard
    ];
    const masked = excludeRoofDetections(detectionAt(points), [
      ...roofRings(evidence),
      ...officialRoofRings(official, evidence),
    ]);
    const overlay = roofOverlay(evidence, official, points.map(point));
    // Before the mask, two of the four lie on roofs; the mask removes them.
    expect(overlay.vehiclesOnRoofs).toBe(2);
    expect(masked.vehicleCount).toBe(2);
    expect(overlay.buildings.filter((b) => b.role === "roof")).toHaveLength(2);
  });
});

describe("mergeOfficialBuildings", () => {
  const hall = {
    ring: rect(0, 0, 40, 20),
    parkingRoof: false,
    functionKnown: true,
  };
  const tileHall = {
    ...hall,
    ring: rect(0.3, -0.2, 40.2, 20.1),
    origin: "bkg" as const,
    label: "Halle",
  };
  const canopy = {
    ring: rect(60, 0, 70, 30),
    parkingRoof: false,
    functionKnown: true,
  };

  it("keeps the tile footprint of a building both sources have", () => {
    expect(mergeOfficialBuildings([tileHall], [hall])).toEqual([tileHall]);
  });

  it("adds what only the state service has, such as a canopy", () => {
    expect(mergeOfficialBuildings([tileHall], [hall, canopy])).toEqual([
      tileHall,
      canopy,
    ]);
  });

  it("drops the state footprint of an L-shaped building the tiles have", () => {
    // Its centre lies in the yard, so comparing centres took it for another
    // building and the roof was drawn twice.
    const angle = [
      [0, 0],
      [40, 0],
      [40, 8],
      [8, 8],
      [8, 40],
      [0, 40],
      [0, 0],
    ].map((p) => unprojectPoint(p as [number, number], ORIGIN));
    const tiles = [{ ...tileHall, ring: angle }];
    expect(mergeOfficialBuildings(tiles, [{ ...hall, ring: angle }])).toEqual(
      tiles,
    );
  });

  it("drops a building part recorded on top of its building", () => {
    const part = { ...hall, ring: rect(5, 5, 20, 15) };
    expect(mergeOfficialBuildings([tileHall], [part])).toEqual([tileHall]);
  });

  it("keeps a building that stands in another one's courtyard", () => {
    const block = {
      ...tileHall,
      ring: rect(0, 0, 40, 40),
      holes: [rect(10, 10, 30, 30)],
    };
    const inYard = { ...hall, ring: rect(14, 14, 26, 26) };
    expect(mergeOfficialBuildings([block], [inYard])).toEqual([block, inYard]);
  });

  it("keeps the state footprint of a building the tiles show smaller", () => {
    const extended = { ...hall, ring: rect(0, 0, 55, 20) };
    expect(mergeOfficialBuildings([tileHall], [extended])).toEqual([
      tileHall,
      extended,
    ]);
  });

  it("does not let a state outline mask a car park the tiles name", () => {
    // INSPIRE services carry no function; a wider outline would mask the deck.
    const carPark = { ...tileHall, parkingRoof: true, label: "Parkhaus" };
    const wider = { ...hall, ring: rect(0, 0, 55, 20), functionKnown: false };
    expect(mergeOfficialBuildings([carPark], [wider])).toEqual([carPark]);
  });

  it("is the state list alone when the tiles gave nothing", () => {
    expect(mergeOfficialBuildings([], [hall, canopy])).toEqual([hall, canopy]);
  });
});
