// Types for the part of the plain Node script that tests import.

/** A ring of [lon, lat] positions. */
export type Ring = Array<[number, number]>;

/** Share of a ring's area under the given building rings, on a 2 m lattice. */
export function roofShare(ring: Ring, buildings: Ring[]): number;
