import { KM_PER_DEGREE } from "./geo";
import { radarHailRank, type RadarHailClass } from "./radar-hail";
import type { RiskEvidence } from "./types";
import {
  computeHailEventImpact,
  type Bbox,
  type ClassDamage,
  type HailEventCell,
  type ImpactSite,
} from "./hail-events";

/**
 * Synthetic hail storms for the map simulation: deterministic for a seed,
 * so a scenario can be shown, shared and reproduced. A storm is a cell
 * that moves in 5-minute steps along a heading (or a drawn path), grows,
 * peaks and decays; its outline is an ellipse stretched along the motion.
 * These are illustrations for a stress test, not a hail climatology:
 * sizes and speeds are typical values for central European hailstorms,
 * not fitted to observations. Methodology: docs/risk-model.md, "Hail
 * simulation".
 */

export const SIM_STEP_MS = 5 * 60 * 1000;
const KM_PER_DEG_LAT = KM_PER_DEGREE;

/** Germany's bounding box, where random storms start. */
export const GERMANY_BBOX: Bbox = [5.9, 47.3, 15.0, 55.0];

/** Storm strength presets: the worst class and the widest cell. */
export const SIM_STRENGTHS = {
  moderate: { maxClass: "hail", widthKm: 6 },
  severe: { maxClass: "large", widthKm: 10 },
  extreme: { maxClass: "large", widthKm: 16 },
} as const satisfies Record<
  string,
  { maxClass: RadarHailClass; widthKm: number }
>;
export type SimStrength = keyof typeof SIM_STRENGTHS;

/**
 * Defaults of a generated storm: towards the north-east (the usual motion
 * of hailstorms in central Europe), 50 km/h, two hours.
 */
export const SIM_DEFAULT_HEADING_DEG = 55;
export const SIM_DEFAULT_SPEED_KMH = 50;
export const SIM_DEFAULT_DURATION_MIN = 120;

/** The eight compass points a direction of motion is named by. */
export const COMPASS_POINTS = [
  "n",
  "ne",
  "e",
  "se",
  "s",
  "sw",
  "w",
  "nw",
] as const;
export type CompassPoint = (typeof COMPASS_POINTS)[number];

/** Compass point a heading (degrees, 0 = north, 90 = east) points to. */
export function compassOf(headingDeg: number): CompassPoint {
  const turned = ((headingDeg % 360) + 360) % 360;
  return COMPASS_POINTS[Math.round(turned / 45) % 8];
}

/** Mulberry32: small, fast, deterministic PRNG in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function kmPerDegLon(lat: number): number {
  return KM_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
}

/** Moves a point `km` along `headingDeg`. */
export function move(
  lon: number,
  lat: number,
  headingDeg: number,
  km: number,
): [number, number] {
  const h = (headingDeg * Math.PI) / 180;
  return [
    lon + (Math.sin(h) * km) / kmPerDegLon(lat),
    lat + (Math.cos(h) * km) / KM_PER_DEG_LAT,
  ];
}

/** Ground distance in km (equirectangular; fine at storm scale). */
export function groundKm(a: [number, number], b: [number, number]): number {
  const lat = (a[1] + b[1]) / 2;
  return Math.hypot(
    (b[0] - a[0]) * kmPerDegLon(lat),
    (b[1] - a[1]) * KM_PER_DEG_LAT,
  );
}

