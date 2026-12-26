# Vehicle model: the sealed test set

How the next vehicle model is tested on sites that were never used to train or
tune a vehicle model. The sites, the sample size and the analysis on this page were fixed before a
single image was loaded. Tools: `training/sealed.py` (draw, load, check) and
`training/sealed_score.py` (the one score). As of 2026-12-26: all 540 tiles are
loaded and passed the technical check (complete, right state, no blank parts,
licence); no site has been counted and no model has been scored on this set.

## What may be claimed

The claim is about the **total count**: over all vehicles on the sites, how
far is the model off, with a 95 % interval. It is always published next to
the **error per site**, which is larger, because errors of single sites cancel
in a sum. An error of 1 % per site is not claimed.

The smallest of the limits 1, 2, 3 and 5 % that contains the whole interval
may be named ("the total is within 3 %"). If the interval does not fit into
5 %, there is no such sentence. The interval itself is always published, so
nothing depends on which limit is named.

## How much counting a claim costs

A person clicks every vehicle in randomly chosen sections (64 x 64 m) of
randomly chosen sites. Simulated from the errors of the shipped model per
section on the 40 validation sites (4,254 vehicles), with a true bias of 0,
10 % of the sections counted twice, and a second look at every place where
person and model disagree. Times: 3 s per vehicle including the search, 8 s
per site, 4 s per section, 3 s per question.

The two values stand for the error spread measured today, part of which is
errors in the validation labels, and for 60 % of it, the expected share once
those are gone. The columns on the right give the chance that the interval
fits into the limit.

| Design                   | Minutes | Half-width of the interval | within 2 % |  within 3 % |
| ------------------------ | ------: | -------------------------: | ---------: | ----------: |
| 30 sites, 2 sections     |      68 |              2.7 / 1.9 pts |     1 / 18 |     22 / 69 |
| 45 sites, 2 sections     |     103 |              2.3 / 1.6 pts |     2 / 38 |     44 / 89 |
| **60 sites, 2 sections** | **137** |          **2.0 / 1.4 pts** | **7 / 56** | **64 / 97** |
| 90 sites, 2 sections     |     204 |              1.7 / 1.2 pts |    20 / 79 |    84 / 100 |
| 120 sites, 2 sections    |     273 |              1.5 / 1.0 pts |    39 / 91 |    95 / 100 |
| 16 whole sites           |     155 |              2.3 / 1.5 pts |     3 / 43 |     41 / 94 |
| 32 whole sites           |     310 |              1.7 / 1.1 pts |    20 / 85 |    86 / 100 |
| 200 whole sites          |  ~1,940 |              0.9 / 0.6 pts |   99 / 100 |   100 / 100 |

A claim of **1 %** would need all of the last row or more: about 32 hours, and
even then its chance is only 4 to 59 %. Sections of many sites beat whole
sites, because what the model does wrong differs between sections of one site
nearly as much as between sites.

The table assumes a model without bias. If it really counts 1 % too few, the
chances of the 60 sites are 10 / 49 for 2 % and 68 / 91 for 3 %; at 2 % too
few they are 3 / 10 and 38 / 54.

Not used, and why:

- **Clicks without a second look.** On earlier test sites a blind pass missed
  3.5 % of the vehicles. A perfect model would then seem to count 4 to 5 % too
  many, and the interval would hold the truth almost never.
- **Model counts on further sites** (prediction-powered estimates). They
  sharpen an estimate of how many vehicles there are, not of how wrong the
  model is, which is only visible where a person counted.
- **More sections where the model expects more vehicles.** It would save
  clicks, but the model would have to run on the set before the counting.

## The design

- **Sites:** 60, drawn at random from the public list in `datasets/`, per
  state in proportion to what is left there, at least 400 m from every
  training, validation and test site and from each other, and from every place
  where a vehicle model was tried or that this repository shows. 222 sites
  were eligible.
