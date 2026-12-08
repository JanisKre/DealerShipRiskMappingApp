"""Count statistics for model evaluation: plain Python, no numpy, deterministic.

The unit is the site (all tiles of one dealership): sites are what the app counts,
and tiles of one site are not independent. Every interval resamples whole sites.

Definitions (docs/detection-benchmark.md, "Evaluation protocol (2026-12)"):

* error per site  e = predicted − labelled
* MAE             mean |e| in vehicles
* WAPE            Σ|e| / Σ labelled — the pooled relative error. The acceptance
                  target "count error ≤ 10 % of the labelled count" is WAPE.
* MAPE            mean of |e| / labelled over sites with vehicles (small lots weigh as much as large ones)
* bias            Σe / Σ labelled (pooled); mean_bias: mean of e / labelled
* within10        share of sites with |e| ≤ 10 % of the labelled count, with an exact
                  Clopper–Pearson interval (a bootstrap collapses to [1, 1] at 20/20)
* relative error quantiles (median, 90th percentile, max): the per-site spread a
  user should expect — the empirical 80 % / 95 % prediction interval for a count.
"""

from __future__ import annotations

import math
import random
from statistics import NormalDist

ROUNDS = 2000
SEED = 7


def site_errors(expected: dict[str, int], predicted: dict[str, int], sites: list[str]) -> list[tuple[int, int]]:
    return [(expected[s], predicted.get(s, 0)) for s in sites]


def metrics(pairs: list[tuple[int, int]]) -> dict[str, float]:
    """Point estimates for (labelled, predicted) per site."""
    n = len(pairs)
    if n == 0:
        return {}
    total = sum(t for t, _ in pairs) or 1
    errors = [p - t for t, p in pairs]
    rel = [(p - t) / t for t, p in pairs if t > 0]
    abs_rel = sorted(abs(r) for r in rel)
    within = [abs(p - t) <= 0.1 * t if t else p == 0 for t, p in pairs]
    return {
        "mae": sum(map(abs, errors)) / n,
        "wape": sum(map(abs, errors)) / total,
        "mape": sum(abs_rel) / len(abs_rel) if abs_rel else 0.0,
        "bias": sum(errors) / total,
        "meanBias": sum(rel) / len(rel) if rel else 0.0,
        "within10": sum(within) / n,
        "relMedian": quantile(abs_rel, 0.5),
        "relP80": quantile(abs_rel, 0.8),
        "relP90": quantile(abs_rel, 0.9),
        "relP95": quantile(abs_rel, 0.95),
        "relMax": abs_rel[-1] if abs_rel else 0.0,
    }


def quantile(sorted_values: list[float], q: float) -> float:
    """Linear interpolation between order statistics (type 7)."""
    if not sorted_values:
        return 0.0
    pos = (len(sorted_values) - 1) * q
    lo, hi = math.floor(pos), math.ceil(pos)
    return sorted_values[lo] + (sorted_values[hi] - sorted_values[lo]) * (pos - lo)


def bca_interval(pairs: list, stat, level: float = 0.95, rounds: int = ROUNDS, seed: int = SEED) -> list[float]:
    """Bias-corrected and accelerated bootstrap interval of `stat(pairs)`, resampling sites.

    Falls back to the percentile interval when the correction is undefined (all draws
    equal, or a degenerate jackknife)."""
    n = len(pairs)
    theta = stat(pairs)
    rng = random.Random(seed)
    draws = sorted(stat(rng.choices(pairs, k=n)) for _ in range(rounds))
    alpha = (1 - level) / 2
    norm = NormalDist()
    below = sum(d < theta for d in draws) + 0.5 * sum(d == theta for d in draws)
    p0 = min(max(below / rounds, 1 / rounds), 1 - 1 / rounds)
    z0 = norm.inv_cdf(p0)
    jack = [stat(pairs[:i] + pairs[i + 1 :]) for i in range(n)] if n > 2 else []
    mean_j = sum(jack) / len(jack) if jack else 0.0
    num = sum((mean_j - j) ** 3 for j in jack)
    den = 6 * sum((mean_j - j) ** 2 for j in jack) ** 1.5
    a = num / den if den else 0.0

    def adjusted(q: float) -> float:
        z = norm.inv_cdf(q)
        return norm.cdf(z0 + (z0 + z) / (1 - a * (z0 + z)))

    try:
        lo_q, hi_q = adjusted(alpha), adjusted(1 - alpha)
    except (ValueError, ZeroDivisionError):
        lo_q, hi_q = alpha, 1 - alpha
    if not (0 < lo_q < 1 and 0 < hi_q < 1):
        lo_q, hi_q = alpha, 1 - alpha
    return [draws[min(rounds - 1, max(0, int(lo_q * rounds)))], draws[min(rounds - 1, max(0, int(math.ceil(hi_q * rounds)) - 1))]]


