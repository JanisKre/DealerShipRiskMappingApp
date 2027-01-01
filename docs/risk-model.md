# Risk model and evidence

The application now keeps the calculation pipeline explicit:

```text
Hazard provider → exposure → vulnerability/loss → portfolio aggregation
```

The orchestration entry point is
`desktop-app/src/main/services/analysis/risk.service.ts`. The model layers are in
`desktop-app/src/main/services/analysis/risk/`:

- `hazard-models.ts` maps the hail indicator to a 0–100 hail score.
- `exposure.ts` estimates vehicle value and site capacity.
- `financial-loss.ts` calculates the hail EAL (see below).
- `evidence.ts` attaches provenance, confidence, fallbacks, and limitations.

Every new risk result includes a model version, overall confidence, source
evidence, and limitations.

## Hail engine (December 2026)

The hail engine replaces the placeholders of the hail EAL with
location-specific values and adds a storm-based accumulation. It is the
runtime part of a model built in Noah Volz's master's thesis (MBS), ported
from Python to TypeScript; both implementations give the same numbers
(see Tests).

**What it delivers**

- **λ_z per location**: expected damaging hail events per year at the lot,
  by class S, M, L and in total. λ depends on the lot size: the more cars
  stand in the open, the more often at least one is hit.
- **p_S, p_M, p_L per location**: the shares of the classes among the
  location's events (p_k = λ_k / λ).
- **S per class**: the loss per vehicle and event, averaged over all vehicles
  on the lot, from the model's manifest. A model may let it depend on the lot
  size (`severity_lot_size`, see Method).
- **N is always the app's own count** (`hailVehicleBasis`): a reviewed count,
  otherwise the detected vehicles. The number of vehicles reported in an
  import (`declaredVehicles`) and the declared value never enter N, neither in
  the EAL nor in the accumulation.
- **Storm-based accumulation** of the existing business (`insured: true`):
  loss levels of the portfolio and clusters of locations that the same
  storms hit.
- **Candidate assessment** for new business (`insured: false`), each
  candidate on its own against the existing business.

The hail engine works only with an installed hail model. Without one nothing
changes; the risk model version stays `screening-0.6.0`, because no stored
result changes.

### Two definitions of λ and S

|                                        | λ                                            | S                                                                                |
| -------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------- |
| Postcode loss table, zones, parameters | damaging hits per **vehicle** and year       | loss per **damaged** vehicle                                                     |
| Hail model                             | damaging hail events per year at the **lot** | loss per vehicle on the lot, **averaged over all** vehicles, also undamaged ones |

Both give a hail EAL as `N × λ × Σ p_k·S_k`, but their parts must never be
combined: the model's λ with the severities of the parameters would count
every vehicle on the lot as damaged. `computeEalBreakdown`
(`risk/financial-loss.ts`) therefore takes λ, p and S together from one
source, and the net view (`siteNetHail`) uses the classes stored with the
result (`hailDetail.hailModel`).

For every location in Germany an installed model sets the hail EAL in euros.
It comes before a licensed provider, an edited zone value and the postcode
loss table: installing a model is a deliberate step, and its λ, p and S belong
to one calibration (decided 23 December 2026, knowing that the open-data model
is probably too low for dealers, see its limits). The parameters page says so
while a model is installed.

The model holds for Germany only, while its grid is a rectangle that also
covers parts of the neighbouring countries. It is therefore used only where a
location is known to be in Germany (`knownInGermany`, `shared/german-site.ts`):
it has a hail zone, or its postcode is in the loss table. Everywhere else
`resolveHailFrequency` decides as without a model, and the location is left
out of the storm-based accumulation; the tile says how many are. Two limits:

- A location with coordinates only gets its postcode from the postcode
  outlines, which the app has once the hail zone layer was opened. Analysed
  before that, it counts as not known to be in Germany until it is analysed
  again.
- A foreign five-digit postcode that also exists in Germany passes when the
  address does not name the country, as it does for the hail zone itself.

