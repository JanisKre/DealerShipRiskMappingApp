import type { PreparedSite } from "./sites";
import type { SiteSimulation } from "./simulate";

/**
 * Binary form of one site's simulation result, for the cache in the user
 * data folder. A result depends on the model, the site's id (its random
 * draws), its position and its lot-size category; vehicles, deductible and
 * maximum payout only enter the losses, which are computed when sites are
 * combined. Layout (little-endian):
 *
 *   "HSS1" | u32 events | u32 exposed | u32 background | f64 pSum[3]
 *   | i32 eventStorm[] | u8 eventCls[] | varint exposed gaps[]
 *   | u16 backgroundSeason[] | u8 backgroundCount[]
 */

const MAGIC = 0x31535348; // "HSS1"
const HEADER = 4 + 3 * 4 + 3 * 8;

/** Everything a site's simulation result depends on, besides the model. */
export function siteSimulationKey(site: PreparedSite): string {
  return `${site.uid}|${site.xKm}|${site.yKm}|${site.lotCategory}`;
}

export function encodeSiteSimulation(r: SiteSimulation): Uint8Array {
  const gaps: number[] = [];
  let prev = 0;
  for (const e of r.exposedStorms) {
    let gap = e - prev;
    prev = e;
    while (gap >= 0x80) {
      gaps.push((gap & 0x7f) | 0x80);
      gap >>>= 7;
    }
    gaps.push(gap);
  }
  const nEv = r.eventStorm.length;
  const nBg = r.backgroundSeason.length;
  const size = HEADER + nEv * 5 + gaps.length + nBg * 3;
  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  const bytes = new Uint8Array(buf);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, nEv, true);
  dv.setUint32(8, r.exposedStorms.length, true);
  dv.setUint32(12, nBg, true);
  r.pSum.forEach((v, k) => dv.setFloat64(16 + 8 * k, v, true));
  let o = HEADER;
  for (const e of r.eventStorm) {
    dv.setInt32(o, e, true);
    o += 4;
  }
  bytes.set(r.eventCls, o);
  o += nEv;
  bytes.set(gaps, o);
  o += gaps.length;
  for (const s of r.backgroundSeason) {
    dv.setUint16(o, s, true);
    o += 2;
  }
  bytes.set(r.backgroundCount, o);
  return bytes;
}

/** Null when the bytes are not a complete, well-formed result. */
export function decodeSiteSimulation(bytes: Uint8Array): SiteSimulation | null {
  if (bytes.byteLength < HEADER) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== MAGIC) return null;
  const nEv = dv.getUint32(4, true);
  const nEx = dv.getUint32(8, true);
  const nBg = dv.getUint32(12, true);
  const pSum: [number, number, number] = [
    dv.getFloat64(16, true),
    dv.getFloat64(24, true),
    dv.getFloat64(32, true),
  ];
  let o = HEADER;
  if (o + nEv * 5 > bytes.byteLength) return null;
  const eventStorm = new Int32Array(nEv);
  for (let k = 0; k < nEv; k++, o += 4) eventStorm[k] = dv.getInt32(o, true);
  const eventCls = bytes.slice(o, o + nEv);
  o += nEv;
  const exposedStorms = new Int32Array(nEx);
  let prev = 0;
  for (let k = 0; k < nEx; k++) {
    let gap = 0;
    let shift = 0;
    for (;;) {
      if (o >= bytes.byteLength || shift > 28) return null;
      const b = bytes[o++];
      gap |= (b & 0x7f) << shift;
      if (b < 0x80) break;
      shift += 7;
    }
    prev += gap;
    exposedStorms[k] = prev;
  }
  if (o + nBg * 3 !== bytes.byteLength) return null;
  const backgroundSeason = new Uint16Array(nBg);
  for (let k = 0; k < nBg; k++, o += 2)
    backgroundSeason[k] = dv.getUint16(o, true);
  const backgroundCount = bytes.slice(o, o + nBg);
  return {
    pSum,
    eventStorm,
    eventCls,
    exposedStorms,
    backgroundSeason,
    backgroundCount,
  };
}
