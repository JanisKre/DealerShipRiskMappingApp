# Underwriter, round 2

## 1. Answers

- **Which figure (UI, research, engineer).** Median of comparable images for
  the typical stock and the EAL range. For the peak: the highest count among
  comparable images, shown with date and n, plus a robust peak (second highest
  comparable count). Percentiles only from 10 comparable images, as research
  says; below that they are the maximum under another name.
- **Which "maximum" (engineer).** Max over comparable images. Raw max is shown
  as a dot, not as a figure. Peak slot occupancy is a separate figure
  ("area ever used"), not a stock count.
- **May a scan change the risk basis by itself? (UI)** No. A scan adds
  evidence. The EAL point value, exposure and portfolio sums move only by an
  explicit, confirmed step with undo, and the file note records who and when.
- **Should it change the EAL or stay a range? (engineer, research)** Stays a
  range beside the point EAL in this project. Median-driven EAL is a later
  model change with a methodology note and a `RISK_MODEL_VERSION` bump.
  Footprint capacity never enters the EAL.
- **Excluding uncertain images (UI).** Excluded from max and median by default.
  The `Switch` to include them is acceptable if the figure is then labelled
  "including non-comparable images".
- **Manual corrections (engineer).** A correction applies to that image only.
  The present `scaledToManual` factor may stay for the EAL range, but only
  across images of the same resolution class.
- **How far back; user exclusion (UI).** Default view: all. Statistics: the
  user sets "relevant from" (change of owner, rebuild) and may exclude single
  images with a reason; both appear in the export.
- **Is a flight-year date enough? (research)** For trend and peak, yes, marked
  "year only". For anything seasonal, no.
- **Backups (engineer).** Scan records and reviews belong in backups: they are
  file evidence.

## 2. Changes and disagreements

- **Evidence grades (research §1).** My round-1 grades are unreachable with
  two to five gated dates per site. I drop the season criteria and grade on
  comparable images only: fewer than 3 = "not enough evidence for a peak";
  3–7 = indicative; 8 or more over 5 years = supported, which is also
  research's trend threshold. State orthophoto archives count as full
  evidence and are my preferred second source. Scenes of 0.25–0.31 m: a
  "coarse" class, shown, usable for the peak only as "at least" (they
  undercount), not in the median. 0.4–0.5 m: view only.
- **Seasonality (research §3).** Accepted. I withdraw the hail-season median
  and the month-of-year view (UI §3.2 "by month": drop). Month stays a label.
- **Bias correction (research §2.3).** Disagree with any corrected count
  entering a figure. Show it as a second value only.
- **Esri terms.** I will not put counts in a file note on unclear licence
  terms. Owner decision or Esri's written answer before any export of
  Wayback-derived counts; state archives first where they exist.
- **Image series separate from the risk count (UI §3, engineer §3).** Agreed in
  full; "count this image" without confirmation is right because it changes
  nothing I rely on.
- **Occupancy grid (research §4, engineer).** Nice to have, orthophotos only.
  Useful to me as plausibility ("area ever used fits about 240 cars, declared
  150") and to separate display rows from customer parking. Not a capacity
  statement.
- **Engineer stage 0** (comparable-only min/max, no silent loss of the range on
  a boundary save, model stamp) is my first priority, before any new chart.

## 3. Final list

**Must:** all images discovered, "n found, m comparable, k excluded" with
reasons; partial, resumable scan; comparable-only median and peak; peak image
openable with its boxes; per-image record (capture date or year, source,
resolution class, model, threshold band, flags, review); stale marking after
model or boundary change; explicit basis change; export page; licence decision.
**Nice:** state archives, co-registration, trend wording from 8 images over
5 years, occupancy grid, portfolio ranking peak ÷ declared.
**Not needed:** month-of-year chart, slot model, turnover rate, silent bias
correction, percentiles below 10 images.

**Wording rules**

- Never "maximum stock". Always "highest count on n comparable images
  (date)". With coarse images: "at least".
- "Typical stock" only as "median of n images, years a–b".
- Trend: "rising / falling / no clear direction", never a rate.
- Qualification on every figure and export: "Counts of vehicles visible in the
  open on dated aerial images. A screening estimate: no stock audit, no proof
  of a declaration, no statement on stock between image dates, not an
  engineering, legal or insurance decision."
