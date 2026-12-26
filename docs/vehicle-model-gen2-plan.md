# Vehicle model, generation 2: findings and plan

As of 2026-12-26. Prepared with nine AI reviewers in assigned roles (two
underwriters, two power users, two AI researchers, a statistics professor,
two first-time users). They are not real experts or customers; every number
that drives a decision below was recomputed or is marked. The test split was
not opened.

## Is a 1 % error possible?

Not as "1 % per site". One vehicle off on every test lot is already a WAPE of
0.75 %, and half of the lots have fewer than 100 vehicles. A perfect model
scored against today's assisted labels would get about 2.7 %. What can be
reached and shown is a **pooled bias within ±1 %**: this is the figure that
carries through to a portfolio, because the hail EAL is linear in the count
and random errors average out (median 0.33 % for 100 lots).

| Stage   | Goal on current state orthophotos, app pipeline, blind labels            |
| ------- | ------------------------------------------------------------------------ |
| Labels  | Label bias shown within ±0.5 %; no model claim below that                |
| Gen 2   | WAPE ≤ 4 %, bias interval within ±2 %, at least 90 % of lots within 10 % |
| Stretch | WAPE ≤ 3 %, bias within ±1 % (about 245 test sites at today's spread)    |
| Archive | Separate claim per source: bias within ±5 %, WAPE ≤ 10 %                 |

## Why old images fail

Blind count of 21 random real images, two AI counters, against the model in
the tile pipeline at 0.55 (on clean validation tiles this setup is at −4.8 %):

| Images (7 each)            | Model against the count | Bootstrap 95 % |
| -------------------------- | ----------------------- | -------------- |
| State archive 2003 to 2007 | −35 %                   | −52 to −18 %   |
| State archive 2009 to 2016 | −8 %                    | −14 to −1 %    |
| Esri Wayback               | −28 %                   | −55 to −5 %    |

- **Coarse state archives (0.31 to 0.4 m):** the services enlarge the image in
  hard blocks (nearest neighbour), and the model was never shown blocks. On
  the three coarse images with a blind count (96.5 vehicles), a Gaussian blur
  of 1.5 px changes −42 % to −4 % at 0.55, and −36 % to +1 % at 0.35. On
  artificially blocky validation tiles (0.40 m) it brings the WAPE from
  38.4 % to 4.9 %. The app requests the same blocky tiles.
- **Sharp archives (0.2 m and finer):** close to today's images. Blurring helps
  them little (−9 % to −6 % at 0.35).
- **Esri Wayback:** the gap comes almost only from two blurred images of one
  site. Smeared scenes are not repaired by preprocessing.

Limits: few images from few sites, the same AI model behind both counters
(on five labelled control tiles +2.5 % in total, 11 % per tile), centre tiles
only, most sites in training with a newer image.

## Scope

1. **Widen to state archives.** Open data, one model, but its own test set
   and its own claim. From 2006 at 0.2 m first; 2003 to 2005 indicative.
2. **Esri / satellite: measure only.** Not used for training (project rule).
   Unusable images should say "not countable" instead of showing a number.
3. **No other countries, no film or greyscale flights.**

## Plan

| #   | Step                                                                                              | Effort (estimate)                     |
| --- | ------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 0   | Correct the seam rule of the truth (done, see detection-benchmark.md, "Seam rule")                | done                                  |
| 1   | App: smooth coarse archive images before counting (done, see stock-over-time.md)                  | done                                  |
| 2   | Choose the threshold again on validation (measured, see below; adopting it is open)               | measured; adopting changes the EAL    |
| 3   | Repair labels: 301 validation disagreements, then an out-of-fold audit of the training tiles      | about 10 h labelling                  |
| 4   | Training: blocks, blur, haze, grey, JPEG and 0.2 to 0.5 m on all tiles; seam crops; full schedule | two seeds per recipe, 3 to 3.5 h each |
| 5   | At most 8 ablation runs; choose by F1 at a fixed rule, larger model (YOLO26m) only if it wins     | 25 to 30 h on the M4, or a rented GPU |
| 6   | New blind test set: 60 current and 60 archive sites, two people, no model proposals               | 24 to 37 h per 60 sites               |
| 7   | Score once, publish with separate claims for current and archive images                           | small                                 |

Rule for step 5: adopt a change only if mean F1 rises by at least 0.5 points,
both seeds improve and the paired 90 % interval over sites excludes zero.
More clean, current sites have low priority: 112 instead of 60 training sites
brought no visible gain in count error.

## Threshold on validation (step 2, 2026-12-26)

Shipped model `2026-12-22`, 28 validation sites with 4,254 labelled vehicles
(current seam rule and label corrections), app mosaic pipeline, thresholds from
0.20 to 0.70 in steps of 0.025. The test split was not opened.

| Base confidence | WAPE (95 %)        | Bias (95 %)           | Within 10 % |
| --------------- | ------------------ | --------------------- | ----------- |
| 0.35            | 3.2 % (2.2 to 4.5) | +0.6 % (−1.1 to +2.1) | 26 of 28    |
| **0.40**        | 3.0 % (1.9 to 4.5) | −0.2 % (−2.0 to +1.3) | 26 of 28    |
| 0.45            | 3.0 % (1.8 to 4.6) | −0.9 % (−2.8 to +0.6) | 26 of 28    |
| 0.55 (shipped)  | 3.5 % (2.3 to 5.4) | −2.3 % (−4.3 to −0.6) | 25 of 28    |

- **The release rule picks 0.40**, also when each site is left out once in turn
  (27 of 28 times; WAPE 3.1 %, bias −0.3 % on the left-out sites). When the
  sites are resampled it picks 0.35 to 0.45 in 86 % of the cases and 0.55 in 1 %.
- **What is shown:** 0.55 counts too few on these sites. **What is not shown:**
  a smaller error per site. Against 0.55 the WAPE changes by −0.5 points
  (−1.4 to +0.3); 13 sites get better, 11 worse, 4 stay.
- **Effect of 0.40:** 2.1 % more vehicles in total, at most 11.7 % on one site.
  The hail EAL grows with the count.
- **Limits:** 28 sites, whose labels are still being checked and were partly
  drawn with a model's help; whole tiles without boundary clip and roof mask;
  current state orthophotos only. The shipped value is unchanged.

## Open decision outside the model

The stock range of the hail EAL does not read the user's review of an image
(documented in stock-over-time.md). An image excluded as "building site" can
therefore still set the lower end of the range.
