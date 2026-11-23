# Lot detection: improvement plan for manual review

**Status:** Partly implemented. As of 18 October 2026: fusion is the default; site membership, search-area extension (P3), MultiPolygon (P2), vehicle evidence in the fusion (P5, vehicle part; fusion v4) and scoring of geocoding hits (P3) are implemented. Segmentation (P5), candidate variants/snapping (P4), the review flow (P6) and calibration (P7) are open. Section 3 describes the starting point of 14 September.  
**As of:** 14 September 2026; code base `9a7b085`.  
**Goal:** Detect operational areas more completely, take in neighbouring areas less often and markedly reduce the manual correction effort.

## 1. Recommendation and scope

For each part area, the next version should be able to answer: **Does this area belong to this site, what is the evidence, and where is its edge?** To this end, site assignment, geometry and uncertainty are improved together.

Three delivery stages that build on each other are recommended:

| Delivery stage               | Content                                                                                                      | Expected benefit; still to be measured                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| A — solid foundation         | Make the active engine visible, build a reproducible benchmark, fix geometry losses and source status        | Improvements reach the app and become measurable under identical conditions |
| B — better operational areas | Site assignment, part-area model, several candidates, section-wise cadastre snapping, fast manual correction | Fewer foreign car parks, fewer cut-off operational areas, less redrawing    |
| C — targeted image extension | Detect vehicles before the final boundary; segmentation as a separate experiment, integrated if it pays off  | Detect additional areas where OSM is patchy and the cadastre is weak        |

The actual effect is measured after each stage. The data available so far cannot yet show reliable full automation across Germany or any particular accuracy.

Implementation starts only after your review of this plan. The work packages below are a plan, not changes already made. Commit, push and publication are not part of writing this review document.

## 2. Domain definition

**Working assumption for review:** The target is the operationally used ground of a single dealership site. This includes the assigned buildings, display, storage, workshop, customer parking and internal traffic areas. Planted islands within the business can belong to it; sealing is not a precondition for belonging to the business.

Cadastral parcels remain a separate layer. Public roads, other businesses and common areas that cannot be assigned do not automatically belong to the operational area. A separate area across the road can belong to it if its assignment is evidenced. Other branches of the same company are not merged only because they have the same operator.

Four relations are recorded separately: geometric adjacency, physical connection, operational membership and legal parcel structure. A shared edge does not prove shared use; an internal fence does not necessarily separate two businesses.

For ambiguous cases there is a confirmed core area and separately marked possible extensions. "Unknown" is a valid result. Uncertain areas are taken into account in the scoring and offered specifically in the review.

## 3. What the current code actually shows

These findings come from reading the code. The active state of an installed app and the current availability of the cadastre services were not checked live for this plan.

| Finding                                                                                                          | Consequence for the plan                                                                        | Entry point in the repository                                    |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Fusion runs only with `boundaryEngine === "fused"`; the default settings do not set this value                   | First record the active engine and fallback reasons; establish the actual installed state       | `boundary.service.ts`, `settings.service.ts`                     |
| The public benchmark calls `detectBoundary(lat, lon)` without name and address                                   | The benchmark must also reproduce the production context                                        | `boundary/boundary-benchmark.run.test.ts`                        |
| The 17 public references come from OSM; OSM is also an input source                                              | Keep as a technical regression; add independent manual references for the quality statement     | `resources/benchmarks/`                                          |
| Assembly receives all surrounding OSM car parks and dealer areas as support                                      | Check site membership before extending                                                          | `boundary/fusion.ts`                                             |
| Assembly reduces MultiPolygons to the largest outer ring, whereas the area comes from the full union             | Geometry and area can diverge; keep all components and holes throughout                         | `boundary/parcel-assembly.ts`                                    |
| Map, image crop and evaluator also use only `coordinates[0]` in several places                                   | A type change alone is not enough; every consumer has to be migrated                            | `BoundaryLayer.tsx`, `tiles.service.ts`, `boundary-benchmark.ts` |
| Vehicle detection follows the boundary detection and the image crop derived from it                              | Move the context image and a first vehicle detection ahead of the final boundary choice         | `analyze.service.ts`, `detection.service.ts`                     |
| Missing image tiles are replaced with grey; the surface heuristic looks for grey areas                           | Pass a validity mask all the way to segmentation                                                | `tiles.service.ts`, `surface-boundary.service.ts`                |
| Fusion uses source diversity as `barrierSupport`; its `top2Margin` is set to 1                                   | Measure actual boundary support and genuine candidate competition                               | `boundary.service.ts`                                            |
| The showroom special rule is based on area; in the fusion path the footprint passed in is already the grown area | Carry building/ground semantics explicitly instead of using 1,000 m² alone as the dividing line | `boundary/fusion.ts`, `boundary/parcel-assembly.ts`              |