- **Sections:** 2 of the 9 sections of each site, at random.
- **Order:** random. Counting may therefore stop at 45 finished sites or
  later, as long as nobody has seen a result; only sites finished in the
  order of the list count.
- **Repeats:** 12 of the 120 sections are clicked a second time later.
- **Names:** the sites are called T001 to T060. Seed and sites are not
  published, because the list and the code are public and would give them
  away. Instead the SHA-256 of the complete draw is published below, before
  the images are loaded. It proves later that nothing was exchanged.
- **Closed:** the tiles lie outside every training folder. The scripts for
  training data, suggestions, previews and rented machines stop when they
  meet such a tile, by its name, its content or its place. No model and no AI
  looks at them before the score.

## The analysis

1. The person clicks without any suggestion. "Cannot tell" is an answer.
2. One finished model, chosen on the validation sites, with the confidence
   chosen there, runs once in the app's own pipeline. So does the shipped
   model, for comparison. The set is marked as used before the first tile is
   read; no second model is ever scored on it.
3. A click and a box are one vehicle when the click lies in the box or
   within 2 m of its centre, one to one. A place belongs to the section in
   which the box has its centre, or the click if there is no box.
4. Every place where the person, the new and the shipped model do not all
   agree is shown again as a plain question, in random order, with 10 % agreed
   places in between, and without saying who found it. The answer decides. A
   second box on the same vehicle (40 % of the smaller box) is a false count
   without a question.
5. Places nobody can tell are left out on both sides. Their number is
   published, and the bias if all of them were vehicles.
6. **Bias** = (boxes − vehicles) / vehicles, summed over all sections. The
   interval is that of a ratio with the sites as clusters (Student's t).
7. **Vehicles both missed** cannot be asked about. Their number is estimated
   from what each missed alone, and the lower end of the interval is moved
   down by four times that estimate, because hard vehicles are missed by both
   more often than chance.
8. **Error per site** is estimated from the spread between and within sites
   and published next to the error on whole validation sites.
9. Also published: missed and false counts, what the person missed in the
   blind pass, how far the two passes agree, the answers on the agreed
   places, the bias against the blind clicks alone, and the paired comparison
   with the shipped model.

The model may be released only if the interval of the total lies within 5 %,
the estimated error per site is at most 10 %, and it does not count worse than
the shipped model by more than 1 vehicle per site in the counted sections
(upper end of the paired 95 % interval). Origin of the weights and licences
are checked as before.

A model that is worse than planned is not changed and scored again. It is
published with its numbers or not at all, and a new set is needed for the
next one.

## Limits

- The interval holds the truth in about 91 to 92 % of simulated cases, a
  little less often than 95 %, and in about 75 % if person and model miss the
  same vehicles far more often than assumed.
- Two boxes of a model on one vehicle that hardly overlap become two
  questions, and both may be answered with "vehicle". In a rehearsal with
  made-up clicks this moved the result down by about 0.25 points. Known
  before the first real click; the analysis was not changed because of it.
- One person counts. Their idea of what is a vehicle is part of the result.
- Sites are left in nine states only: Baden-Württemberg, Bavaria, Berlin,
  Hesse, Lower Saxony, North Rhine-Westphalia, Rhineland-Palatinate, Saxony
  and Saxony-Anhalt. Berlin has one site and got none in the draw. The result
  says nothing about the other states.
- The result holds for the state orthophotos of the day they were loaded,
  not for archive or satellite images.
- About half of the eligible sites were seen by an AI in December 2026 when
  plot outlines were checked. No vehicles were counted there and no vehicle model
  was changed because of it.
- The error spread behind the table comes from 40 validation sites whose
  labels started from model suggestions.

## Commitment

Drawn on 2026-12-26, before any image was loaded. SHA-256 of the draw (seed,
sites, sections, order, repeats and the places kept away from):

`c03cd1003cf4689139dbdf79a3ccc5dbd0e641066ea84079910b1aebad6b3baf`

`sealed.py verify` recomputes it and the draw.
