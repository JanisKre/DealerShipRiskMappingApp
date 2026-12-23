/**
 * Stateless random numbers of the hail engine. Every draw is a 32-bit hash
 * of (seed, storm or season, site or feature index), so a site's draws do
 * not depend on which other sites are evaluated, and the numbers are
 * bit-for-bit identical to the Python reference engine (`hailengine/rng.py`
 * in the thesis repository). Methodology: docs/risk-model.md, "Hail engine".
 */

/** Murmur3 32-bit finaliser. */
export function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** 32-bit hash of (seed, a, b); a and b are integers in [0, 2^32). */
export function hash3(seed: number, a: number, b: number): number {
  let h = fmix32((seed ^ 0x9e3779b9) >>> 0);
  h = fmix32((h ^ a) >>> 0);
  return fmix32((((h + 0x7f4a7c15) >>> 0) ^ b) >>> 0);
}

/** Uniform on (0, 1), never 0 or 1. */
export function uniform(seed: number, a: number, b: number): number {
  return (hash3(seed, a, b) + 0.5) / 4294967296;
}

/** Standard normal by Box–Muller from the draws (b, b + 1). */
export function normal(seed: number, a: number, b: number): number {
  const u1 = uniform(seed, a, b);
  const u2 = uniform(seed, a, b + 1);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

const encoder = new TextEncoder();

/** FNV-1a 32 over the UTF-8 bytes of the site id. */
export function siteUid(id: string): number {
  let h = 0x811c9dc5;
  for (const byte of encoder.encode(id)) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Poisson quantile for a uniform u (small means; capped at 50 events). */
export function poissonInverse(lambda: number, u: number): number {
  let k = 0;
  let p = Math.exp(-lambda);
  let cdf = p;
  while (u > cdf && k < 50) {
    k += 1;
    p = (p * lambda) / k;
    cdf += p;
  }
  return k;
}