/** Heading from a to b in degrees. */
export function headingOf(a: [number, number], b: [number, number]): number {
  const lat = (a[1] + b[1]) / 2;
  const dx = (b[0] - a[0]) * kmPerDegLon(lat);
  const dy = (b[1] - a[1]) * KM_PER_DEG_LAT;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

const CLASSES: RadarHailClass[] = ["mixed", "hail", "large"];

/** Class at a life stage (0..1 intensity), capped at the storm's maximum. */
function classAt(intensity: number, maxClass: RadarHailClass): RadarHailClass {
  const raw = intensity > 0.75 ? "large" : intensity > 0.45 ? "hail" : "mixed";
  return CLASSES[Math.min(radarHailRank(raw), radarHailRank(maxClass)) - 1];
}

const round5 = (n: number): number => Math.round(n * 1e5) / 1e5;

/** Ellipse outline (flat lon/lat ring) stretched along the heading. */
function ellipse(
  center: [number, number],
  headingDeg: number,
  widthKm: number,
  lengthKm: number,
  random: () => number,
  points = 20,
): number[] {
  const h = (headingDeg * Math.PI) / 180;
  const ring: number[] = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * 2 * Math.PI;
    const wobble = 0.88 + 0.24 * random();
    const along = (Math.cos(a) * lengthKm * wobble) / 2;
    const across = (Math.sin(a) * widthKm * wobble) / 2;
    // Rotate: "along" points in the heading, "across" to its right.
    const east = along * Math.sin(h) + across * Math.cos(h);
    const north = along * Math.cos(h) - across * Math.sin(h);
    ring.push(
      round5(center[0] + east / kmPerDegLon(center[1])),
      round5(center[1] + north / KM_PER_DEG_LAT),
    );
  }
  return ring;
}

function cellAt(
  t: number,
  track: number,
  center: [number, number],
  headingDeg: number,
  intensity: number,
  strength: { maxClass: RadarHailClass; widthKm: number },
  random: () => number,
): HailEventCell {
  const width = strength.widthKm * (0.45 + 0.55 * intensity);
  const ring = ellipse(center, headingDeg, width, width * 1.7, random);
  const b: Bbox = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ring.length; i += 2) {
    b[0] = Math.min(b[0], ring[i]);
    b[2] = Math.max(b[2], ring[i]);
    b[1] = Math.min(b[1], ring[i + 1]);
    b[3] = Math.max(b[3], ring[i + 1]);
  }
  return {
    t,
    track,
    c: classAt(intensity, strength.maxClass),
    d: Math.round(50 + 15 * intensity),
    p: [round5(center[0]), round5(center[1])],
    b,
    r: [ring],
  };
}

/** Life cycle: grows, peaks in the first half, decays. */
function lifeIntensity(f: number, floor = 0): number {
  const s = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, f))), 0.6);
  return floor + (1 - floor) * s;
}

export interface StormParams {
  start: [number, number];
  headingDeg: number;
  speedKmh: number;
  durationMin: number;
  strength: SimStrength;
  /** Start time of this storm (Unix ms). */
  t0: number;
  track: number;
}

/** One storm moving along a heading, with a slight wander. */
export function generateStorm(
  p: StormParams,
  random: () => number,
): HailEventCell[] {
  const steps = Math.max(2, Math.round(p.durationMin / 5) + 1);
  const strength = SIM_STRENGTHS[p.strength];
  const cells: HailEventCell[] = [];
  let pos = p.start;
  let heading = p.headingDeg;
  for (let i = 0; i < steps; i++) {
    const intensity = lifeIntensity(i / (steps - 1));
    cells.push(
      cellAt(
        p.t0 + i * SIM_STEP_MS,
        p.track,
        pos,
        heading,
        intensity,
        strength,
        random,
      ),
    );
    heading += (random() - 0.5) * 8;
    const km = ((p.speedKmh * (0.9 + 0.2 * random())) / 60) * 5;
    pos = move(pos[0], pos[1], heading, km);
  }
  return cells;
}

/**
 * A storm moving along a drawn path ([lon, lat] points) at `speedKmh`.
 * The whole path hails: the intensity stays at least 0.6, peaking in the
 * middle.
 */