The historical findings "16 endpoints failed", "CQL filter ignored" and "Copernicus URL returns 404" remain dated observations about the requests tested. They imply neither that whole states are permanently unavailable nor that standard-compliant spatial WFS filters are impossible in principle. New sources are checked with documented control queries.

## 4. Define success before optimising

### Reference data and fair comparisons

1. Start with 40 pilot sites: successful and failed cases, different regions, small and large lots, several parcels, use of part of a parcel, foreign neighbouring car parks, separate site elements and sites without cadastre access.
2. For a wider release, extend to an initial 200 sites: 100 development, 40 calibration, 60 final hold-out. Pilot sites count towards development. Spatial groups and shared image crops each stay entirely within one split.
3. Aim for at least 15 spatially separate groups, at least five of them in the hold-out. Also report results by region, source coverage and difficulty. This sample gives first reliable indications, not yet proof of completeness for every state.
4. Create manual references following a written annotation guide. Document names, addresses, image date or unknown date, resolution and assignment evidence. Annotate 20 % twice and reconcile disputed cases. Mark visibly undecidable edge areas separately.
5. Draw reference polygons during annotation without a model prediction first. Report the existing OSM set and user-initiated corrections separately, because each has different biases.
6. Freeze the input sources per site with versions: raw data, normalised features, image crop, validity mask, provenance, time, query parameters and checksums. Storage and sharing follow the respective data rights. Customer geometries stay outside the repository in line with the existing project rule.
7. Replay all algorithms against the same frozen inputs. Also measure controlled outage scenarios. Log live availability separately; a change of source between two runs must not count as an algorithm gain.

Today's legacy state and today's fusion are both measured as the new baseline. The historical IoU of 0.331 is context, not a sufficient yardstick for the new version. In the context benchmark both engines receive the same names, addresses and coordinates; an additional coordinates-only run measures robustness when metadata is missing.

The final hold-out is opened only once the method is fixed. After an adjustment based on its results it becomes a development set; a new final statement needs new, untouched test cases.

### Proposed acceptance criteria

The figures are **proposed targets for your review**, not claimed results. Once the baseline has been measured they are fixed before any further optimisation.

Let `P` be the prediction, `R` the reference and `A` the area. Measurement is per site; portfolio figures are reported in addition to, not instead of, the per-site distribution.

| Criterion                  | Definition / proposed target                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Overall shape              | Mean error `1 − IoU` at least 25 % lower than for the better of the two current baselines                                                              |
| Missing operational area   | Mean of `A(R \ P) / A(R)` at least 20 % lower                                                                                                          |
| Additionally included area | Mean of `A(P \ R) / A(R)` at least 30 % lower; mark explicitly foreign operational areas separately                                                    |
| Cases already good         | At least 90 % of the cases with a previous IoU ≥ 0.85 lose at most 0.03 IoU                                                                            |
| Severe errors              | No new unmarked severe error in the test: more than 25 % missing or additional area, or a substantial wrong part of the site                           |
| Manual work                | Median time to an accepted boundary at least 30 % lower; the 90th percentile must not get worse                                                        |
| Automatic acceptance       | Target at least 60 % without a necessary geometric correction; report false automatic acceptances separately with sample size and uncertainty interval |
| Geometry                   | All stored results valid; area calculation, display, export and vehicle filter use the same complete geometry                                          |

Where the baseline error is zero, preservation applies instead of relative improvement. Boundary F1 at 2 m and 5 m, signed area error, the worst tenth and the result per case class complement the main metrics. Two metres is a measuring tolerance, not a promised positional accuracy of the aerial image. Unclear reference areas are evaluated separately as a sensitivity analysis.

