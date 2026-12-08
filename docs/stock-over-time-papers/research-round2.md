# Research expert, round 2

Marks as before: [M] measured in round 1, [I] inference, [K] textbook.

## 1. Answers

**UI: month-of-year view, trend line.** Month-of-year is not sound: state flights cluster in spring and satellite scenes fall elsewhere, so month is confounded with source and year. [I, consistent with M] Keep the quarter in the tooltip only. No fitted line; the thin joining line is fine. A direction word (Theil–Sen) only from 8 comparable images over 5 years.

**UI: comparability.** Three classes, not a score (a score implies a calibration we lack): _comparable_ (orthophoto, ≤ 0.25 m, full tiles, roof mask), _coarse_ (0.26–0.31 m), _shown only_ (coarser, undated, partial).

**Underwriter: real capture days.** Satellite scenes carry real days (2018-07-03, 2024-10-05). Orthophoto dates are often nominal: first of a month, and one Saxon flight dated both 2018-01-15 and 2018-06-15. [M] So weekday and "in season" are unreliable for exactly the images we can count. Share of sites with three in-season images: unknown; of my two sites, one might, one cannot. [M]

**Underwriter: other archives.** Yes: NRW and Bavaria verified, open licences.

**Canopies and hail nets.** No signal from the stock series. The November prototype was unreliable; height data stays the open route. Out of scope.

**Engineer.** Accuracy at 0.3–0.5 m is known only from degraded orthophotos (−3 % to −23 %), not real scenes. No labelled multi-date set exists. Phase correlation is plausible on ground texture, unproven off-nadir: roof pixels must be masked out and it belongs in the validation. Long-term storage of Esri-derived boxes: not settled by the terms I could read; owner's decision.

## 2. Changes and disagreements

- **Evidence grades (underwriter §2).** Accept the grades for _typical stock_. For a peak, the wording must stay "lower bound": the chance that n independent images all miss the fullest 10 % of days is 73 % at n = 3 and 53 % at n = 6. [K] Two corrections: images count only if their capture dates are different flights, and the in-season conditions are dropped, because orthophoto dates cannot carry them.
- **Robust peak.** I withdraw my "narrow sweep band" rule for the underwriter's "confirmed by a second image within 20 %": simpler, and 20 % sits well above detector noise (MAE about 8 vehicles per site). I disagree with "second highest" as the fallback: at n = 3–5 it is near the 60th–75th percentile and understates a PML figure. Unconfirmed → show "highest observed, single observation", no robust peak.
- **Median drives the EAL from four comparable images**: supported; the median is the one robust figure here.
- **Satellite scenes.** Changed: count all of them, since stored candidates make it cheap and they are the newest images, but as a separate marker, outside median, peak and trend. _Coarse_ may join the statistics only after validation.
- **Engineer's store.** Enough for the band, the boundary buffer and the grid, because off-lot candidates are kept. Two additions: fix the reference image (newest orthophoto) and store a 1 m/px grey thumbnail per scene, so registration and pixel de-duplication can be redone without refetching. I accept the 5 m grid over my 2.5 m; it tolerates residual shift.
- **Missing in the engineer's stages**: state archives as a scene source.

**Validation before any figure is trusted.** 12 sites × 3 images: the labelled state orthophoto, one Wayback orthophoto of another year, one satellite scene. That is 24 new on-lot labellings, pre-filled by the detector. Measure per class: bias, MAE, sites within 20 %, whether the ±0.10 band holds the truth, and the registration offset against two hand-picked landmarks. Free extra: the same flight published twice (seen in Cologne and Leipzig [M]) must give the same count. A class enters the statistics at |bias| ≤ 10 % and 80 % of sites within 20 %.

## 3. Ranking

1. Stage 0 plus lifted caps, de-duplication by capture date and provider, comparable-only min/max.
2. Stored candidates, derived counts.
3. State archives for NRW and Bavaria: the largest gain in comparable images.
4. The validation set.
5. Confirmation-rule peak and grades.
6. Boundary buffer by stated accuracy; phase correlation later.
7. Occupancy grid, orthophotos only.

Drop: month-of-year view, appeared/disappeared matching, test-time augmentation, the 90 % quantile, my per-resolution bias correction (degraded orthophotos are not satellite scenes), canopy detection, and the 500-site Wayback queue until Esri's terms are settled.
