/**
 * Accumulation clusters: complete linkage on the conditional co-exposure
 * C_ij = n_ij / max(n_i, n_j) (storms that put both sites in the damaging
 * zone, over the larger of the two counts), cut at distance 1 − cut. A
 * cluster is a set of sites of which every pair is exposed together in at
 * least `cut` of the storms that expose either. Methodology:
 * docs/risk-model.md, "Hail engine".
 *
 * The algorithm is SciPy's nearest-neighbour chain for complete linkage
 * (scipy.cluster.hierarchy.linkage, method "complete") on a sparse distance
 * matrix in which every pair without co-exposure has distance 1. Ties are
 * broken as in SciPy (the previous chain element first, then the lowest
 * index), so the partition equals the Python reference engine's.
 */
export function coexposureClusters(
  n: number,
  pairs: Map<number, number>,
  nExposed: ArrayLike<number>,
  cut: number,
): Int32Array {
  // sparse distances below 1 (Float32 as in the reference implementation)
  const adj: Map<number, number>[] = Array.from({ length: n }, () => new Map());
  for (const [key, count] of pairs) {
    const i = Math.floor(key / n);
    const j = key - i * n;
    const c = count / Math.max(nExposed[i], nExposed[j], 1);
    const d = Math.fround(1 - c);
    if (d < 1) {
      adj[i].set(j, d);
      adj[j].set(i, d);
    }
  }
  const size = new Int32Array(n).fill(1);
  const active = new ActiveSet(n);
  const merges: { x: number; y: number; d: number }[] = [];
  const chain: number[] = [];
  const dist = (a: number, b: number): number => adj[a].get(b) ?? 1;
  for (let k = 0; k < n - 1; k++) {
    if (chain.length === 0) chain.push(active.first());
    let x: number;
    let y: number;
    let currentMin: number;
    for (;;) {
      x = chain[chain.length - 1];
      // SciPy: start from the previous chain element (if any), then scan all
      // active i != x in index order and take a strictly smaller distance.
      // Sparse form: the minimum over stored neighbours (all < 1; lowest
      // index on ties), else distance 1 at the lowest active index != x.
      let gMin = 1;
      let gIdx = -1;
      for (const [i, d] of adj[x]) {
        if (size[i] === 0) continue;
        if (gIdx < 0 || d < gMin || (d === gMin && i < gIdx)) {
          gMin = d;
          gIdx = i;
        }
      }
      if (gIdx < 0) {
        gMin = 1;
        gIdx = active.firstExcept(x);
      }
      if (chain.length > 1) {
        const prev = chain[chain.length - 2];
        const dPrev = dist(x, prev);
        if (gMin < dPrev) {
          y = gIdx;
          currentMin = gMin;
        } else {
          y = prev;
          currentMin = dPrev;
        }
      } else {
        y = gIdx;
        currentMin = gMin;
      }
      if (chain.length > 1 && y === chain[chain.length - 2]) break;
      chain.push(y);
    }
    chain.length -= 2;
    let a = x;
    let b = y;
    if (a > b) [a, b] = [b, a];
    merges.push({ x: a, y: b, d: currentMin });
    const na = size[a];
    const nb = size[b];
    size[a] = 0;
    size[b] = na + nb;
    active.remove(a);
    // complete linkage: d(i, ab) = max(d(i, a), d(i, b)); below 1 only if both are
    const merged = new Map<number, number>();
    for (const [i, da] of adj[a]) {
      if (i === b || size[i] === 0) continue;
      const db = adj[b].get(i);
      if (db !== undefined) merged.set(i, Math.max(da, db));
    }
    for (const i of adj[a].keys()) adj[i].delete(a);
    for (const i of adj[b].keys()) adj[i].delete(b);
    adj[a].clear();
    adj[b] = merged;
    for (const [i, d] of merged) adj[i].set(b, d);
  }
  // flat clusters: union of merges at distance <= 1 - cut
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  // merge nodes refer to the surviving original index (b), so track members per index
  const t = 1 - cut;
  for (const mg of merges) if (mg.d <= t) parent[find(mg.x)] = find(mg.y);
  const label = new Int32Array(n);
  const ids = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!ids.has(r)) ids.set(r, ids.size);
    label[i] = ids.get(r) as number;
  }
  return label;
}

/** Sorted set of active indices with fast "first" and "first except x". */
class ActiveSet {
  private next: Int32Array;
  private prev: Int32Array;
  private head: number;
  constructor(n: number) {
    this.next = Int32Array.from({ length: n }, (_, i) =>
      i + 1 < n ? i + 1 : -1,
    );
    this.prev = Int32Array.from({ length: n }, (_, i) => i - 1);
    this.head = n > 0 ? 0 : -1;
  }
  first(): number {
    return this.head;
  }
  firstExcept(x: number): number {
    return this.head === x ? this.next[x] : this.head;
  }
  remove(i: number): void {
    const p = this.prev[i];
    const q = this.next[i];
    if (p >= 0) this.next[p] = q;
    else this.head = q;
    if (q >= 0) this.prev[q] = p;
  }
}