Paired differences and uncertainty intervals computed by spatial group accompany every quality statement. If the data is too thin for a criterion, the rollout stays limited to a checked pilot. A low review effort must not come from silently accepted errors.

## 5. Target architecture

Processing gets one shared, versioned collection of evidence per site:

```text
Address / coordinates / existing manual inputs
                         ↓
Site candidates + bounded search area
                         ↓
OSM + cadastre + context image + source status
                         ↓
Buildings / parking areas / access roads / barriers / vehicle groups
                         ↓
Site membership per part area
                         ↓
Up to three plausible lot variants
                         ↓
Local boundary adjustment + full geometry check
                         ↓
Choice with uncertainty → targeted review → storage
                         ↓
Vehicles inside the confirmed area + existing risk calculation
```

Image segmentation is an optional supplier of part areas. It does not decide on their membership alone. The geometric core stays runnable without network and model calls. The existing provider architecture and the pure fusion core are reused.

The evidence holds stable feature ids, source family, query and observation time, quality, coverage, object type and assignment arguments. OSM features from Overpass and Nominatim do not count as independent confirmations when they share their origin. The same observation must not raise confidence more than once.

## 6. Work packages and their acceptance

### P0 — Current state, diagnostics and versions

**Work:** Check the installed build, active engine, stored analysis version and effective settings read-only. Store per result the requested and the actually used engine, the fallback reason, source status and parameter version. Make them visible in the diagnostics view. Correct outdated documentation. Version stored results and caches explicitly; offer to recompute old automatic results and keep manual boundaries.

**Deliverable:** Diagnostics report and reproducible calls for legacy/fusion with identical site context.

**Acceptance:** A test site can be explained down to the actual execution path. Missing setting, source error, stale cache and genuine geometric rejection can be told apart. No blanket activation of an unmeasured new engine yet.

### P1 — Reference set and deterministic replay benchmark

**Work:** Create the reference set from section 4, the snapshot format and the replay runner. Extend the benchmark with names, addresses, source status, new error metrics and separate outage tests. Output image overlays per site: reference, prediction, missing and additionally included areas.

**Deliverable:** Pilot data set, baseline comparison, error catalogue, runnable offline benchmark and a measuring sheet for manual editing time.

**Acceptance:** Repeated runs with the same inputs, parameters and versions give the same results. Both current engines are measured. References do not enter detection as additional features.

### P2 — Complete geometry and reliable source handling

**Work:** Introduce a shared type for `Polygon | MultiPolygon` with inner rings. Establish small central functions for area, bounding box, point membership, union, rasterisation and display. Move parsers, assembly, fusion vectorisation, map/editor, IPC, session storage, vehicle filter, roof evaluation, exports and benchmark to the complete geometry. Old polygon sessions stay readable; existing manual originals are kept.

For distances, snapping and image mapping, use explicit coordinate transformations with a metric working plane. Check WFS version, CRS, axis order, pagination, truncated responses and geometry validity. Merge errors are reported as an incomplete result. Area figures are computed from exactly the geometry that is output.

Distinguish source status: not queried, successful with data, successful but empty, partly delivered, temporarily failed, and not supported for this location. With spatially rounded cache keys, recompute point-related values such as `containsAnchor` for the current point. Cache keys also include the imagery provider configuration and the data/parser/model version.

**Deliverable:** A consistent geometry contract and checked source adapters.

**Acceptance:** Two separate areas and an inner hole survive loading, editing, saving, restart, image retrieval and export. Vehicles in the hole are excluded. Partly missing images have a validity mask and produce no asphalt evidence. Adapter control tests detect ignored filters and wrong axis order.

### P3 — Site membership and bounded part-area assembly

**Work:** Score geocoding candidates against the available site hint; ambiguous hits get uncertainty. Besides the address point, buildings or areas that are assigned with certainty can serve as starting points.

Part areas get traceable membership signals: name, operator, address, building use, entrance/access, internal connection and confirmed neighbouring parts. A foreign identity or separate operational access counts against membership. Missing tags stay unknown. Name variants are normalised; the same group name alone is not enough.