export function stormAlongPath(
  path: readonly [number, number][],
  speedKmh: number,
  strength: SimStrength,
  t0: number,
  seed: number,
  track = 0,
): HailEventCell[] {
  if (path.length < 2) return [];
  const random = rng(seed);
  const segments = path
    .slice(1)
    .map((b, i) => ({ a: path[i], b, km: groundKm(path[i], b) }));
  const total = segments.reduce((s, x) => s + x.km, 0);
  if (total <= 0) return [];
  const stepKm = (speedKmh / 60) * 5;
  const steps = Math.max(2, Math.ceil(total / stepKm) + 1);
  const cells: HailEventCell[] = [];
  for (let i = 0; i < steps; i++) {
    let d = Math.min(total, i * stepKm);
    let seg = segments[0];
    for (const s of segments) {
      seg = s;
      if (d <= s.km) break;
      d -= s.km;
    }
    const f = seg.km > 0 ? Math.min(1, d / seg.km) : 0;
    const pos: [number, number] = [
      seg.a[0] + (seg.b[0] - seg.a[0]) * f,
      seg.a[1] + (seg.b[1] - seg.a[1]) * f,
    ];
    const intensity = lifeIntensity(i / (steps - 1), 0.6);
    cells.push(
      cellAt(
        t0 + i * SIM_STEP_MS,
        track,
        pos,
        headingOf(seg.a, seg.b),
        intensity,
        SIM_STRENGTHS[strength],
        random,
      ),
    );
  }
  return cells;
}

export interface OutbreakParams {
  seed: number;
  storms: number;
  strength: SimStrength;
  /** Common direction of motion; each storm deviates by up to 10°. */
  headingDeg?: number;
  /** Typical speed; each storm moves at 70–130 % of it. */
  speedKmh?: number;
  /** Typical lifetime; each storm lives 50–150 % of it. */
  durationMin?: number;
  t0: number;
  /** Start points to aim at instead of random ones (e.g. dealerships). */
  targets?: ReadonlyArray<[number, number]>;
  area?: Bbox;
}

/**
 * Several storms on one afternoon: common direction of motion, starts
 * spread over three hours. Random starts favour the south of the area
 * (hail is more frequent in southern Germany). With `targets`, each storm
 * starts upwind of a target so that its track passes over it.
 */
export function generateOutbreak(o: OutbreakParams): HailEventCell[] {
  const random = rng(o.seed);
  const area = o.area ?? GERMANY_BBOX;
  const base = o.headingDeg ?? SIM_DEFAULT_HEADING_DEG;
  const typicalSpeed = o.speedKmh ?? SIM_DEFAULT_SPEED_KMH;
  const typicalDuration = o.durationMin ?? SIM_DEFAULT_DURATION_MIN;
  const cells: HailEventCell[] = [];
  for (let s = 0; s < o.storms; s++) {
    const heading = base + (random() - 0.5) * 20;
    // With the defaults: 35–65 km/h and 60–180 min, as in hail-sim 1.0.
    const speedKmh = typicalSpeed * (0.7 + 0.6 * random());
    const durationMin =
      Math.round((typicalDuration * (0.5 + random())) / 5) * 5;
    const target = o.targets?.length ? o.targets[s % o.targets.length] : null;
    let start: [number, number];
    if (target) {
      start = target;
    } else {
      let lat = area[1];
      for (let k = 0; k < 20; k++) {
        lat = area[1] + random() * (area[3] - area[1]);
        // Accept southern starts more often (weight 1 in the south, 0.35 in the north).
        const w = 1 - 0.65 * ((lat - area[1]) / (area[3] - area[1]));
        if (random() < w) break;
      }
      start = [area[0] + random() * (area[2] - area[0]), lat];
    }
    const t0 = o.t0 + Math.round((random() * 180) / 5) * SIM_STEP_MS;
    let storm = generateStorm(
      {
        start,
        headingDeg: heading,
        speedKmh,
        durationMin,
        strength: o.strength,
        t0,
        track: s,
      },
      random,
    );
    if (target) {
      // Move the storm so that its cell a quarter to two fifths into its
      // life sits over the target, a little to the side: the track passes
      // over the target whatever the storm's wander.
      const k = Math.round((storm.length - 1) * (0.25 + 0.15 * random()));
      const aim = move(
        target[0],
        target[1],
        heading + 90,
        (random() - 0.5) * 2,
      );
      const dLon = aim[0] - storm[k].p[0];
      const dLat = aim[1] - storm[k].p[1];
      storm = storm.map((c) => ({
        ...c,
        p: [round5(c.p[0] + dLon), round5(c.p[1] + dLat)] as [number, number],
        b: [c.b[0] + dLon, c.b[1] + dLat, c.b[2] + dLon, c.b[3] + dLat] as Bbox,
        r: c.r.map((ring) =>
          ring.map((v, i) => round5(v + (i % 2 === 0 ? dLon : dLat))),
        ),
      }));
    }
    cells.push(...storm);
  }
  return cells.sort((a, b) => a.t - b.t || a.track - b.track);
}