def clopper_pearson(k: int, n: int, level: float = 0.95) -> list[float]:
    """Exact binomial interval for k successes in n trials."""
    if n == 0:
        return [0.0, 1.0]
    alpha = 1 - level

    def cdf(x: int, p: float) -> float:
        if p <= 0:
            return 1.0
        if p >= 1:
            return 0.0 if x < n else 1.0
        return sum(math.comb(n, i) * p**i * (1 - p) ** (n - i) for i in range(x + 1))

    lower = 0.0 if k == 0 else _cp_lower(k, n, alpha, cdf)
    upper = 1.0 if k == n else _cp_upper(k, n, alpha, cdf)
    return [lower, upper]


def _cp_lower(k: int, n: int, alpha: float, cdf) -> float:
    # smallest p with P(X >= k | p) >= alpha/2, i.e. 1 - cdf(k-1, p) >= alpha/2
    lo, hi = 0.0, 1.0
    for _ in range(60):
        mid = (lo + hi) / 2
        if 1 - cdf(k - 1, mid) < alpha / 2:
            lo = mid
        else:
            hi = mid
    return hi


def _cp_upper(k: int, n: int, alpha: float, cdf) -> float:
    # largest p with P(X <= k | p) >= alpha/2
    lo, hi = 0.0, 1.0
    for _ in range(60):
        mid = (lo + hi) / 2
        if cdf(k, mid) >= alpha / 2:
            lo = mid
        else:
            hi = mid
    return lo


def summary(expected: dict[str, int], predicted: dict[str, int], sites: list[str], level: float = 0.95) -> dict:
    """Point estimates plus intervals for every count metric (site-cluster BCa bootstrap;
    Clopper–Pearson for within10)."""
    pairs = site_errors(expected, predicted, sites)
    point = metrics(pairs)
    if not point:
        return {"sites": 0}
    out = {"sites": len(pairs), "vehicles": sum(t for t, _ in pairs), **{k: round(v, 4) for k, v in point.items()}, "intervals": {}}
    for key in ("mae", "wape", "mape", "bias", "meanBias"):
        out["intervals"][key] = [round(v, 4) for v in bca_interval(pairs, lambda ps, k=key: metrics(ps)[k], level)]
    k = round(point["within10"] * len(pairs))
    out["intervals"]["within10"] = [round(v, 4) for v in clopper_pearson(k, len(pairs), level)]
    out["level"] = level
    return out


def paired_difference(expected: dict[str, int], a: dict[str, int], b: dict[str, int], sites: list[str], rounds: int = ROUNDS, seed: int = SEED, level: float = 0.95) -> dict:
    """Model A against model B on the same sites: mean of |e_A| − |e_B| per site (negative:
    A counts better), a paired bootstrap interval, and a two-sided sign-flip permutation p.

    Comparing two separate intervals is far weaker than this: the per-site difficulty
    cancels when both models are scored on the same site."""
    d = [abs(a.get(s, 0) - expected[s]) - abs(b.get(s, 0) - expected[s]) for s in sites]
    n = len(d)
    if n == 0:
        return {"sites": 0}
    mean = sum(d) / n
    rng = random.Random(seed)
    boots = sorted(sum(rng.choices(d, k=n)) / n for _ in range(rounds))
    alpha = (1 - level) / 2
    lo, hi = boots[int(alpha * rounds)], boots[int((1 - alpha) * rounds) - 1]
    # Sign-flip test: under "no difference" each site's difference is symmetric around 0.
    rng = random.Random(seed + 1)
    extreme = sum(abs(sum(x if rng.random() < 0.5 else -x for x in d) / n) >= abs(mean) - 1e-12 for _ in range(rounds))
    sd = math.sqrt(sum((x - mean) ** 2 for x in d) / (n - 1)) if n > 1 else 0.0
    return {
        "sites": n,
        "meanAbsErrorDifference": round(mean, 4),
        "interval": [round(lo, 4), round(hi, 4)],
        "level": level,
        "pSignFlip": round((extreme + 1) / (rounds + 1), 4),
        "sdDifference": round(sd, 4),
        # Smallest true difference 60 sites would detect with 80 % power at 5 %: (z.975 + z.8) * sd / sqrt(n)
        "detectableDifference": round((1.96 + 0.84) * sd / math.sqrt(n), 3) if n > 1 else None,
    }


def holm(pvalues: dict[str, float], alpha: float = 0.05) -> dict[str, bool]:
    """Holm–Bonferroni: which pre-declared comparisons stay significant at `alpha`."""
    order = sorted(pvalues, key=pvalues.get)
    out, still = {}, True
    for i, key in enumerate(order):
        still = still and pvalues[key] <= alpha / (len(order) - i)
        out[key] = still
    return out


def lincoln_petersen(n1: int, n2: int, both: int) -> float | None:
    """Capture–recapture estimate of the true number of vehicles from two independent
    labelling passes (Chapman's bias-corrected form); None without overlap."""
    if both <= 0:
        return None
    return (n1 + 1) * (n2 + 1) / (both + 1) - 1