The part areas form a graph with separate relations for adjacency, access and operational membership. As a first step, a deterministic, bounded search with documented scores is enough. Every extension needs its own support; spatial proximity and grey pixels are not enough. Internal fences, green islands and aisles are handled by context. Building versus whole lot is determined semantically; the showroom area rule remains at most a weak prior.

Extend the search area in a controlled way when evidenced hints lie at the edge of the crop, at first at most twice and within an overall budget. Reaching the limit leads to "possibly incomplete". Query coverage and image crop grow consistently with it. Separate areas need stronger assignment and stay geometrically separate.

**Deliverable:** Membership scoring per part area including positive/negative reasons; improved assembly.

**Acceptance:** A dealership next to a supermarket, two neighbouring dealerships, a showroom on a large parcel, a private car park without tags and an evidenced outdoor storage area across the road are covered in the replay. Every added part of a site can be justified; no uncontrolled chain through an industrial estate.

### P4 — Candidate comparison and section-wise snapping

**Work:** Generate up to three different plausible geometries, for example the core area, the core plus a securely connected extension, and a variant with a separate storage yard. Remove duplicate candidates. Rank by membership, actually supported outline, counter-arguments and missing evidence.

Individual outline sections may move to cadastre, fence or road edges when distance, direction, local evidence and the overall geometry fit. Tolerances follow resolution and positional uncertainty; do not derive a blanket accuracy from the raster cell size. Limit displacement, area change and topology changes. If a section gets worse, return to the original section. Unevidenced gaps are not closed by a large hull.

`barrierSupport` then really measures the supported share of the outline. A candidate margin comes from competing results; missing alternatives do not automatically mean maximum certainty. Snapping is a controlled correction, not an independent new confirmation of the same evidence.

**Deliverable:** Justified variants, local boundary support, safe outline adjustment.

**Acceptance:** Use of part of a parcel stays part of a parcel. Small positional errors are corrected without taking in neighbouring areas. Holes, narrow access roads and separate components stay valid. The replay shows the isolated effect of snapping compared with P3.

### P5 — Vehicle and image evidence; experiment with a decision threshold

**Work:** Retrieve the context image before the final boundary and first run the existing vehicle model without a final boundary filter. Reuse the results including georeferencing; after the boundary choice, only assign them spatially. Deduplicate vehicles on overlapping tiles. If no real model is available, substitute estimates provide no vehicle evidence for boundary detection.

Vehicle groups can support additional parking areas. Empty parking areas are not penalised; foreign groups of parked cars have to pass the same membership check. No blanket lot hull is generated from vehicle groups.

Compare an optional segmentation prototype on the same images: today's surface heuristic, a variant with vehicle evidence, and a variant that also uses pre-trained segmentation. Certain operational areas serve as positive prompts, certain foreign areas as negative ones. Image age, clouds/shadows, tile quality and the actual ground resolution enter the scoring. Capture time and retrieval time stay separate.

