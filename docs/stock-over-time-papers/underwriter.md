# Underwriter position: vehicle stock over time

Role: motor-trade / property underwriter, open-lot stock against hail.
Paths are relative to the repository root; code paths are under `desktop-app/src/`.

## 1. What I want answered

1. **Peak open-air stock versus what was declared.** Is the declared stock or
   maximum indemnity (`productLimitEur`) plausible against the fullest image?
2. **Typical stock** for the expected loss, and how far the analysed image is
   from it.
3. **Hail-season stock.** April–September counts matter; a January image says
   little about July (convertibles, campers, spring registration peaks).
4. **Trend.** Growing, shrinking, rebuilt, lot extended, overflow field added.
5. **Open versus protected.** Share under roofs, canopies, hail nets, in parking
   decks.
6. **Where the cars stand.** Front display, rear storage, a compound across the
   road: which parts fill up at the peak.
7. **Accumulation.** Sum of peak stock of sites within one storm footprint, not
   only per site.

## 2. Which figure drives what

- **Expected loss: typical stock.** Use the median of comparable images,
  preferably hail-season ones. Today the point EAL uses the single current
  count and the median appears only in the range
  (`docs/risk-model.md` "Stock range"). I accept that as long as the
  "snapshot not typical" flag stays; I would rather have the median drive the
  EAL once at least four comparable images exist.
- **PML / limit adequacy: peak.** Not the raw maximum. Report two figures:
  the _highest observed_ (with its date) and a _robust peak_ (second highest,
  or highest confirmed by a second image within about 20 %). A single extreme
  image is shown and flagged "single observation, review the image", never
  silently dropped and never silently used.
- **Trustworthiness, proposed grades:**
  - _Insufficient_: fewer than 3 comparable images, or none in hail season, or
    all within 12 months. Tool says "not enough evidence for a peak", shows
    counts only.
  - _Indicative_: 3–5 images over at least 3 years, at least one in season.
  - _Supported_: 6 or more over at least 5 years, at least two in season,
    newest not older than 3 years.
    The present minimum of two images (`STOCK_RANGE_MIN_IMAGES`,
    `shared/vehicle-timeline.ts`) is too low for anything called a peak.
- **Eight images are not "all".** `VEHICLE_TIMELINE_MAX_DATES = 8` and the
  Wayback walk stops after eight changes. The owner asks for all images; show
  the cap ("8 of 13 counted").

## 3. What must stand beside each figure

Per image: capture date (not publication; where only publication is known, say
so and exclude from seasonality), weekday, source and Wayback version,
resolution, zoom, tile coverage, roof mask applied, detector model and
threshold, machine count, manual correction with who/when, and
excluded-with-reason. Per summary figure: number of images, span, season mix,
and which image is the peak.

Already in place and good: `VehicleTimelineCount` stores `capturedAt`,
`publishedAt`, `resolutionM`, `roofMask`, `tileCoverage`, `zoom`; the image
history marks non-comparable counts and gives reasons for "not counted"
(`ImageryHistorySection.tsx`, `docs/imagery-sources.md`).

Missing:

- A **count uncertainty** per image. The resolution study in
  `docs/imagery-sources.md` gives count error by resolution; attach an interval.
- **Manual correction per archived image.** Only the analysed image has
  `manualVehicleCount`; archived counts are scaled by one factor
  (`stockRangeVehicles`). That factor is not valid across resolutions.
- **Manual exclusion** of an image with a reason (construction, wrong lot,
  cloud, event).
- Min and max currently include counts marked non-comparable (no roof mask,
  partial tiles, coarser zoom): `summarizeVehicleTimeline` takes every count.
  A peak from an unmasked image is roof cars. These must not set the peak.

## 4. Pitfalls to surface, not hide

- Sundays and holidays empty the staff and customer parking but not the stock:
  show the weekday.
- Seasonal stock; delivery compounds and off-site storage outside the outline.
- Customer, staff and workshop cars counted as stock; neighbours' cars inside
  the outline; street parking.
- Construction phases and rebuilt sites read as stock variation
  (the doc admits this).
- **Today's outline on old images.** A lot extended in 2023 gives low counts
  before; a sold part gives cars that were never theirs. Flag images older
  than the last visible layout change; ideally allow an outline per period.
- Satellite versus orthophoto: a jump in count at a source change is the
  sensor, not the dealer.
- Year buckets (`bucketVehicleCounts`) hide season. Offer a view by month of
  year.

## 5. Export and portfolio

- Per site: one page with chart, peak image thumbnail with boxes, the table
  from section 3, evidence grade, declared figure and ratio, qualification text.
- Portfolio: ranking by robust peak ÷ declared (stock value = count × value per
  vehicle versus declared value / limit), by trend, by evidence grade; filter
  "peak exceeds declaration by more than 25 %"; accumulation of peak stock per
  radius. The dashboard "Stock over time" index and the as-if history
  (`shared/as-if-history.ts`, today's stock applied to past days) should say
  which stock figure they use.

## 6. What the tool must not claim

- Not a stock audit, not proof of under-declaration, not a sum insured.
- A maximum of a handful of images is a lower bound of the true peak, never
  "the maximum".
- Counts are open-air vehicles seen from above: no ownership, no value, no
  distinction between stock and customer cars.
- No statement on stock between image dates. λ/p/S remain placeholders.
- Keep the wording of `docs/risk-model.md` "Limitations" on every export.

## Open questions

- **Detection/architecture:** Can more than eight images be listed and counted?
  Are boxes per archived image stored (needed for "where" and for review)? Can
  a count interval per image be derived? Canopies and hail nets: any signal at
  all?
- **Research:** How often do Wayback capture dates carry a real day, not a
  mosaic date? Share of German sites with at least three in-season images?
  Other dated archives (state orthophoto time series)?
- **UI:** How to show evidence grade, excluded images and the peak image in the
  existing panels without new building blocks?
- **Owner:** Is there a declared vehicle count, or only declared value? Which
  figure should rank sites?