`hailDetail.hailModelVersion` records which model was installed at the time,
also for a location outside its area. The dashboard offers a recalculation
when it differs from the installed one, so installing, replacing or removing a
model never leaves older results unnoticed. It does not ask while an installed
model cannot be used (a damaged file). The result carries the model as evidence ("Hail
model") and its own limitation instead of the calibration status of the
parameters; reports, exports, the assumption check and the assistant say so.
The confidence cap of 0.6 stays for these results, also when the parameters
are marked as calibrated.

### In the app

- Dashboard tile "Hail accumulation (storm model)": installs the model,
  simulates the existing business (`insured: true`) and assesses the new
  business one location at a time. As everywhere, a location not marked as
  existing is new business and declined locations do not count. At most 100
  locations of new business are assessed, highest hail EAL first.
- The tile always covers the whole portfolio, whatever the filter shows.
- The accumulations by distance stay as they are and serve as the comparison;
  capacity, filters and the map layer still use them.

### Model files and installation

The model is a folder (format `hail-model`):

| File                    | Content                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| `manifest.json`         | parameters, provenance, grid, seeds, SHA-256 of every file                                         |
| `cells.f32`             | per 2 km cell (EPSG:3035): expected storms per season with the cell in class S, M, L; hazard index |
| `templates.i8.gz`       | hazard bin 0–6 of each historic 72 h storm footprint (gzip)                                        |
| `storm_*.{u16,i16,f64}` | per simulated storm: template, shift in cells, season, storm factor Z                              |
| `season_S.f64`          | season factor per simulated season                                                                 |
| `storm_weight.f32`      | relative size of each storm (only models with `outside_storms`)                                    |

Model files are **never committed** and not shipped with the app: a model can
be calibrated on confidential claims. The model for public use is the
[open-data hail model](#open-data-hail-model); like the detection model it is
meant to be published as a release asset (tag `model-hail-open-1`), not in
the repository. "Install hail model…" on the dashboard tile asks for
the folder, checks every file against its SHA-256 (also after copying) and
replaces `userData/hail-model`. The decompressed templates are limited to
the size the manifest declares. A file that fails its checksum is rejected;
the tile then shows the error.

The tile's menu replaces the model with another folder or removes it. The new
model is checked before the old one is touched, and the old one stays when the
swap fails. The engine process ends first; each process has its own list of
requests, so one that ends late cannot fail the requests of the next. A
simulation thread that crashes fails the calculation it worked for, and the
next one gets a new thread. Replacing
the model with a different one, or removing it, also deletes the results per
site in `userData/hail-model-cache`. After a removal the app's own values
apply again, once the locations are recalculated.

### Method

**Hazard.** Historic 72 h storm footprints (2018–24) from KONRAD3D radar
cells, graded into bins 1–6 by the probability of hail ≥ 2 cm. Classes: S =
bins 1–4, M = bin 5, L = bin 6. The simulated storms replay them over many
seasons: a template, shifted by a Gaussian offset, a season factor S and a
storm factor Z (both Gamma). Counts and parameters are in the manifest.

**Event at a lot.** In a storm the lot is damaged with probability `1 −
exp(−rate_class × S × Z × U × g)`: rate per site and storm by class, the local
hail field U (log-Gaussian, exponential covariance, random Fourier features),
the lot-size factor g (0 cars, 1–10, 11–50, > 50; unknown: pooled for a new
site, calibrated for a portfolio site). Events outside every footprint are
added as class S, scaled with the hazard index. A damaged lot costs `min(max
payout, max(0, N × S_class − deductible))`; the max payout is the product
limit; defaults for a missing value are in the manifest.

**Loss per vehicle and lot size** (format version 2). One hailstorm rarely
damages every vehicle of a large lot, so the average loss per vehicle can fall
with the number of vehicles. The manifest may hold `severity_lot_size`:
`S_class(N) = S_class × (N / reference_vehicles) ^ exponent`, with N limited to
`min_vehicles`…`max_vehicles`. The EAL, the accumulation and the range over
archived counts use it (`severityForLot`); the net view uses the values stored
with the result. Models of format version 1 keep one S for every lot. A
version of the app that only knows format 1 refuses a format 2 model.

**Scatter of the loss** (format version 3, `shared/hail-engine/loss.ts`). Most
hits cost far less than the mean, a few many times as much. `loss_scatter`
holds factors W with their probabilities (mean 1). Each hit draws its own W,
and a damaged lot costs `min(max payout, max(0, N × S_class(N) × W −
deductible))`. In this format S_class holds **before** deductible and maximum
payout.

- _EAL._ The app needs the mean over W, not one draw. Gross is `λ × Σ p_k ×
E[min(L, N·S_k·W)]`, net is `λ × Σ p_k × E[min(L, max(0, N·S_k·W − D))]`, both
  as exact sums over the factors (`limitedSeverity`). The result stores the
  loss per vehicle for both, with D and L.
- _Limit in the gross EAL._ L is the site's maximum indemnity, or the model's
  default where none is entered. Without a limit the few largest factors
  would extrapolate the loss of large lots far beyond the claims a model can
  be fitted on. For the same reason a missing maximum payout of existing
  business is this default in the accumulation, and not "no limit" as in
  formats 1 and 2.
- _Changed terms._ The EAL now depends on D and L. Changing one of them scores
  the site again; a result for other terms (after an import, or when the
  scoring failed) counts as outdated and the dashboard offers a
  recalculation.

**Hits outside the footprints** (format version 3, `outside_storms`). A share
of them belongs to the hailstorms of the season: the storm is drawn in
proportion to `storm_weight.f32` and the loss counts for that storm. The rest
stay single events of the season. This changes storm losses, not λ or the
EAL.

**λ lookup** (main process, `shared/hail-engine/frequency.ts`):
`λ_class(cell, lot) = f_class(lot) × storms per season with the cell in the
class`, with `f(x) = E[1 − exp(−x·S·Z·U)]` tabulated in the manifest. No
simulation is needed for the EAL.

**Accumulation** (engine worker, `shared/hail-engine/portfolio.ts`):

- Storm loss = sum over the portfolio sites a storm damages. Per season the
  largest storm counts (OEP), and the season total (AEP).
- Tail loss = the mean largest-storm loss over the worst 5 % of seasons.
- Clusters: sites that the same storms put in the damaging zone (bins 5–6),
  within 60 km. Co-exposure `C = n_ij / max(n_i, n_j)`, complete linkage,
  cut at 0.5 (an exact port of SciPy's algorithm).
- Class of a cluster: its tail loss relative to the portfolio's (low < 1 %,
  mid 1–5 %, high ≥ 5 %).
- A candidate joins the existing cluster where all members have `C ≥ 0.5`
  with it (the highest mean `C`), or forms its own.
- The effect of a candidate on the portfolio is the change of the tail loss.
  The 1-in-200 loss is not used for this: in a small portfolio it is a step
  function of whole-lot losses and often does not move at all.
- Traffic light: hazard flag (hazard index ≥ 2) and accumulation flag (the
  cluster is high afterwards); red = both, amber = one, green = none.

### Determinism and running time

The random draws are stateless hashes of (seed, storm, site id), so a site's
result depends only on itself. Python and TypeScript draw the same numbers:
32-bit Murmur3 finaliser, FNV-1a site id, positions in whole millimetres of
EPSG:3035. Without the rounding, PROJ and the TypeScript projection differ
by up to ~10 nm, which the field's centimetre-scale features would carry
into the 9th digit of λ.

The simulation costs roughly 0.2 s per site (the field is evaluated for every
storm that reaches the site). The engine runs in a utilityProcess
(`main/workers/hail-engine.worker.ts`) with a pool of threads
(`hail-sim.thread.ts`) sharing the model in shared memory. Per-site results
are kept in memory and in `userData/hail-model-cache/<model>/` (they depend
on the id, position and lot-size class, not on N, deductible or payout). The
first run over a large book therefore takes minutes and later runs only
simulate new or moved sites.

### Code

- `shared/hail-engine/`: projection, hash draws, model format, λ lookup,
  simulation, clusters, portfolio, cache format, IPC contract.
- `main/services/hail/hail-model/load.ts`: reading and verifying a model
  folder.
- `main/services/hail/hail-model/hail-model.service.ts`: install, status, λ
  lookup for the EAL, engine client.
- IPC: `hailModel:status`, `hailModel:install`, `hailModel:remove`,
  `hailModel:portfolio`, `hailModel:assess`; progress over `hailModel:progress`.
- Renderer: `HailEnginePanel.tsx` (dashboard tile "Hail accumulation (storm
  model)"), `HailSections.tsx` (λ and shares in the EAL detail).

### Tests

- `shared/hail-engine/parity.test.ts`: parity with the Python engine on a
  **synthetic** fixture model (invented storms; parameters unrelated to the
  calibrated model), with duplicates, cell-edge positions and unknown car
  counts:
  - site preparation, λ lookup and the simulated events storm by storm;
  - return levels, clusters and their classes;
  - every candidate assessment field.
- `site-cache.test.ts`: the cache format round-trips exactly.
- `frequency.test.ts`: the loss per vehicle by lot size, and models without it.
- `loss.test.ts`: the scatter follows its probabilities and keeps the mean;
  the limited gross and net loss equal the Python reference and the mean of
  simulated losses; hits outside the footprints go to storms of their season
  by weight; the rules of format 3; formats 1 and 2 without any of it.
- `renderer/src/lib/hailEngine.test.ts`: vehicles reported in the import never
  reach the engine.
- `e2e/hail-engine.spec.ts`: model in the profile, engine process, threads,
  disk cache across a restart, IPC; a corrupted file is rejected; the tile;
  installing a model, the recalculation it asks for and the resulting EAL;
  replacing and removing it.
- `hail-model.service.test.ts`: replacing and removing the model, its cache,
  and requests while the engine process changes.
- `risk/financial-loss.test.ts`, `shared/risk-math.net.test.ts`: λ, p and S
  come from one source, gross and net.
- Local only, with the real model (environment variables, nothing
  committed):
  - `main/services/hail/hail-model/real-model.test.ts` (λ and losses within 1e-9, identical events);
  - the E7 part of the e2e test (full book, assessment time per candidate).
- The λ table was checked against the simulation in the thesis (not part of
  this repository).

### Data sources and limitations

- Storm footprints: DWD KONRAD3D (CC BY 4.0), seven seasons 2018–24. The
  record is short; regional differences carry sampling error.
- Rates, lot-size factors, field and severities depend on the installed
  model. For the open-data model they are listed below; a model calibrated on
  own claims keeps its values in its files only.
- No trend: the model represents 2018–24 and the price level named in its
  manifest.
- Classes are relative to the portfolio, not absolute EUR limits.
- Unknown car counts: a site gets the lot factor its model gives for a missing
  count (`missing` for a new site, `unknown_book` for a portfolio site). Both
  give events but no loss (N = 0).
- Classes in a small portfolio: they compare a cluster with the portfolio that
  is loaded. With a few dozen locations most clusters exceed 5 % and count as
  high; the classes then say little.
- The EAL lookup treats every location as a new site (pooled factor for an
  unknown count). The accumulation uses the portfolio factor for existing
  business.
- A model estimate, not a pricing or underwriting decision.

### Open-data hail model

`hail-engine-open-1.0` is a model for the hail engine built only from public
data, so it can be published with this repository. No insurer data, no
licensed hazard data and no value from this app's postcode tables went into
its numbers.

| Source                                                                                | Licence                    | Used for                                                        |
| ------------------------------------------------------------------------------------- | -------------------------- | --------------------------------------------------------------- |
| DWD KONRAD3D ([doi:10.5281/zenodo.18087045](https://doi.org/10.5281/zenodo.18087045)) | CC BY 4.0                  | storm footprints, seasons 2018–24                               |
| DWD WarnWetter user reports ([opendata.dwd.de](https://opendata.dwd.de))              | CC BY 4.0                  | hail probability per radar cell, hit rates, storm factor, field |
| GDV, Datenservice zum Naturgefahrenreport 2024 (published statistics)                 | cited figures              | national level, loss per car, year-to-year spread; map as test  |
| OpenStreetMap addresses (© OpenStreetMap contributors)                                | ODbL, only used as weights | where cars and people are                                       |
| GeoNames postcode centroids                                                           | CC BY 4.0                  | area of Germany, regions                                        |

**Parameters**

| Parameter                               | Value                                                       | Derivation                                                                                                                                                           |
| --------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Footprint                               | cell outline at half, its inner quarter at full probability | predicts reports of left-out seasons better than the plain outline (log-likelihood +872, 95 % 677 to 1,089)                                                          |
| Storms                                  | 317 footprints of 72 h, 45.3 per season, 10,000 seasons     | every 72 h block with a probability of hail ≥ 2 cm of at least 5 % somewhere in Germany; number per season Poisson                                                   |
| Shift of a storm                        | 20 km (standard deviation per axis)                         | best of 10, 20 and 40 km on reports of left-out seasons                                                                                                              |
| Hit rate per storm, S / M / L           | 0.00074 / 0.0101 / 0.0274                                   | ratios from 7,291 reports of hail ≥ 2 cm (April 2021 to June 2025, one per 100 m and day) per address; level from the national frequency below                       |
| Events outside footprints               | 7.4 % of all, evenly spread                                 | share of the reports outside every footprint                                                                                                                         |
| Local field                             | σ² 0.88, range 6.3 km                                       | how much closer reports of one day lie than the footprints explain                                                                                                   |
| Storm factor Z                          | Gamma, shape 4.8                                            | reports per storm against the expected number, each season scaled to its own total because the use of the app grew                                                   |
| Season factor S                         | Gamma, shape 7.3                                            | the national total varies from year to year as much as GDV's claim frequency 1984–2023 (coefficient of variation 0.49)                                               |
| National frequency                      | 5.2 damaged cars per 1,000 and year                         | GDV mean 2018–23 for storm, hail and lightning (6.07 ‰) × 86 % of the yearly amount in April to September, read from GDV's monthly chart                             |
| Loss per damaged car                    | €3,448 (prices of 2023)                                     | GDV mean cost per insured car ÷ mean frequency, 2018–23                                                                                                              |
| Share of cars damaged when a lot is hit | 0.5, **assumption**                                         | no public figure. λ is the national frequency ÷ 0.5 and S = €1,724 (0.5 × €3,448) in every class, so this share does not change the gross EAL, only the accumulation |
| Lot-size factor                         | 1 for every size, **assumption**                            | no public figure                                                                                                                                                     |
| Missing deductible / maximum indemnity  | none                                                        | as in the net view                                                                                                                                                   |

**Checks** (rules fixed before the results):

| Check                                                                                                        | Result                                                  |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| Hit rates rise from S to L on the reports of 2023 alone, which did not train the hail probability            | 283 / 4,119 / 11,559 times the rate outside: passed     |
| The hazard map predicts where the reports of a left-out season lie, better than an even spread per address   | log-likelihood +536 (95 % 276 to 811): passed           |
| Independent: hazard index against GDV's map of regional claim frequency 1984–2023 (p. 14), used nowhere else | Spearman 0.63 (95 % 0.51 to 0.72; required 0.5): passed |
| Season exceeded once in 40 years ÷ mean, against GDV's largest of 40 years                                   | 2.21 against 2.43: passed                               |
| λ table against the simulation, 400 postcodes                                                                | total +0.07 %, correlation 0.9997: passed               |
| TypeScript against Python, 300 postcodes                                                                     | λ within 1e-9, all 33,666 events identical: passed      |

**Limits, beyond those above**

- The level is that of the average insured private car. Cars on a dealer's lot
  always stand in the open, so λ and the EAL are probably **too low** for
  dealers. Use the model to compare locations and to show the method, not for
  amounts.
- GDV's figures include wind and lightning. April to September is an
  approximation of hail, based on amounts instead of claim counts, and after
  the deductible of private policies.
- Reports come from people with the app, more often in towns and by day, and
  DWD filters them by radar. This lowers the share outside footprints.
- The footprint grading was first chosen in the thesis with other data; the
  public reports confirm it. The loss per car is the same in every class, so
  the class shares p carry no information about the amount.

## Parameter set of a result (December 2026)

A risk result also carries `parametersId`, a fingerprint of the parameters
it was computed with (`desktop-app/src/shared/risk-parameters-id.ts`). It is
a short, versioned hash (`p1-…`, djb2) over the parameters the site score
reads, as they applied to that site: vehicle values (the site's own vehicle
value included), m² per vehicle, λ per hail zone, p and S per severity
class, and the calibration status, source and date. Parameters the score
does not read (accumulation radius, PML fractions, alert and boundary
settings) are not part of it; a unit test checks that changing any of them
leaves the score unchanged.

The id is a bookkeeping aid, not part of the methodology: the EAL formula
and all figures are unchanged. It is used to keep a portfolio from mixing
two parameter sets without a sign of it:

- A rescore after a parameter change that fails for some sites (or as a
  whole) reports how many keep the old parameters' risk; the dashboard and
  the parameters page show a notice with "Recalculate" while any result's
  id differs from the parameters in force.
- A site that was being analysed when the parameters changed comes back
  scored with the parameters it started with; it is scored again with the
  ones in force before it is kept.
- A value edit, manual count or recount writes its risk only while the
  inputs it was computed from, and the parameters, are still the stored
  ones; otherwise it is computed again on the newest inputs.
- An export waits for a running parameter rescore (up to 30 s) and refuses
  otherwise, so a report never pairs new parameters with old EALs.

Limitation: results stored before the id existed have none. Their
parameter set is unknown, and they are not reported as stale on that
ground alone; the next parameter change or recalculation gives them one.
Excel and CSV print the id per row and whether it matches the parameters in
force; the methodology block warns when results of other or unknown
parameters are in the report (`parameterSetLines` in
`main/services/io/contract-content.ts`). A site with its own value per
vehicle has an id of its own, so differing ids alone are no warning.

## Net view, declared value and calibration status (December 2026)

A review of the underwriting view found four gaps: the EAL and the loss
scenario were gross only, the declared sum insured disappeared once the
model counted vehicles, the placeholder notice and its confidence cap stayed
after own values were entered, and the hail zones were shown as a "postcode
table" as if they were an official one. Defaults and results for a
portfolio without contract terms are unchanged.

### Net view

The site detail, the Excel export (columns "Hagel-EAL netto",
"Schadenszenario brutto/netto") and the PDF (net below the gross EAL) show
the figures net of the site's deductible D and maximum indemnity L
(`siteNetHail`, `netEventLossEur` in `shared/risk-math.ts`):

```text
net loss of one event = min(max(gross − D, 0), L)
net EAL ≈ λ × Σ_k w_k × min(max(N·S_k − D, 0), L)      w_k = p_k / Σ p
net scenario = min(max(exposure × scenarioDamageMedium − D, 0), L)
```

The terms are applied to each severity class, not to the mean loss: a
deductible takes a larger share of small events than of large ones, and
min/max of a mean is not the mean of min/max. Without D and L, net equals
gross. A cluster's net scenario (`natCatKpiNetEur`) sums each member's net
scenario with its own terms.

A result of a hail model with a scatter of the loss (format version 3) already
holds the mean loss after D and L; the net EAL then uses it instead of the
three class means, and the first point below does not apply. The loss scenario
is unchanged.

**Why the net EAL is an approximation.** The EAL is an annual frequency ×
a mean loss per class. It has no distribution of event losses, so:

- each class stands for a spread of losses; the terms cut that spread,
  which three class means cannot show (the net loss is convex around D and
  concave around L, so the net EAL tends to be understated where event
  losses near D are common and overstated where losses near L are);
- D and L are taken per event and per site. A deductible per vehicle, an
  annual aggregate limit or a portfolio-wide limit are not modelled; with
  λ below 0.02 a year, more than one event in a year is rare, so the
  per-event limit is close to an annual one;
- N is the counted stock on the analysed image (see "Stock range");
- since screening-0.6.0, λ is a rate per vehicle. The net view assumes that
  an event damages all N vehicles, at the frequency λ. Events that damage
  only part of the lot are more frequent and smaller for the same gross EAL:
  the deductible then takes off more (the net EAL shown is too high) and the
  maximum indemnity less (too low).

The net figures are screening figures in support of underwriting, not a
pricing, reinsurance or claims calculation. Fixtures:
`shared/risk-math.net.test.ts` (a site with N = 100, λ = 0.1, D = 50,000 €,
L = 500,000 €: gross EAL 20,800 €, net 14,300 €; scenario 375,000 € gross,
325,000 € net; p and S of the older defaults, as round numbers) and `main/services/io/export-content.test.ts`.

### Declared value and vehicle value

- **Declared value in the contract tab.** The sum insured is shown and
  editable next to the maximum indemnity and the deductible; a change
  rescores the site.
- **Counted against declared** (`declaredVsCounted`): with a count (manual
  or by the model) and a declared value, the tab shows both, the difference
  and the gap as a share of the declared value (|counted − declared| ÷
  declared, `differenceShare`; not the counted share). More than 10 % above the declared value is worded as a
  hint of possible under-insurance, more than 10 % below as a declared value
  above the counted stock, within ±10 % as matching. The 10 % band
  (`DECLARED_VALUE_TOLERANCE`) is a screening tolerance for an average
  vehicle value and an image count, not an underwriting threshold, and the
  UI says the hint is no finding of under- or over-insurance.
- **Vehicle value per site** (`vehicleValueEur`): optional; replaces the
  portfolio's vehicle value for this site (`siteRiskParameters`), so it
  prices the counted vehicles and caps S_k at the site's value. Every
  rescoring (analysis, parameter change, boundary edit, count review)
  passes the site's parameters through `siteRiskParameters`.
- **Provenance.** `exposureSource` is unchanged (manual, detected, declared,
  area estimate, none); the contract tab states it with the vehicle count
  and whether the vehicle value is the site's or the parameter.

### Calibration status

Each parameter set carries `hailCalibrationStatus` (placeholder, own
values, calibrated), `hailCalibrationSource` and `hailCalibrationDate`,
edited under Parameters → Hail EAL and saved with templates. The default
stays "placeholder" (shown as "Default values"): the values come from a
loss table without a documented data source.
`hailCalibration` in `shared/risk-math.ts` gives the status in force: a
stored "placeholder" with edited λ, p or S counts as "own values", because
the figures are then no longer the shipped defaults.

- **"Calibrated" is a record, not a switch.** It can only be chosen once
  the source and the date of the calibration are entered
  (`canMarkCalibrated`). Once calibrated, a change to any of λ, p or S, or
  removing the source or the date, sets the status back to "own values"
  (`withCalibrationFollowingEdit`, applied to every parameter change in the
  renderer store), so an ad-hoc edit never keeps the calibration seal and
  the lifted confidence cap. A change that brings its own status (a
  template, a reset, an undo) is taken as it is. A status stored as
  "calibrated" without a source in an older portfolio or template is not
  rewritten; it is shown as "source not stated".
- **Limitation text** of every result: the sentence on the default values, "own
  values, not calibrated against loss data (source, date)" or "parameters
  calibrated: source, date" (`hailCalibrationLimitation` in
  `risk/evidence.ts`).
- **Unchanged defaults are named.** The status covers the whole set, but
  the postcode loss table stays in force in every zone whose λ was not
  changed. With "own values" or "calibrated", `hailCalibration().defaults`
  lists the zones, shares and loss amounts that still are shipped defaults;
  the parameters notice, the EAL tile, the exports and the limitations of
  each site say so. No calculated value depends on it.
- **Confidence cap** of 0.6 (`UNCALIBRATED_CONFIDENCE_CAP`): kept for
  placeholders and own values, lifted only for calibrated values. Own
  values are a judgement, not a calibration against loss data, so they do
  not make the EAL more certain. The weakest link of the hail chain still
  bounds the confidence.
- **Shown** in the parameters notice, the site detail, the dashboard's EAL
  tile, the export method lines and the site report (read from the stored
  limitation). A change of status rescores every analysed site.

Fixtures: `shared/risk-math.net.test.ts` ("hailCalibration"),
`risk/evidence.test.ts` ("calibration status of λ, p and S").

## Weather service switch and Open-Meteo customer API (December 2026)

The Open-Meteo screening proxy is used only for sites with neither a
postcode hail zone nor a provider value. It can now be switched off, in
Settings → Data → "Wetterdienst (Open-Meteo)" or machine-wide through the
policy key `openMeteo` (`off`, `commercial-only`, `allowed`;
[admin guide](admin-guide.md#policy-file)). With a key stored in the
settings (OS keychain) the app asks Open-Meteo's commercial customer API
(`customer-historical-forecast-api.open-meteo.com`, key in `apikey`) instead
of the free, non-commercial API; the request and the method are otherwise
identical, so the proxy values do not change.

When the service is off (or the policy requires the customer API and no key
is stored), no coordinates are sent. The hail score uses the same neutral
placeholder as a failed lookup (hail probability 0.05) and the hazard
evidence says why: source "No weather service", method "no postcode hail
zone, no weather service: neutral placeholder", confidence 0.15,
`fallbackUsed: true`, the reason (policy, setting, missing key) as data
version and the limitation that the hail score is a placeholder, not an
estimate. Such a site's hail zone and EAL therefore rest on no hazard data;
treat them as missing rather than as low risk. Deterministic tests:
`weather.service.test.ts` (`resolveWeatherService`, `openMeteoUrl`,
`noWeatherServiceEvidence`). Data sources are unchanged; the result stays a
screening estimate, not an engineering, tariff or insurance decision.

## Declared value before the area estimate (screening-0.5.3)

A UI review in November 2026 imported a portfolio with a vehicle value per
site while no detection model was installed. The area fallback detector
(`stub-area-heuristic`, lot area ÷ m² per vehicle) then set the exposure,
and the declared value was ignored: a fallback circle of 72,400 m² gave
≈2,896 vehicles, 72.4 M€ instead of the declared 2.5 M€.

- **Order of the exposure sources** (`exposureSource` in
  `shared/risk-math.ts`, applied by `risk/exposure.ts`): a reviewed vehicle
  count, a count by the detection model, the value declared in the
  imported portfolio, the area estimate. A model count still beats the
  declared value: it is a count on the current image, the declared value a
  figure of unknown date.
- **Not an estimate.** Exposure from a declared value is no longer counted
  as "estimated" in the portfolio share (`estimatedExposure` in
  `shared/estimates.ts`); the site detail labels it "declared value from
  the import".
- **The hail EAL is unchanged.** N stays the counted vehicles; a declared
  value never becomes a vehicle count (screening-0.5.1).

Fixtures: `risk/exposure.test.ts` and `shared/risk-math.test.ts`
("exposureSource"). Data sources and limitations are unchanged; the
exposure stays a screening figure, not an insured value or an underwriting
decision. Results stored by `screening-0.5.2` are offered for
recalculation on the dashboard; only sites with a declared value and no
model count change.

## Corrections (screening-0.5.2)

A review in November 2026 found that the weather fallback depended on the
date of the analysis and that several provenance and consistency rules did
not hold. Deterministic fixtures: `weather.service.test.ts`,
`risk/evidence.test.ts` ("overallConfidence"), `risk/financial-loss.test.ts`,
`hail-history.service.test.ts` and `analyze.service.test.ts`
("extractPostalCode").

- **Weather proxy over fixed seasons.** The CAPE proxy used a rolling 92-day
  window. Analysed in winter it hit the 5 % clamp (zone 1); in August the
  same site could reach zone 6, a factor of 15 in the EAL through λ alone.
  It now uses the last three complete April–September seasons from
  Open-Meteo's historical forecast archive (host
  `historical-forecast-api.open-meteo.com`, CAPE from 2022). Hours without a
  value are skipped instead of counting as calm. The result only changes
  once a year, when a season completes.
- **Weather only when it is used.** With a postcode zone or a provider value
  no coordinates are sent to Open-Meteo, Open-Meteo is not listed as
  evidence and a failed lookup no longer lowers the confidence.
- **Postcode zone only for German addresses.** A five-digit number in an
  address outside Germany (by coordinates or a named country) is no longer
  looked up in the German table. Sites imported with coordinates only take
  the zone of the postcode area holding the point, from the cached postcode
  outlines (simplified to about 100 m; sites on a border can get the
  neighbouring zone).
- **Provider frequency.** A provider's annual exceedance probability, else
  1 / return period, replaces λ of the postcode or zone. A score or class
  alone still maps to a zone.
- **Severity cap.** Each S_k is capped at the vehicle value; an edited
  severity can no longer exceed what a vehicle is worth.
- **Confidence.** The overall confidence is the mean of all evidence, but
  never above the weakest entry of the hail chain (provider, postcode zone
  or weather proxy) and never above 0.6 while λ, p and S are uncalibrated.
  A confirmed boundary no longer lifts the confidence of an estimated zone.
- **Station history.** A DWD station year counts as observed only with at
  least 180 valid days, of which at least 120 fall in April–September; a
  year observed only in winter no longer counts as a year without hail.
- **Provenance.** The postcode-zone evidence carries the table version and
  the limitation that a postcode zone describes regional hazard. The
  Open-Meteo evidence states that the free API is for non-commercial use
  only (data CC BY 4.0).

Data sources and limitations are otherwise unchanged; these remain
screening estimates, not engineering, tariff or insurance decisions.
Results stored by `screening-0.5.1` are offered for recalculation on the
dashboard; sites without a postcode zone and sites with a provider
probability change their EAL.

**Reference anchors, not calibration.** For the pending calibration of λ,
p and S (see the parameters page) the review found these public figures.
They are context for the underwriting team, not values used by the model:
a median of 0.3 potential hail tracks per km² and year in Germany (Mohr et
al. 2026, Front. Environ. Sci.; summer half-years 2005–2024); about EUR 3,860
per reported hail claim in 2023 (ADAC Autoversicherung); a car damage
function by hail size (Schmid et al. 2024, NHESS). No public source was found
for the share of vehicles damaged on an open dealership lot.

## Corrections (screening-0.5.1)

A code review in November 2026 found four calculations that did not do what
this document says. They are corrected; deterministic fixtures are in
`shared/risk-math.test.ts` ("fixes from the November 2026 code review").

- **No vehicle count from the fallback detector.** Without an installed
  model, `StubVehicleDetector` estimates "vehicles" as lot area / 25 m². That
  number went into the hail EAL as a detected count. `hailVehicleBasis` now
  gives N = 0 (`vehicleSource: "none"`) for it, as the N row in the table
  below requires; a manually reviewed count is still used. Exposure keeps
  the estimate and the limitation "Vehicle exposure is estimated because no
  ML model is installed".
- **Scenario corridor on the ground.** The nearest point on a storm-track
  segment was found in raw degrees, so on a diagonal track at 50° N a
  location up to about 7 % inside the half width counted as outside. The
  projection now shortens longitude by cos(latitude) before the haversine
  distance is taken.
- **Pricing hint at the threshold.** Reinsurance is recommended from
  accumulated exposure ≥ threshold; the pricing hint now turns "high" at the
  same point (it was "normal" at exactly 100 %).
- **Edited parameters everywhere.** The product-limit check's mid-event loss
  uses `scenarioDamageMedium`, and the group view uses
  `accumulationReinsureThresholdEur`, instead of the built-in defaults.

Limitations are unchanged: these remain screening estimates. Results stored
by `screening-0.5.0` are offered for recalculation on the dashboard; only
locations scored with the fallback detector change their EAL.

## Corrections (December 2026 review)

Fixtures in `risk.service.test.ts`, `shared/risk-math.test.ts` and
`radar-hail.service.test.ts`. No score or EAL changes.

- **No utilisation from the fallback detector.** Its count is lot area /
  25 m², so vehicles / capacity only restated the two m² parameters (1.2
  with 30 m² per space) and raised "Overcapacity" on such sites. Without a
  model or manual count `utilisation` is now left out, as N is for the EAL.
- **Mean hail score of analysed sites.** Group and accumulation means
  averaged sites without a risk assessment as score 0; they now average the
  analysed members only (0 when none is analysed).
- **Reinsurance threshold 0 means "not set".** `accumulationVerdict` and
  `groupSummary` divided by it (always "reinsure" with pricing hint "low");
  a threshold ≤ 0 now gives no recommendation and `pricingHint: null`, as
  a capacity ≤ 0 does in `shared/capacity.ts`.
- **Failed weather lookup.** The evidence of the neutral placeholder no
  longer carries the CAPE method, data version and model grid of a real
  answer: method "neutral placeholder after a failed weather lookup",
  spatial resolution "none", no data version.
- **Placeholder zone in the site detail.** The stored `zoneSource` stays
  "estimated" for both cases; the detail dialog and the AI context read the
  zone's limitation (`hailZoneSourceKey` in `shared/hail-zone-source.ts`) and
  name a zone without weather data a placeholder, not an estimate from
  weather data. The zone value itself is unchanged.
- **Radar steps per day** count distinct 5-minute scans with a cell over the
  site; two cells in one scan were counted as two steps.

## Hail only (screening-0.5.0)

The application assesses hail and nothing else. Since `screening-0.5.0` the
storm, lightning, snow, flood and heat scores are no longer computed, shown
or exported; `PERILS` in `shared/types.ts` is `["hail"]`.

The hail score (0–100) comes from, in this order:

1. a licensed provider's hail value, if a hail source is chosen in the
   settings and delivers one;
2. the postcode hail zone (`shared/hail-zones.ts`): `(zone − 1) / 5 × 100`;
3. the Open-Meteo screening proxy: 3 × the share of days with a daily
   maximum CAPE ≥ 1,500 J/kg plus 0.3 × the share with ≥ 1,000 J/kg, over
   the last three complete April–September seasons (since screening-0.5.2;
   a 92-day window before), clamped to 5–90 %. Only the hourly CAPE series
   is requested.

Data sources: hail zones by postcode from the project's own zoning model
(comprehensive-cover classes 1–6, as of 2024, 8,183 postcodes; not an
official or insurer table), Open-Meteo historical forecast API
(CAPE), optionally a contracted hail provider. Limitations: the CAPE proxy
reflects three recent summer seasons, not a hail climatology; hail zones describe
regional hazard, not the individual site.

Removed with this version: the score caps for wind, lightning, snow, heat
and flood on the parameters page, the per-peril map overlays, the ZÜRS Geo
import (flood and heavy-rain classes) and the flood specialists JBA and
Fathom. Stored data stays readable: on load, `shared/retired-perils.ts`
strips scores and provider values of the removed perils, `PerilScoresSchema`
drops them when a session is parsed, and the NatCat settings turn a former
per-peril hail choice into the hail source and drop retired providers
(`migrateNatCatSettings`). Results from older model versions are flagged on
the dashboard for recalculation. Deterministic fixtures:
`hazard-models.test.ts`, `retired-perils.test.ts`, `natcat-routing.test.ts`.

## Hail EAL (screening-0.4.0)

The portfolio is underwritten for hail only, so the expected annual loss
(EAL) is a hail loss per location:

```text
EAL = N × λ × (p_S·S_S + p_M·S_M + p_L·S_L)
```

| Symbol        | Meaning                                           | Source                                                                                                                                                                                            |
| ------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N             | Vehicles counted on the lot                       | Manually reviewed count, else the detector count. Only vehicles on the lot are counted: no count is estimated from the asset value and no vehicles inside buildings are assumed                   |
| z             | Hail zone 1–6                                     | Licensed provider hail score if chosen, else the postcode table (`shared/hail-zones.ts`), else estimated from the weather-based hail score as `1 + round(score / 20)` (flagged, lower confidence) |
| λ             | Hail damages per vehicle and year                 | Licensed provider, else a changed zone parameter, else the postcode loss table, else the zone default (see "Default values")                                                                      |
| p_S, p_M, p_L | Share of small, medium, large damages             | Parameters; normalized by their sum, so they act as weights                                                                                                                                       |
| S_S, S_M, S_L | Loss per vehicle for a damage of that class (EUR) | Parameters                                                                                                                                                                                        |

The implementation is `computeHailEal` in `shared/risk-math.ts`; the result
stores every input (`ealBreakdown.hailDetail`), so the detail dialog shows the
calculation for each location.

### Vehicle count provenance

`hailDetail.vehicleSource` records where N came from: `manual` (reviewed by
an underwriter), `detected` (the ONNX vehicle detector), or `none`. The
area figure of the fallback detector (`stub-area-heuristic`, lot area ÷
25 m²) never enters N (see the November 2026 fixes above), but exposure and
the vehicle column still show it. The UI therefore calls it an area-based
estimate, never "detected": the detail dialog says so, and the dashboard
table, top list and KPI tiles mark such values with "≈". Results stored by
older builds that labelled the area figure `detected` are shown as
`estimated` (`displayedHailVehicleSource`); that is a label only.

### Presenting a missing EAL basis (UI, November 2026)

Presentation and review-rule gating only; λ, p, S, N and the exposure
formula are unchanged (`shared/estimates.ts`).

- **No vehicle count, no EAL.** A location whose `vehicleSource` is `none`
  (`hasEalBasis` false) shows "keine Fahrzeugzahl" instead of "0 €" in the
  list, table, top list, detail header, accumulation rows and map popup. It
  gets no portfolio rank, and sorting by EAL puts counted locations first,
  then the uncounted ones by exposure. The EAL KPI says from how many of the
  analysed locations it is summed ("aus X von Y Standorten mit
  Fahrzeugzahl"); with no counted location it shows "–".
- **Share-of-EAL rule.** "Standort verursacht ≥ x % der Portfolio-EAL" only
  considers counted locations and stays silent until at least
  `MIN_EAL_COVERAGE_FOR_SHARE_RULE` (50 %) of the analysed locations have a
  vehicle count. One counted site among fifty no longer "causes 100 %".
- **Estimated exposure.** Exposure of a location is estimated when its
  vehicle figure is the area estimate or its lot is the fallback circle
  (`estimateReasons`). Accumulation values, the largest-accumulation and
  exposure tiles and the scenario card carry "≈" and "davon X % geschätzt".
  An accumulation above the threshold whose exposure is more than
  `ESTIMATED_EXPOSURE_REVIEW_SHARE` (50 %) estimated is listed as "Prüfen –
  Datenbasis geschätzt" (a data check), not "Kritisch".
- **Lots shared by several sites are named, not divided.** Two dealers at
  neighbouring addresses can both get the parcel they stand on and with it the
  same vehicles; each figure is right for its site, but every sum over both
  (vehicles, exposure, hail EAL, accumulations, scenarios) counts the lot
  twice. `shared/shared-lots.ts` compares the boundaries: from
  `SHARED_LOT_MIN_SHARE` (50 %) of the smaller lot on, both sites enter the
  review queue, and the dashboard and the reports say how many vehicles are
  counted more than once (per group, everything beyond its largest count). No
  sum changes: which site the vehicles belong to is not visible from above.
  Correcting the boundaries, or entering a count by hand at both sites, ends
  the notice. Declined sites and fallback circles are left out. The 50 % is an
  assumption, not calibrated. Tests: `shared/shared-lots.test.ts`.
- **Sites with only the fallback circle are in no sum.** The figure follows
  from the assumed radius: without a count 150 m make ≈2,896 vehicles and
  72.4 M€, and what the detector counts within the circle includes the
  street and the neighbours (123 vehicles at a workshop with 3, December
  2026). `isAssumedLotEstimate` (`shared/risk-math.ts`) keeps its
  vehicles, exposure and, since boundary cascade v18, its hail EAL
  (`summedEalEur`) out of the portfolio sums, accumulations, capacity
  use, scenarios, the comparison, the hail events, the as-if history and
  the comparison with the declared value; the site itself still shows them,
  marked as an estimate, and the tiles and reports say how many sites are
  left out. A reviewed count, a declared value or a real or confirmed
  boundary brings the site back in. Consequence: the sums are too low
  rather than too high until such a site is reviewed. Tests:
  `components/dashboard/estimates.test.ts`, `SummaryCards.test.tsx`.
- **Manual count.** Saving a manual vehicle count reports the exposure
  change ("Exposure 72,4 Mio € → 7,5 Mio €"), because the count replaces the
  area estimate in the exposure.
- **Exports.** PDF, Excel, CSV and the read-only HTML view are written in
  the UI language and carry per-site provenance: vehicle source (manual,
  detected, area estimate not in the EAL), hail-zone source, exposure and
  whether it is estimated, EAL status (an empty EAL cell plus "keine
  Fahrzeugzahl" instead of 0 €), boundary source and confidence, result
  confidence and model version. PDF, Excel and HTML add a methodology
  block: the screening qualification, the λ/p/S values in use with their
  calibration status, the EAL coverage, the estimated share of the exposure, the
  accumulation chaining, the evidence sources and the model versions
  (`main/services/io/export-content.ts`). German and French CSVs use `;`,
  decimal commas and a UTF-8 BOM; the English CSV keeps its
  machine-readable header and `,`.

### Default values: the postcode loss table (screening-0.6.0, December 2026)

```text
EAL = N × λ × Σ_k p_k·S_k
```

λ is the number of hail damages **per vehicle and year**, S_k the loss of one
damaged vehicle. Until screening-0.5.3, λ was read as hail events per year at
a site and λ, p and S were guessed placeholders.

**Source.** `shared/hail-loss-table.ts` holds λ for 8,321 German postcodes
from a supplied loss table at 2025 prices, rounded to five significant
digits. The table also gives one severity split for the whole country. What
the table does not say, and this document therefore does not claim: the data
it was built from, the observation period, the vehicles it covers, and
whether the losses are before or after a deductible.

| Class  | p       | S (EUR per damaged vehicle) |
| ------ | ------- | --------------------------- |
| small  | 0.5     | 2,119                       |
| medium | 0.39975 | 5,621                       |
| large  | 0.10025 | 13,991                      |

Σ p·S = 4,709 EUR. λ runs from 0.00012 to 0.0194 with a median of 0.0019.

**Which λ applies** (`resolveHailFrequency` in `risk/financial-loss.ts`;
stored as `hailDetail.frequencySource`):

1. the licensed provider's frequency (`provider`);
2. a zone value changed under Parameters → Hail EAL (`zone`); it applies to
   every site of that zone;
3. the postcode's value in the table (`postcode`);
4. the default of the hail zone (`zone`), the mean of the table over the
   zone's postcodes:

| Zone                             | 1      | 2      | 3      | 4      | 5      | 6      |
| -------------------------------- | ------ | ------ | ------ | ------ | ------ | ------ |
| λ_z (damages per vehicle & year) | 0.0014 | 0.0021 | 0.0046 | 0.0057 | 0.0077 | 0.0116 |

The postcode is the one of the site's address, or of the cached postcode
outline the site lies in. It is stored with the analysis
(`hailPostalCode`); a rescore of an older result reads it from the address.

**Effect.** On the 500-site sample portfolio with 100 vehicles per site, the
gross hail EAL falls from 2.84 to 0.72 million EUR, about a quarter. The hail
zones, the hail score, exposure, accumulations and loss scenarios are
unchanged. Example: 100 vehicles in 72764 Reutlingen, 100 × 0.012744 ×
4,709.09 = 6,001 EUR a year.

**Migration.** Parameter sets saved with all twelve old defaults move to the
new ones when they are loaded (`PARAMETERS_REVISION` 2). A set in which λ, p
or S was edited, or marked as own or calibrated, stays complete as it was;
its zone values then take precedence over the table. Stored results keep
their old EAL until they are recalculated, which the dashboard offers.

**Limitations.**

- The status stays uncalibrated: the confidence cap applies and every result
  carries the limitation that the table's data source is not documented.
- The rate is an average over the vehicles of a postcode. A dealer's stock
  stands in the open, close together, day and night; its rate can be higher.
  The table contains no correction for that and the app adds none.
- One severity split applies to the whole country.
- A rate per vehicle does not say how many vehicles one event damages. The
  gross EAL does not depend on it; the net view does (see "Net view").
- The hail score still comes from the hail zone. Score and λ can disagree for
  a postcode (rank correlation of zone and λ: 0.69).

Fixtures: `hail-loss-table.test.ts`, `parameters.test.ts`,
`risk-math.test.ts`, `financial-loss.test.ts`.

### Stock range (November 2026)

The count N is a snapshot of one aerial image; a dealer's stock turns over
within weeks. Where the stock was counted on archived images
(`DetectionResult.timeline`, docs/imagery-sources.md), the hail EAL detail
also carries `stockRange`: the EAL at the lowest, the median and the
highest archived count, with the same λ and Σ p·S.

- The archived counts are machine counts. When N was reviewed by hand, they
  are scaled by N ÷ the machine count on the analysed image, so the range
  is on the scale of N (`scaledToManual`); without a machine count there is
  no range.
- At least two archived counts are needed.
- `snapshot` compares N with the archived median: more than 30 % above is
  `high`, more than 30 % below `low`. Then the result carries the
  limitation "Stock snapshot not typical: …", and the detail dialog says the
  point EAL is likely too high or too low.
- The point EAL, the exposure and every portfolio sum keep the current N.
  The hail EAL tile adds the portfolio range: locations with a range
  contribute their low and high EAL, the others their point EAL.
- Counting is on request, site by site: "Scan all images" on the detail
  page counts the site's image series (docs/stock-over-time.md). When the
  scan ends, the range is rebuilt from the series by the same rules as
  before: the eight newest dated images of 0.25 m or finer, today's
  outline, the analysis's threshold. The series' own figures (typical and
  highest count over all images, historical outlines) are a view and do
  not enter the risk model. The dashboard batch for 20 locations was
  removed in December 2026.
- Since 25 November 2026 a count covers up to eight archived images
  instead of four, so a range counted from then on can reach further back
  and be wider; a site that was rebuilt in between shows as stock
  variability. Stored ranges are unchanged until the site is counted again.
  The range always uses the counts at the analysis's own detection
  threshold. The threshold slider of the image history is a view and does
  not enter the risk model.

The implementation is `stockRangeVehicles` in `shared/vehicle-timeline.ts`,
`stockRangeTimeline` in `main/services/imagery/stock-series/series.service.ts`
and `computeEalBreakdown` in `risk/financial-loss.ts`; deterministic
fixtures in `financial-loss.test.ts`. Limitations: the archived images are
years apart and from different seasons; the range mixes stock variation with
differences in image quality, boundary fit and site changes, and does not
cover the stock between the dates.

### Limitations

- A screening estimate, not an engineering, tariff, underwriting, or insurance
  decision.
- λ, p, and S are defaults without a documented data source;
  the calibration status of the parameter set says which applies.
- The net view applies deductible and maximum indemnity per event to three
  severity classes; it approximates, but does not replace, a loss
  distribution (see "Net view").
- Hail zones describe regional hazard; local exposure (e.g. temporary
  covers, vehicles moved before a storm) is not modeled.
- The vehicle count is a snapshot of the aerial image; stock varies over the
  year.
- Results stored by an older model version keep their old EAL until they are
  recalculated (the dashboard offers this).

### Hail zones

**What the table is.** `shared/hail-zones.ts` maps 8,183 German postcodes
to a hail zone 1 (very low) to 6 (very high). It is the project's own
zoning model, state 2024 (`HAIL_ZONE_MODEL`: name, version, state date,
nature). It is not a GDV zone, not an insurer's tariff zone and not an
official table. Until November 2026 parts of the documentation named the
GDV as its source; the owner confirmed the own model (commit 6dcd0cb).

**How it was derived.** The repository does not document it: there is no
source data, script or method note for the zoning, only the finished
table and the statement that it is an own model. This document therefore
makes no claim about the hazard data, period or classification rules
behind the zones. Who maintains the table should add that note here.

**How it is used.** The zone sets λ where the postcode loss table has no
value (see "Default values") and the hail score
`(zone − 1) / 5 × 100`, unless a licensed provider's score is chosen or the
postcode is missing (then the zone is estimated from weather data and
flagged). The risk tier shown next to the zone ("Mittel", "Hoch") is
derived from the zone alone (`hailZoneToRiskTier`); it is a hazard level,
not a tariff or comprehensive-cover ("K-Kasko") class, and the UI says so.

**Where its provenance is printed.** The evidence's data version, the
sources list and the inputs in the site detail, the site report, and the
export columns and method lines name the own postcode zoning model with
its state (2024) and say that it is not a GDV or tariff zone, instead of
"postcode table".

**Limits.** A postcode zone describes regional hazard, not the individual
site; postcodes changed after 2024 can be missing; the zones carry no
return period or frequency of their own, so λ is a separate
assumption (see "Default values" and "Calibration status").

### Hail zone map overlay

The map layer "Hail zones (postcodes)" colors every German postcode area by its
hail zone 1–6 (green → dark red), using the same table as the EAL
(`shared/hail-zones.ts`). The outlines come from the OpenStreetMap-derived
[`yetzt/postleitzahlen`](https://github.com/yetzt/postleitzahlen) release
(ODbL 1.0, © OpenStreetMap contributors, credited in the map). The first
activation downloads them (about 14 MB) from GitHub; the main process
simplifies the shared borders to roughly 130 m, joins the zones and caches the
result in the user data folder (`hail-zones/overlay-v1.json`), so later use is
offline. Limitations: the outlines are simplified and not survey-grade; a
postcode without an entry in the zone table is not drawn; the zone table is
dated 2024 while the outlines are newer, so recently changed postcodes can be
missing or differ.

### Portfolio views

- **Largest accumulations**: single-linkage groups of locations within
  `accumulationRadiusKm` (default 10 km), sorted by exposure. The loss
  scenario per accumulation is exposure × `scenarioDamageMedium` (15 %); it
  replaces the former PML tile on the dashboard and is not a PML from a
  catastrophe model.
- **Optional AI chat context**: the figure `computePML` returns (exposure in
  the densest `pmlClusterRadiusKm` circle × `pmlDamageFraction100`) reaches
  the assistant as a "stress figure (not a PML, no return period)", and the
  accumulation line as "loss scenario (exposure × 15 %)"; the assistant is
  told never to call either a PML or a 100-year loss. No event set or
  frequency stands behind the `pml*` parameters, whatever their names say.
- **Review notes** are fixed rules: hail zone ≥ `alertHailZone` (5), share of
  the portfolio EAL ≥ `alertEalPortfolioShare` (20 %), an accumulation with
  exposure ≥ `accumulationReinsureThresholdEur`, and data-quality checks
  (utilisation, boundary confidence, zero vehicles, estimated hail zone).
- **Hailstorm scenario** (map): a site is affected when its distance to the
  drawn path is at most half the corridor width, measured on the ground (see
  "Scenario corridor on the ground" above). The map draws the corridor as
  the same metric buffer (`components/map/scenarioCorridor.ts`), so what is
  drawn and what is counted agree. Limitation: every affected site gets the
  same intensity; the corridor is a stress test, not a hail footprint.

### Capacity per accumulation and hail zone

A capacity is an organisational limit the underwriter sets; it is not a
result of the risk model and changes no score and no EAL. Code:
`shared/capacity.ts`.

- **Capacity per accumulation** is `accumulationReinsureThresholdEur`, the
  exposure from which the review notes already recommend reinsurance. The
  "Largest accumulations" table shows per accumulation the share used
  (exposure ÷ capacity), what is left or by how much it is exceeded, and the
  part that is new business when both business types occur.
- **Capacity per hail zone** is `capacityZone1Eur` … `capacityZone6Eur`
  (default 0 = none set). Where one is set, the zone tile lists exposure
  against capacity. The zone is the one the EAL was computed with.
- **Counted against a capacity** is the exposure of every location in the
  accumulation or zone: existing business and new business, including rows
  without a business type. Bound and new are reported separately; they are
  not weighted differently. Declined sites count against no capacity (see
  "Declined sites" below); `capacityUse` reports their exposure apart as
  `declinedEur`.
- **Status**: below 50 % free, 50 % to under 100 % partly used, 100 % or
  more exhausted — the same cut points as the pricing hint.
- **What one location adds** (detail dialog): the accumulation is the chain
  of neighbours within `accumulationRadiusKm`, as on the dashboard. "Without
  the location" is the largest accumulation that remains among the other
  members when it is taken out; when the location is the link between two
  groups this is less than the sum of the others, and the note says how
  many groups it joins. Added = with − without; the share of the remainder
  is added ÷ (capacity − without). The note appears from 50 % use, or when
  the location's hail zone has a capacity that is at least half used.

### Declined sites and the basis of the accumulations (December 2026)

Review findings KR-2, UW-18 and KR-6. Code: `shared/review-scope.ts`,
`computeAccumulationClusters` in `shared/risk-math.ts`, `shared/capacity.ts`.

- **Declined sites** (review status "ablehnen" / decline) are no longer part
  of the book. They stay in the portfolio (list, map, detail, site rows of
  every export) but enter no accumulation (they neither join nor link one),
  use no capacity, raise no accumulation review note, and are left out of
  the portfolio sums: vehicles, exposure, hail EAL and the sites in elevated
  hail zones on the dashboard's KPI row, and the summary and methodology
  figures of PDF, Excel and HTML. The location count still includes them
  and says "davon n abgelehnt, nicht in den Summen"; the accumulation tile,
  the zone capacity list and the export's methodology block name the number
  too. A declined site's detail says it counts in no accumulation instead of
  "no accumulation nearby", and shows no capacity note. Open, "zeichnen" and
  "mit Auflagen" count in full. Before this change a declined prospect used
  capacity and could push a chain over the reinsurance threshold.
  Custom dashboards follow the same rule: their key figures and grouped sums
  leave declined sites out and say how many, while rankings and tables list
  them, marked as declined (`evaluateCall` in `shared/a2ui-data.ts`). So do
  the totals on the parameters page (`ImpactBar.tsx`), a site's group note
  with its reinsurance hint (`groupSummary` in `shared/risk-math.ts`), the
  portfolio context of the chat (`sessionContext.ts`) and the portfolio
  summary for connected agents (`portfolio-facts.ts`).
- **Basis of the accumulations with a filter.** An accumulation is physical:
  a filter (sub-portfolio, sales partner, group) decides which accumulations
  the dashboard lists (those with a member in the selection), not their
  sums. The "Largest accumulations" tile, its capacity column and the
  "largest accumulation" KPI are therefore computed over the whole portfolio
  (declined sites left out), as the exports already were; members outside
  the filter are marked "außerhalb des Filters", the KPI says how many of
  them it includes, and the tile says that it is computed over the whole
  portfolio. Before, the dashboard computed them over the filtered subset
  and could show other sums than the PDF of the same selection. The
  accumulation review notes use the same basis (`generateAlerts` in
  `shared/analytics.ts`) and list the accumulations with a member in the
  selection; their EAL share rule takes a site's share of the whole
  portfolio's hail EAL. The zone
  capacity list still follows the filter.
- Limitations: "declined" is the underwriter's own record; the app neither
  sets nor suggests it. Rows of the comparison (`shared/portfolio-diff.ts`)
  keep their own totals over all sites of each side; only their
  accumulation figures leave declined sites out. Deterministic tests:
  `shared/capacity.test.ts`, `shared/risk-math.test.ts`,
  `main/services/io/export.service.test.ts` ("declined sites in exports"),
  `components/dashboard/SummaryCards.test.tsx`.

Limitations: capacities are exposure limits, not loss limits; deductibles,
maximum indemnities and reinsurance already in place are not netted. The
accumulation is the same radius convention as elsewhere (an assumption on
the size of a hail cell), so the capacity inherits its limits. Exposure that
is estimated from a real lot area or counted within a fallback boundary
counts in full; a site with neither does not count. Deterministic
tests: `shared/capacity.test.ts`.

## Portfolio terms and business type

Portfolio uploads (CSV/TSV/XLSX) may carry per-location policy terms and a
business type; `main/services/io/csv.service.ts` lists the recognised column
names (English and German).

- **Sum insured** ("Versicherungssumme", `assetValue`) is the declared
  value of the stock. It sets the exposure only while no vehicle count
  exists and is otherwise compared with the counted exposure (see "Declared
  value and vehicle value" below). Headers such as "Versicherungssumme",
  "Sum insured", "Insured value", "TIV", "VS" and "Vers.-Summe" map here and
  nowhere else. "Fahrzeugwert" does not: since December 2026 it is the value
  per vehicle.
- **Value per vehicle** ("Fahrzeugwert", "Wert je Fahrzeug",
  `vehicleValueEur`) sets the site's own value. The app's CSV export names
  where its value comes from; the portfolio's default is not read back as a
  value of the site.
- **Declared vehicles** (`declaredVehicles`) is the broker's own count. It is
  shown and exported next to the count from the image and never enters the
  exposure or the EAL.
- **Maximum indemnity** ("Höchstentschädigung", `productLimitEur`) is the
  per-location coverage cap used by the limit check against exposure and by
  the net view.
- **Deductible** ("Selbstbehalt", `deductibleEur`) is taken per loss event
  in the net view (below). The hail EAL itself stays a gross figure. A term
  the net view cannot calculate with ("5 %", "10 % des Schadens, min.
  2.500 €") is kept word for word in `deductibleText`, shown and exported.
  Nothing is derived from it: without an amount in EUR, the net view of such
  a site has no deductible and so overstates the net loss.
- **Yearly limits are not read.** The net view applies the maximum indemnity
  per event. A column "Jahreshöchstentschädigung" stays unassigned, with a
  hint in the import dialog (before December 2026 it filled the limit per
  event).
- **Units** are read only when the file states them, in the cell ("3,6 Mio",
  "3.6m", "500 T€") or in the column name ("VS (T€)"). A sum insured outside
  10,000 to 500 million EUR, a value per vehicle outside 1,000 to 500,000 EUR
  and more than 20,000 declared vehicles raise a hint in the preview and are
  imported as they stand (`PLAUSIBLE_*` in `shared/import-fields.ts`; wide
  screening ranges against lost units and wrong columns, not underwriting
  limits).
- **Hail nets, roofing, parking deck**: yes/no columns become site-question
  answers with the source "import" (`site-questions.md`). They change no
  figure.
- **One header, one field.** Every header alias belongs to exactly one
  field, and the automatic column mapping never assigns one column to two
  fields (`csv.service.test.ts`, "sum-insured headers"). Before December
  2026, "Versicherungssumme" was an alias of both the sum insured and the
  limit: one column filled both, the exposure then equalled the limit and
  raised "limit reached" on every site without a count. UW-20 had also
  mapped "Insured Value" and "TIV" to the limit; they are sums insured and
  now map to the declared value.
- **Business type**: existing business (`insured: true`) is drawn as a
  filled map pin; new business — including rows whose type is unknown — is
  drawn as an outlined pin and is assessed as a prospect. The business type
  does not decide what accumulates: accumulations and capacities count
  every located site that is not declined (see "Counted against a capacity"
  and "Declined sites" above). A hail event's hit list and dealer notice do
  use it: existing business only by default (see "Which sites an event
  counts"). Among the accumulation figures only a
  site's "insured neighbours" line and map layer count existing business
  alone (`nearbyInsured`). Unrecognised values in the
  business-type column are reported in the import report and left
  unclassified rather than guessed.

### Renewal, comparison and the decision record (December 2026)

None of this changes the risk model; it carries the underwriter's data
through the year.

- **Renewal import ("Bestand aktualisieren").** Rows of a new file are
  matched to the portfolio in a fixed order, shown per row in the preview:
  the same contract number / site ID (the import field `contractId`), then
  the same id, then the same normalised address (`addressKey`, a tie broken
  by `businessNameKey`), then the same normalised name. A step with several
  candidates matches nothing and the row stays unticked: branches of a
  chain are never merged by guess. File imports get fresh ids from the
  parser, so the id step only matches files that carry the app's ids. A
  matched site takes the file's declared value, limit, deductible, business
  type, group, sales partner, sub-portfolio, value per vehicle, declared
  vehicle count and hail-protection answers (empty cells keep the stored
  value). The deductible is one term in two forms: a file that states only
  an amount removes the stored text, and the other way round. Boundary, counts, manual corrections, notes and
  review stay. Each changed field goes into the history old → new; a
  changed declared value or value per vehicle rescores the site on its
  stored detection and boundary, because it sets the exposure. Unmatched
  rows are added as new sites. Sites that no row names are listed as
  possible departures; they stay unless the user ticks and confirms their
  removal. A review decision older than the last renewal that changed the
  site's contract data is marked as such in the site's contract tab, derived
  from the history; a renewal without changes at the site leaves no mark
  (`shared/renewal.ts`, tests in `shared/renewal.test.ts`).
- **Comparison with a baseline** (`shared/portfolio-diff.ts`) adds per site
  exposure, declared value, limit, deductible and the exposure of the
  site's accumulation (two or more sites within the accumulation radius of
  each side's own parameters), and portfolio totals before and after. Sites
  are paired with the renewal's matching (`matchRenewalRows`): contract
  number, id, address, name, a step with several candidates pairing nothing
  and each baseline site paired once. Before December 2026 it paired by id,
  then by the first baseline site of the same name, so two branches of a
  chain with the same name swapped figures after a re-import (KR-1). A
  contract change alone marks a site as changed. "Als Excel exportieren"
  writes both sheets (`report:comparison`).
- **Review status** (`review` on a location: offen, zeichnen, mit Auflagen,
  ablehnen) is the underwriter's own decision record with a reason and a
  free-text short name ("Kürzel", settings; the app has no identity). The
  app never sets or suggests it; exports say so. History entries carry the
  short name and an optional reason, record contract changes (the site's
  own value per vehicle included, since it moves the exposure), status
  changes and every replaced vehicle count (manual, or a recount on
  another aerial image and its undo, with old → new count and the image
  date), and keep the last `DEALERSHIP_HISTORY_MAX` (500) per site. A
  reason typed within 15 minutes of a status click completes that
  decision's entry instead of adding a second one.
- **Analysis date** in CSV and Excel ("Analysedatum") is the date of the
  site's analysis: the newer of the last "analyzed" history entry and the
  vehicle count's run (`detection.evidence.retrievedAt`). A rescore after
  a contract edit does not move it; `risk.computedAt` is only the fallback
  for sites without either.
- **Exports.** The portfolio PDF lists name and address, zone, vehicles
  with their source and image date, value per vehicle with its origin
  (portfolio or site), exposure, gross and net EAL, boundary, confidence,
  accumulation, open review points and review status. Further tables hold
  the contract data (contract number, business type, sum insured, maximum
  indemnity, deductible, hail protection, declared vehicles), the sum
  insured against the counted value, and the accumulations with the sum of
  their limits and their share of the exposure. A deductible given as text
  is marked as not part of the net EAL. Totals leave declined sites out.
  Rows without a location (`Session.pendingAnalysis`, `shared/unlocated-rows.ts`)
  are named with their sum insured in every format, the dashboard banner and
  the export notice, and enter no sum. Where the exposure is the sum insured
  because nothing was counted, the reports say so and give no EAL. Amounts
  are rounded to whole euros; totals add the unrounded values. Dates are
  local time. Every page carries
  the screening qualification and its page number. With a dashboard filter
  on, the export menu offers the filtered selection or the whole portfolio;
  the PDF names a selection "n von m Standorten", and accumulations are then
  computed over the whole portfolio and listed for the selected sites (an
  accumulation reaches beyond any filter), as on the dashboard. Notes, review reasons, editors and the
  history enter PDF, Excel, CSV, site reports and the portfolio file
  (.drm) only with the export option "Notizen und Verlauf in Bericht, Excel
  und Portfolio-Datei aufnehmen" (default off); the portfolio file also
  follows the filtered selection and is written readable by the owner only. Site reports for several selected sites go one PDF per site into a
  chosen folder (`report:locations`).

## Licensed hail providers

The hail score accepts a normalized value from a licensed provider without
persisting raw vendor payloads:

- Licensed APIs (Swiss Re CatNet, Munich Re Location Risk Intelligence,
  Moody's RMS and Verisk Location Intelligence, or any other service) are
  accessed through customer-configured HTTPS endpoints that answer in the
  app's hazard API contract below
  (`main/services/analysis/hazard-api.service.ts`). The vendors publish their
  production schemas only to contracted clients, so a vendor's native API is
  connected through a translation service on the customer side rather than a
  guessed adapter. The catalog in `shared/natcat-catalog.ts` lists coverage
  per vendor as publicly described (October 2026); it is informational, the
  contracted product defines what an endpoint returns.

Provider evidence is attached to each assessment and the resulting risk. If a
provider supplies only classes or scores without frequency/loss curves, the
existing EAL remains a screening estimate and is labeled accordingly.

### Hazard API contract

```
POST <endpoint>            Authorization: Bearer <key>
{ "latitude": 50.11, "longitude": 8.68, "perils": ["hail"] }

200 OK
{
  "hazards": [            // at least one
    { "peril": "hail", "score": 72,              // score 0–100, required
      "hazardValue": 0.02, "unit": "AEP",        // optional
      "rawValue": "class 3",                     // optional, kept as source value
      "returnPeriodYears": 50,                   // optional
      "annualExceedanceProbability": 0.02 }      // optional, (0, 1]
  ],
  "dataVersion": "2026.1",                       // optional
  "spatialResolution": "5 m",                    // optional
  "attributes": { "zone": "B" }                  // optional, string/number/bool
}
```

Only the `hail` entry is used; other peril names in a response are ignored.
Only the coordinates leave the device. Endpoints must use HTTPS, may not embed
credentials, and keys are stored per provider in the OS keychain.

### Hail source

`shared/natcat-routing.ts` picks the source of the hail score. The settings
hold one hail source (`primary`, default: screening). When it is a connected
API provider, that provider is queried and its `hail` value overrides the
screening score; any other hazard in the response is dropped. When the
provider fails, is not connected, or returns no hail value, the screening
score applies, and the analysis records the fallback (`natCatFailure`,
`withNatCatFailure`): an evidence entry for the chosen provider with
`fallbackUsed: true` and confidence 0, and the limitation "Selected hail
source … failed (reason); the screening model scored hail instead". The
overall confidence stays that of the screening chain that scored the site.
A later rescore from stored inputs (parameter change) does not repeat the
lookup and does not carry the note. Every analysis resolves the source from
the current settings, so API values are never re-used after the source
changed. "Reset to default" sets the hail source back to screening and keeps
the connectors. A failed source never aborts an analysis. Deterministic
fixtures: `natcat-routing.test.ts`, `natcat.service.test.ts`,
`risk/evidence.test.ts`.

Limitations: a provider's hail score is used as delivered; the app does not
reconcile different vendors' scales, return periods, or vulnerability
assumptions. It is a screening input and not a substitute for a calibrated
catastrophe model.

Import reports and scenario impacts follow the same principle: inputs,
assumptions, versions, and quality warnings are kept next to the result.

## Hail history (context only)

The detail dialog and the one-page location report show how often hail was
observed near a location. Source: the Deutscher Wetterdienst Climate Data
Center, daily weather phenomena of the station network
(`observations_germany/climate/daily/weather_phenomena`, historical and
recent archives), column `HAGEL` (1 = hail observed at the station that
day). Data basis: Deutscher Wetterdienst (open data; attribution shown in
the app and the report).

Method: the three nearest stations within 30 km with at least ten years of
records; a year counts when it has at least 180 valid daily values, of
which at least 120 in April–September; the
result is the mean number of hail days per observed year, the observed
period, hail days per year and every hail date. The detail dialog shows one
line: of the stations found, the one whose record ends latest (the nearest
among those), with its distance, observed period and mean hail days per
year; the report shows the nearest station. Station list,
directory listings and per-station summaries are cached (1–7 days), so the
history also shows offline once loaded.

Limitations: these are point observations, not an event catalogue — a
storm that misses the station is not recorded, and most stations stopped
observing weather phenomena when observation was automated (around 2011),
so recent years are often missing. **The history never enters the hail EAL**
and does not change any score; it is context for the underwriter.
Deterministic fixtures: `hail-history.service.test.ts`.

## Radar hail cells (context only)

The station history ends around 2011 at most stations, and no open,
licence-compatible hail event catalogue for Germany was found (checked
14 November 2026): the European Severe Weather Database (ESWD) is licensed
for non-commercial use only, and the radar hail tracks of KIT (Mohr et al., 2026) are published as an article, not as data. Hourly present-weather codes
of the DWD stations were checked too: three airport stations recorded almost
no hail days after automation, so they do not fill the gap.

What is open is DWD's radar cell tracking KONRAD3D
(`opendata.dwd.de/weather/radar/konrad3d/`, 5-minute XML files of the last
48 hours, Germany-wide). Each cell has an outline and a hydrometeor
classification. The app keeps a **local archive**: on each sync it
downloads the files it does not have yet and stores only cells with hail.
It syncs in the background every 30 minutes while it runs (first run 20 s
after start) and when the detail dialog or the event list asks, at most
every 10 minutes. The archive therefore starts with the first use and has
no gaps as long as the app runs at least every two days.

Storage (database schema 3): one row per cell in `radar_hail_cells` with
its centroid and KONRAD3D's +5 min centroid forecast, its bounding box in
the R-tree `radar_hail_cells_box`, and the radar steps per day in
`radar_hail_coverage`. Each file is written in one transaction as soon as it
is parsed; nothing is rewritten. A location query reads only the cells whose
box is near it. Schema 2 kept each day as one JSON blob in `api_cache`;
the migration copies those cells over and removes the blobs.

- Classes: `large` (area classified as large hail), `hail` (area classified
  as hail), `mixed` (rain–hail mixture with the cell's hail flag).
- A location has a hail day when a hail cell's outline passed within 1 km of
  it; the day keeps the worst class, the first and last time step, the
  closest distance and the highest reflectivity.
- No location leaves the computer: the files cover Germany, and the
  comparison runs locally.

Limitations: the outline is the whole storm cell, and hail falls in part of
it, so a cell over the site does not prove hail on the lot. Rain–hail
mixtures in the cold season are mostly graupel. Gaps of more than 48 hours
between uses are missing from the archive. **The radar cells never enter the
hail EAL** and do not change any score. Data basis: Deutscher Wetterdienst
(open data; attribution shown in the app). Deterministic fixtures:
`radar-hail.service.test.ts`, `hail-events.service.test.ts`.

## Hail simulation and event replay (stress test)

The layer panel's "Hail scenarios" section creates or opens a hail event;
an event card on the map plays it and shows which locations it reaches. The
section has two modes: "New" (storms aimed at the portfolio, the least
favorable straight track, a storm from a clicked start point, or a drawn
line as a moving storm or a static corridor) and "Open" (historic days, the
radar archive, saved scenarios and imported footprints in one list). Events
come from five sources: storms generated by the app, a storm drawn on the
map, historic storm days from the DWD radar climatology, the live radar
archive (above), and imported or saved footprints. Code: `shared/hail-sim.ts` (generator), `shared/hail-events.ts`
(impact, shift, replay frames), `main/services/hail/hail-history/
hail-events.service.ts` (tracks, events, storage) and `radklim.service.ts`
(historic days).

**Impact (all sources).** A location is reached when a cell outline passes
within the chosen reach (default 1 km, adjustable 0–10 km) on the ground. It
keeps the first time, the closest distance and the worst class among the
cells that reached it. The stress-test loss is exposure × damage rate of
that class from the scenario parameters: large hail → `scenarioDamageHigh`,
hail → `scenarioDamageMedium`, mixture → `scenarioDamageLow`. When no
location is reached, the panel names the closest one (distance from the cell
centres). **A stress test, not the hail EAL and not a catastrophe-model
PML**; it changes no score.

**Which sites an event counts** (`eventSiteScope`, CL-8). By default only
existing business (`insured: true`; unset reads as new business, as in the
filter): the hit list, the figures and the closest miss. New business the
event reached is not hidden: the card says "n Standorte im Neugeschäft
erreicht – nicht gezählt", and the switch "Neugeschäft einbeziehen" in the
details counts it. The notice to the dealerships (location list and AI
draft) lists existing business only, also with the switch on. Generated
storms still aim at and search over every located site: their path is a
question of geography, what they count follows the switch. A real event moved
on the map offers no notice: it did not happen like that.

**Exporting an event** (CL-9, KR-16; `shared/event-export.ts`,
`main/services/io/event-export.service.ts`, IPC `report:hailEvent`). The
event card saves the reached locations as Excel or CSV: rank by gross loss,
name, address, German postcode, contract number, sales partner, existing or
new business, hail class, distance, local time, vehicles counted and
reported, image date, sum insured, exposure, gross and net loss, and the totals. The scope is the
card's (reach, shift, new-business switch), so the sums equal the card's.

- The main process computes the rows from the stored portfolio. A stored or
  radar event is named by id and read again; only a storm generated or drawn
  in the window sends its cells, and its source can only be synthetic.
- **Net** is `netEventLossEur` per site: min(max(gross − deductible, 0),
  maximum indemnity). The total is the sum of the sites' net losses. A
  deductible stated only as text (`deductibleText`) is not calculated: the
  row and the total say so, and their net is too high to that extent.
- **What the event is** stands in the first line, in every row and, unless
  it is real, in the file name: real (radar), import (not checked by the
  app), SIMULATION (generated or drawn), HYPOTHETICAL (a real or imported
  storm that was moved). A footprint without times gets no date.
- The file carries source, method, data version, confidence and limitations:
  a stress-test estimate, not a reported loss, a reserve or a PML, on
  today's stock, values and contract terms, not those of the event day.
- Sites whose review status is "declined" count as on the card and are
  marked in the remarks. Times are in the time zone of the computer, which
  the file names.

**Moving an event.** Drag the handle in the middle of the event; the shift
is applied in kilometres on the ground at the event's centre latitude and
the impact is recomputed for the moved cells.

**Replay.** Between two 5-minute steps a cell is moved towards its track's
next centroid; a track whose last step is more than 5 minutes old is no
longer drawn as live. The swath so far, the track lines and the reached
locations stay on the map.

### Generated and drawn storms

Deterministic for a seed (Mulberry32), shown as "#seed" in the name
(`hail-sim 1.1`). A storm is a cell in 5-minute steps: an ellipse 1.7 times
longer than wide along the motion, whose width grows, peaks in the middle of
its life and decays (`sin(π f)^0.6`). The class follows the life stage
(above 0.75 large hail, above 0.45 hail, else mixture), capped by the
strength: moderate (hail, up to 6 km wide), severe (large hail, 10 km),
extreme (large hail, 16 km).

Four settings shape a storm: strength, direction of motion (free, default
55°, towards the north-east), speed (20–90 km/h, default 50) and duration
(30–240 min, default 120). A generated storm keeps its recipe (kind, seed,
place) while it is on the map, so changing a setting makes the same storm
again with the new value: same seed, same start point, track centre, drawn
line or aimed locations. The figures then answer "the same storm, but
stronger / turned / faster"; a new seed is drawn only by "Roll again" or a
new start. Saved, imported and real events have no recipe and do not react.

- **Storm day:** 1–12 storms, start times spread over three hours, each at
  70–130 % of the speed and 50–150 % of the duration (35–65 km/h and
  60–180 min at the defaults), common direction ± 10°, heading wandering
  ± 4° per step. Starts are drawn inside Germany, with southern starts
  weighted up to about three times northern ones (hail is more frequent in
  southern Germany; the weight is an app convention, not a climatology).
  At the default settings the storms equal those of `hail-sim 1.0`.
- **Storms on the portfolio:** each storm is aimed at a randomly picked
  location: after generation it is moved so that its cell a quarter to two
  fifths into its life lies over the location (up to 1 km to the side). The
  pick depends on the seed only, so the strength or direction can change
  without changing which locations are aimed at.
- **Start point:** one storm from a clicked point at the set direction,
  speed and duration.
- **Drawn track:** the cell moves along the clicked polyline at the set
  speed; the intensity stays at least 0.6, so the whole track hails.
- **Least favorable track** (`findWorstTrack`): a search for the straight
  track with the largest stress-test loss at the set strength, speed and
  duration (track length = speed × duration; reach as set on the event
  card). Candidates: through each of the 60 locations with the largest
  exposure in twelve directions 15° apart (a reversed track is the same),
  and through every pair of those locations that lie no further apart than
  the track is long, centred between the two. Each candidate is the storm
  that is shown for it (a cell along the straight line, intensity at least
  0.6, peak over the centre), so the loss reported is the loss on the card.
  The largest loss wins; ties go to more locations reached, then to the
  earlier candidate. The direction found becomes the panel's direction;
  turning it from there shows how much the loss depends on it. **A search
  over candidates, not a proven maximum and not a PML:** curved tracks,
  tracks between locations outside the 60, and tracks that fit no
  candidate direction are not examined; the event card says how many
  tracks were compared, and the evidence carries the same limitation.

Limitations: sizes, speeds and classes are typical values for central
European hailstorms, not fitted to observations; frequency and location say
nothing about how likely such a day is. The least favorable track says what
one storm of the chosen kind could cost at worst among the candidates, not
how often such a storm occurs.

### Historic storm days (DWD RADKLIM)

No open hail-track catalogue for Germany exists (see above). The app uses
DWD's radar climatology **RADKLIM YW 2017.002** (open data, 5-minute
precipitation on a 1 km grid, 2001 onwards) as a proxy. RADKLIM is a
precipitation product; its most intense convective cores mark severe
thunderstorms, which is where hail falls, but heavy rain without hail passes
too and hail in weaker cores is missed.

- Download: the month's uncompressed tar is indexed by HTTP range requests
  (one 512-byte header per day, cached 30 days); only the requested day's
  `.tar.gz` is fetched (10–35 MB) and streamed (one 2 MB grid in memory).
- Grid: RADOLAN polar stereographic projection (sphere 6370.04 km, true
  scale at 60° N, 10° E), 1100 × 900 km with 9° E 51° N at column 370,
  row 550, as in wradlib.
- Cores: 8-connected pixels with ≥ 6 mm in 5 minutes (≈ 72 mm/h, about
  53 dBZ by Marshall–Palmer), at least 3 pixels; outline = convex hull of the
  pixels; class from the core's maximum: ≥ 14 mm large hail, ≥ 9 mm hail,
  else mixture. The thresholds are an app convention, not a validated hail
  detection. Cores are linked into tracks like the radar cells.
- A loaded day is stored locally and replayed without a new download.

Check (14 November 2026, 28 July 2013, hailstorm "Andreas"): the strongest
cores of the day over Tübingen (15:00 UTC) and Reutlingen (15:10 UTC, large
hail class), none over Stuttgart, consistent with the reported track.

### Events from the radar archive and imports

Radar cells are linked into tracks step by step: a cell continues a track
when it lies within 12 km of the position predicted for it (KONRAD3D's own
+5 min centroid forecast, else the track's last motion) or its box overlaps
the track's last box; one missing step is bridged, matching is one-to-one,
nearest first. An event ends after 3 hours without any hail cell.

Imports: GeoJSON FeatureCollection of Polygon/MultiPolygon features in
WGS84, optional properties `time` (ISO or Unix ms; an ISO date or
date-time without a zone is read as UTC, which the evidence states; none →
a static footprint), `track`, and a class (`large`, `hail`, `mixed`, German names
accepted) or a hail size in cm (≥ 3 cm large, ≥ 1 cm hail; an app
convention). Outer rings only; limits 20 MB and 50,000 polygons. Source and
licence are the user's responsibility. Generated and drawn storms can be
saved; stored events live in `hail_event_imports`.

Further sources checked (14 November 2026): MeteoSwiss publishes its radar
hail products POH and MESHS as open data (Switzerland and border areas,
April–September); DWD's live radar composites include a hydrometeor
classification (`weather/radar/composite/hymecng`) and vertically
integrated ice (`vii`), but only for the last hours. Neither covers German
history; they are candidates for later work.

Deterministic tests: `shared/hail-events.test.ts`, `shared/hail-sim.test.ts`,
`event-export.service.test.ts` (files of real, simulated and moved events),
`hail-events.service.test.ts` (a synthetic KONRAD3D hail day through
parsing, archive, tracks, events and impact) and `radklim.service.test.ts`
(grid, file format, cores, tar streaming).

### As-if history (stress test)

The dashboard tile "As-if history" applies every **real** storm day stored
in the app to the locations shown: historic days from RADKLIM, the events of
the radar archive, and imported footprints that carry a time. Generated and
drawn storms and footprints without a time are left out. Code:
`shared/as-if-history.ts` (aggregation, ranking of days),
`main/services/hail/hail-history/as-if-history.service.ts` (reading the stored
events) and `components/dashboard/AsIfHistoryPanel.tsx`.

- **Impact** is the one of the replay: a location is reached when a cell
  outline passes within the reach chosen on the map (default 1 km); loss =
  today's exposure × damage rate of the worst class (`scenarioDamageHigh`,
  `scenarioDamageMedium`, `scenarioDamageLow`). The figure for a day equals
  the one the event card shows for that event.
- **One loss per location and day.** Events are grouped by the UTC day they
  start on. When several events of a day reach a location (the same storm in
  two sources, or two storms), it keeps the worst class.
- **Per year** the days are summed; the tile shows the worst day, the worst
  year and the sum over all evaluated days. A day that reached nothing still
  counts as evaluated.
- **Days worth loading.** There is no open catalogue of hail days (see
  above), and a RADKLIM day is a download of 10–35 MB, so the history covers
  only days that were loaded. "Propose days" ranks candidates: for each
  location the nearest DWD station within 30 km whose record reaches 2001 or
  later (at most 60 stations per portfolio, the ones serving the most
  exposure first); a day's rank is the exposure of the locations whose
  station observed hail that day. Proposed days are loaded one by one or
  five at a time; any other day can be entered by date.

Limitations, shown in the tile and carried as evidence with the result:

- Only loaded days are evaluated. A year without a loaded day is **not
  checked**, which is not the same as loss-free; the chart prints such years
  pale.
- The loaded days are chosen, not a random sample: **no mean annual loss, no
  return period and no PML** follow from them.
- Today's locations, stock and values are applied to past days.
- RADKLIM days are a precipitation proxy for hail; the station ranking ends
  around 2011 at most stations, so later storm days have to be entered by
  date; a station observation up to 30 km away is not a hit.
- Like a single hail event, it covers every analysed, located site, declined
  ones and new business included (`asIfSitesOf` in `shared/event-export.ts`);
  the "Declined sites" rule for the portfolio sums does not apply here.
- The as-if history never enters the hail EAL and changes no score.

The tile exports its days as Excel or CSV (IPC `report:asIfHistory`): date
(UTC), source, strongest class, sites reached, exposure, gross loss and the
ten largest losses by name, in Excel also the years, with the limitations
above. The file is computed again from the stored portfolio for the sites
the tile shows. It holds no net figure and no return period.

Check (20 November 2026, two lots in Dresden and one in Mannheim): the
stations proposed ten days between 2007 and 2010; of the six that were
loaded, 14 May 2007 reached both Dresden lots (class hail) and five reached
none.

Deterministic tests: `shared/as-if-history.test.ts`,
`as-if-history.service.test.ts` (stored days and the radar fixture through
the database) and `hail-history.service.test.ts` (station assignment).

## Lot boundary and vehicle detection

`desktop-app/src/main/services/imagery/detection.service.ts` runs a sliding-window
YOLO-ONNX detector over aerial imagery captured at `DETECTION_ZOOM`
(`shared/constants.ts`). Detection boxes are sanity-checked against
real-world vehicle size bounds (`VEHICLE_MIN_WIDTH_M`, `VEHICLE_MAX_LENGTH_M`,
`VEHICLE_MAX_ASPECT_RATIO`), converting model-input pixels to meters via the
capture's own ground resolution — this keeps the check correct regardless of
capture zoom, crop size, or edge-crop upscaling (a fixed pixel threshold
quietly miscalibrates whenever any of those change). `tiles.service.ts`
retries one zoom level down when a region doesn't publish imagery as sharp
as requested, so raising the capture resolution doesn't regress coverage in
lower-resolution areas.

The aerial paved-surface boundary candidate
(`surface-boundary.service.ts`) identifies a connected paved region and
returns its footprint as a low-confidence, reviewable candidate — never
treated as proof, per the provider pipeline in `boundary.service.ts`. The
footprint is built with a concave ("digging") hull
(`boundary-geometry.ts#nonConvexHull`) rather than a plain convex hull: a
convex hull bridges any concave notch (an L-shaped site, two separated
parking islands) with a straight edge, silently including whatever land
sits in the notch. Industrial sites are disproportionately non-convex, so
this was a systematic source of over-large, inaccurate lot boundaries there.
The digging hull only pulls a vertex inward when the point cloud's own
outline supports it, is validated against self-intersection, and falls back
to the plain convex hull otherwise — it can enclose less area than a convex
hull but never more, and never produces an invalid polygon.

Vehicle detection runs before the boundary: the georeferenced detections
are supporting evidence for the fused lot boundary (capped below the
confirmation threshold, damped outside the site's parcels, ignored on other
businesses' premises) and are afterwards clipped to the chosen boundary for
the count. See [boundary-model.md](boundary-model.md#vehicle-evidence-fusion-v4).

Since cascade v3 the boundary also uses official building footprints
(unbuilt area of a parcel, the showroom inside a vehicle outline) and keeps
densely packed roof decks in the vehicle count; the exposure area and the
vehicle count therefore change for sites whose boundary changed. See
[boundary-model.md](boundary-model.md#cascade-v3-november-2026).

A boundary is flagged for review by `shared/boundary-review.ts`. A human can
clear the flag in two ways: by editing the geometry (source becomes
`manual`) or by confirming the detected geometry as covering the lot, which
stores `confirmedAt`. Both mean the user checked it visually; neither is a
survey. A confirmation is kept in the limitations, and re-analysing the
location produces a fresh, unconfirmed boundary.