SamGeo is a possible prototype adapter: the official documentation describes GeoTIFF segmentation, foreground/background prompts and vector export. Its suitability for the desktop and its accuracy on dealerships still have to be measured separately. Model version, weights, licence terms, run time, memory and package size are recorded before integration. [SamGeo documentation](https://samgeo.gishub.org/)

**Deliverable:** Reusable context inference and a comparison report with a clear decision on segmentation.

**Acceptance:** Vehicles outside the old boundary can prompt an evidenced extension. Empty lots and neighbouring car parks stay correctly handled. Segmentation is adopted only if, on the development/validation set, it lowers the remaining mean IoU error by at least another 10 %, does not increase severe misassignments and stays within the agreed run-time budget. The final hold-out stays closed until P7.

If the experiment fails on quality or desktop resources, delivery stage B continues with the useful vehicle evidence. Model training is a later option once there are enough curated examples; the small pilot does not justify a blanket promise of training.

### P6 — Review with a few targeted decisions

**Work:** Show the core area and disputed part areas differently. Offer the actions "belongs to it", "does not belong to it", add/remove part area, keep/create hole, plus the existing free editing. Highlight differences between up to three candidates directly; show the main reason for the assignment.

Store manual decisions with versions, the original, the result and undo. On recomputation they act as constraints; contradictions are shown for review. Keep "confirmed by the user" separate from model confidence. Update the vehicle assignment and affected derived values consistently from the confirmed geometry.

Corrections first form a local reference and rule set. Learning automatically from every edit is not part of the first version. Shared areas can explicitly stay undecided.

**Deliverable:** A usable review flow with lasting decisions and a correct follow-up analysis.

**Acceptance:** A wrong extension can be removed without redrawing; an evidenced outdoor storage area can be added. Undo, restart and a new analysis keep the decision. A counterbalanced comparison of the old and new interaction measures editing time and error rate; learning and order effects are taken into account.

### P7 — Calibration, overall acceptance and rollout

**Work:** Derive a review decision from misassignment, missing evidence, candidate competition, image quality and instability under small plausible input changes. Stability is a diagnostic feature, not proof of correctness.

Keep quality classes explainable at first. Use a percentage probability only once it has been calibrated on the separate calibration set against a clear event, for example "no substantial geometric correction needed". Expected IoU and the probability of an acceptable boundary must not be mixed. Report the automatic acceptance rate and the errors among accepted cases together.

Freeze the method, open the final hold-out, check the targets and look through the case overlays manually. By default, start with a shadow comparison: compute new results without replacing existing boundaries. Then a limited pilot, and default activation only after the acceptance has been passed. New versions must not overwrite confirmed manual boundaries. Engine and result version stay available for rollback.

**Deliverable:** Acceptance report, before/after cases, known limitations, resource measurements and a fallback path.

**Acceptance:** Targets from section 4 met, or transparently reported as not met; no release because of a better average with new severe errors. The built desktop app, not only the tests, shows the new engine and correct results.

### P8 — Additional data coverage as a separate track

**Work:** For regions with proven data gaps, search official SDI/INSPIRE catalogues and state portals. Check WFS or alternative officially offered downloads/API access against actual geometries. Assess DOP/orthophotos by coverage, date and resolution. Do not carry existing negative endpoint findings forward unchecked.

Every new adapter needs a positive site, a matching negative control area, a local positional check, a comparison of different BBOXes, CRS/pagination tests and documented terms of use. WFS filter support is checked per service and request form; the general interface reference is the [OGC WFS specification](https://www.ogc.org/standards/wfs/).

**Deliverable:** A verified source matrix with date, coverage, limitations and reproducible queries.

**Acceptance:** A new service delivers matching geometries in the replay and improves specific cases that were weak so far. A coarse raster layer on sealing would at most be context; it does not replace evidence of a parcel edge. P8 is not a precondition for delivery stage B.

## 7. Order, effort and responsibility

| Package                                   | Dependency                                              | Rough effort range in person-days                                  |
| ----------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------ |
| P0 Diagnostics                            | none                                                    | 1–2                                                                |
| P1 Benchmark and reference organisation   | P0                                                      | 3–5 plus annotation                                                |
| P2 Geometry and source status             | P0; tests from P1                                       | 4–7                                                                |
| P3 Site assignment                        | P1, P2                                                  | 4–7                                                                |
| P4 Candidates and outline adjustment      | P3                                                      | 3–5                                                                |
| P5 Vehicle context and segmentation trial | P1, P2; assignment from P3 for integration              | 4–7 for the experiment; if successful, another 3–6 for integration |
| P6 Review                                 | P2; final connection to P3/P4                           | 3–5                                                                |
| P7 Acceptance and rollout                 | P1–P4, P6; P5 if adopted                                | 3–5                                                                |
| P8 Source research                        | after error prioritisation from P1, can run in parallel | limit to 3 days at first, then decide on the results               |

Delivery stages A/B including acceptance: **21–36 person-days plus annotation**. P5 and P8 are additional, bounded work packages. These are planning estimates for implementation and checking by one experienced person, not a promised calendar duration. After P1/P2 the estimate is redone based on the actual breadth of the migration.

Technical implementation and benchmarks are with development. Domain boundaries, disputed reference areas and the final manual acceptance need a reviewer who knows the sites. For 200 references, reserve about 20–40 hours of annotation/reconciliation at first and correct the figure after the first ten cases. Waiting for external services or new imagery is not included.

Useful in parallel: annotation alongside P2; the P5 prototype and the review interface once the geometry contract is fixed; P8 once the regional error picture is known. The critical path is P0 → P1/P2 → P3 → P4 → P7; P6 has to be integrated before P7.

## 8. Run time, desktop operation and verification

**Proposed budgets for review:** On documented reference hardware, at most 15 seconds at the 95th percentile for geometric detection with inputs already loaded; with a fresh retrieval, a traceable vector/fallback state after 60 seconds at the latest; limit optional image refinement to 120 seconds in total. Budgets are measured in P1 and fixed before integration. GPU availability is not assumed.

All providers share one overall time budget. Mirror switches and retries must not multiply it; subtasks must be cancellable. Tile count, pixel count, search area and parallel sites are limited. Inference runs outside the UI thread. Tile-wise processing avoids huge images between distant parts of a site. Progress, cancellation and partial results are visible in the desktop app.

The production integration of a segmentation model needs evidence on macOS Apple Silicon/Intel and Windows x64, or an explicitly reduced feature set with a vector fallback. Python prototype, ONNX port and a model shipped in production are separate milestones; a portable model integration is not simply assumed.

Targeted tests cover the specific error classes: point on a road, wrong geocoding hit, two businesses on one parcel, one business on several parcels, corner contact, genuine shared edge, narrow gap, internal gate, MultiPolygon, hole, partial WFS download, ignored filter, missing image tile, stale cache, empty lot and missing vehicle model.

The existing CI checks also apply: typecheck, lint, tests/coverage, build, desktop smoke test and dependency audit. Offline replays can form CI gates; public geodata services stay outside deterministic CI gates. Before publication, packages and a complete flow from import to export are checked on the target platforms.

## 9. What to decide in the review

The recommendations below make the plan executable. Deviations can be recorded here before implementation starts.

| Decision               | Recommendation                                                                                     | Your comment |
| ---------------------- | -------------------------------------------------------------------------------------------------- | ------------ |
| Domain target boundary | Operationally used single site including its buildings/green islands; cadastre separate            |              |
| Separate part areas    | Allow with evidenced site membership; no connecting hull across roads                              |              |
| Ambiguous shared areas | Mark them and have them confirmed specifically                                                     |              |
| Priority               | Reduce wrong neighbouring areas more strongly, while measurably lowering missing operational areas |              |
| Scope of delivery      | Plan A/B firmly; P5 as an experiment with a measurable entry threshold                             |              |
| Compute                | Local desktop as the basis; no GPU or cloud dependency assumed                                     |              |
| Reference data         | 40 pilot cases; before a wide release, 200 curated cases and an independent hold-out               |              |
| Additional sources     | Time-box P8 and prioritise it by error region                                                      |              |
| Automatic activation   | Only after shadow comparison, pilot and passed acceptance criteria                                 |              |

**Review result:** ☐ approved · ☐ approved with changes · ☐ revise  
**Notes:**

---

## 10. Evidence and entry points

The code findings refer to `9a7b085` and the following files at that commit (several of them were removed later):

- [Engine and candidate selection](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/main/services/boundary.service.ts)
- [Fusion core](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/main/services/boundary/fusion.ts)
- [Parcel assembly](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/main/services/boundary/parcel-assembly.ts)
- [Evidence retrieval](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/main/services/boundary/evidence-sources.ts)
- [Cadastre adapter](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/main/services/alkis.service.ts)
- [Analysis flow](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/main/services/analyze.service.ts)
- [Image retrieval](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/main/services/tiles.service.ts)
- [Surface heuristic](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/main/services/surface-boundary.service.ts)
- [Data model](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/shared/types.ts)
- [Map and editor](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/renderer/src/components/map/BoundaryLayer.tsx)
- [Benchmark runner](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/main/services/boundary/boundary-benchmark.run.test.ts)
- [Benchmark metrics](https://github.com/JanisKre/DealerShipRiskMappingApp/blob/9a7b0859f52057580ec2dfb1d5396a3f335c740a/desktop-app/src/main/services/boundary-benchmark.ts)
- [Existing model documentation](boundary-model.md)

External references were consulted for the plan on 14 September 2026. They document available interfaces and tools, not the quality of a dealership detection that has not been implemented yet.