// --- Recipes ---------------------------------------------------------------

/** Settings every generated storm shares. */
export interface SimSettings {
  strength: SimStrength;
  headingDeg: number;
  speedKmh: number;
  durationMin: number;
  /** Storms of a storm day. */
  storms: number;
}

/**
 * How a storm on the map was made: enough to make it again with other
 * settings. The seed and the place stay, so "the same storm, but stronger"
 * or "turned 30° further east" compares like with like.
 *
 * - `outbreak`: a storm day; with `pool` (the portfolio's locations, by
 *   exposure) each storm is aimed at a location picked from it.
 * - `point`: one storm from a start point.
 * - `through`: one storm on a straight track centred on a point.
 * - `track`: one storm along a drawn line.
 */
export type SimRecipe = { seed: number; t0: number } & (
  | { kind: "outbreak"; pool?: ReadonlyArray<[number, number]> }
  | { kind: "point"; start: [number, number] }
  | { kind: "through"; center: [number, number]; searched?: number }
  | { kind: "track"; path: ReadonlyArray<[number, number]> }
);
export type SimRecipeKind = SimRecipe["kind"];

/** Locations a storm day is aimed at: a random pick, the same for a seed. */
export function pickTargets(
  pool: ReadonlyArray<[number, number]>,
  count: number,
  seed: number,
): Array<[number, number]> {
  const random = rng(seed * 7919);
  const left = [...pool];
  const picked: Array<[number, number]> = [];
  while (picked.length < count && left.length > 0) {
    picked.push(left.splice(Math.floor(random() * left.length), 1)[0]);
  }
  return picked;
}

/** Ground length of a straight track at a speed and lifetime. */
export function trackLengthKm(speedKmh: number, durationMin: number): number {
  return (speedKmh * durationMin) / 60;
}

/** The two ends of a straight track of `lengthKm` centred on a point. */
export function straightTrack(
  center: [number, number],
  headingDeg: number,
  lengthKm: number,
): [[number, number], [number, number]] {
  return [
    move(center[0], center[1], headingDeg + 180, lengthKm / 2),
    move(center[0], center[1], headingDeg, lengthKm / 2),
  ];
}

/** The cells of a recipe at the given settings; deterministic. */
export function simulateRecipe(
  recipe: SimRecipe,
  settings: SimSettings,
): HailEventCell[] {
  const { seed, t0 } = recipe;
  switch (recipe.kind) {
    case "outbreak":
      return generateOutbreak({
        seed,
        storms: settings.storms,
        strength: settings.strength,
        headingDeg: settings.headingDeg,
        speedKmh: settings.speedKmh,
        durationMin: settings.durationMin,
        t0,
        targets: recipe.pool?.length
          ? pickTargets(recipe.pool, settings.storms, seed)
          : undefined,
      });
    case "point":
      return generateStorm(
        {
          start: recipe.start,
          headingDeg: settings.headingDeg,
          speedKmh: settings.speedKmh,
          durationMin: settings.durationMin,
          strength: settings.strength,
          t0,
          track: 0,
        },
        rng(seed),
      );
    case "through":
      return stormAlongPath(
        straightTrack(
          recipe.center,
          settings.headingDeg,
          trackLengthKm(settings.speedKmh, settings.durationMin),
        ),
        settings.speedKmh,
        settings.strength,
        t0,
        seed,
      );
    case "track":
      return stormAlongPath(
        [...recipe.path],
        settings.speedKmh,
        settings.strength,
        t0,
        seed,
      );
  }
}

// --- Least favourable track -------------------------------------------------

/** Locations a search starts from, the largest exposures first. */
export const WORST_TRACK_ANCHORS = 60;
/** Directions tried through each location (a reversed track is the same). */
const WORST_TRACK_HEADINGS = Array.from({ length: 12 }, (_, i) => i * 15);

export interface WorstTrack {
  center: [number, number];
  headingDeg: number;
  lossEur: number;
  hits: number;
  /** Tracks compared. */
  searched: number;
}

/**
 * The straight storm track with the largest stress-test loss for a
 * portfolio, among a fixed set of candidates: through each of the
 * `WORST_TRACK_ANCHORS` locations with the largest exposure in twelve
 * directions (15° apart), and through every pair of them that one track
 * can cover (centred between the two). Every candidate is the storm the
 * `through` recipe makes at these settings, so the loss found is the loss
 * shown. Deterministic; ties go to more locations reached, then to the
 * earlier candidate.
 *
 * A search over candidates, not an optimum: a track that fits none of the
 * candidates (curved, or between locations beyond the anchors) is not
 * found. Null without a location.
 */
export function findWorstTrack(
  sites: readonly ImpactSite[],
  damage: ClassDamage,
  settings: SimSettings,
  options: { seed: number; t0: number; radiusKm?: number },
): WorstTrack | null {
  const located = sites.filter(
    (s) => Number.isFinite(s.lat) && Number.isFinite(s.lon),
  );
  if (located.length === 0) return null;
  const anchors = [...located]
    .sort((a, b) => b.exposureEur - a.exposureEur || a.id.localeCompare(b.id))
    .slice(0, WORST_TRACK_ANCHORS)
    .map((s) => [s.lon, s.lat] as [number, number]);
  const lengthKm = trackLengthKm(settings.speedKmh, settings.durationMin);

  const candidates: Array<{ center: [number, number]; headingDeg: number }> =
    [];
  for (const center of anchors)
    for (const headingDeg of WORST_TRACK_HEADINGS)
      candidates.push({ center, headingDeg });
  for (let i = 0; i < anchors.length; i++)
    for (let j = i + 1; j < anchors.length; j++) {
      const km = groundKm(anchors[i], anchors[j]);
      if (km < 0.5 || km > lengthKm) continue;
      candidates.push({
        center: [
          (anchors[i][0] + anchors[j][0]) / 2,
          (anchors[i][1] + anchors[j][1]) / 2,
        ],
        // Whole degrees, so the track shown is the track compared.
        headingDeg: Math.round(headingOf(anchors[i], anchors[j])) % 360,
      });
    }

  let best: WorstTrack | null = null;
  for (const c of candidates) {
    const cells = simulateRecipe(
      { kind: "through", center: c.center, ...options },
      { ...settings, headingDeg: c.headingDeg },
    );
    const impact = computeHailEventImpact(
      cells,
      located,
      damage,
      options.radiusKm,
    );
    if (
      !best ||
      impact.totalLossEur > best.lossEur ||
      (impact.totalLossEur === best.lossEur && impact.hits.length > best.hits)
    )
      best = {
        center: c.center,
        headingDeg: c.headingDeg,
        lossEur: impact.totalLossEur,
        hits: impact.hits.length,
        searched: candidates.length,
      };
  }
  return best;
}

/** Evidence of a storm generated or drawn in the app. */
export function simulationEvidence(
  source: "simulation" | "drawn",
  /** Tracks compared, when the storm is the result of a search. */
  searched?: number,
): RiskEvidence {
  return {
    source:
      source === "drawn"
        ? "Storm drawn on the map"
        : "Hail storm generator (synthetic)",
    retrievedAt: new Date().toISOString(),
    dataVersion: "hail-sim 1.1",
    method:
      "Cells in 5-minute steps along a heading or a drawn path; ellipse 1.7× longer than wide, growing, peaking and decaying; class from the life stage, capped by the chosen strength",
    confidence: 0.2,
    fallbackUsed: false,
    limitations: [
      "Synthetic: sizes, speeds and classes are typical values, not observations or a hail climatology",
      "Stress test only: not used in the hail EAL and not a catastrophe-model PML",
      ...(searched
        ? [
            `Least favourable of ${searched} straight tracks through the locations and pairs of them: a search over candidates, not a proven maximum`,
          ]
        : []),
    ],
  };
}
