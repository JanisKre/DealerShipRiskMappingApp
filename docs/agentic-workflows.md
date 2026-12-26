# Workflows from import to decision

The app carries a portfolio from the import to the underwriter's decision:
it says what is still open, does the parts fixed rules can do, and puts
everything that needs judgement in front of a person. Every step works
without AI. How the AI layer itself behaves is in
[ai-features.md](./ai-features.md).

## Rules for every workflow

- **A person decides.** No rule, model or connected program accepts or
  declines a risk, marks a location as reviewed, changes parameters or deletes
  a location.
- **Boundaries, vehicle counts and dealership replies are decided one by one**,
  never as a group.
- **Changes are proposed, not made.** A proposal names its source (rule, AI,
  another program), the reason and the value it was made for.
- **Nothing resumes by itself.** After a restart a run is paused until the
  user resumes it.
- **The app sends nothing to a dealership.** It opens the user's own mail
  program and reads no mailbox.

## Work status

The dashboard shows how many locations are ready for a decision and one button
per open step (`src/shared/readiness.ts`):

| Step         | Counted here                                                       |
| ------------ | ------------------------------------------------------------------ |
| `locate`     | Imported rows whose address was not found                          |
| `analyse`    | No result yet, or the analysis failed                              |
| `boundaries` | The lot boundary is in doubt, or an edited outline is not saved    |
| `review`     | Other open review points (image, hand count, underwriting notices) |

A location is counted once, under its first open step, so the steps and the
ready ones add up to the total. "Ready" means a result without an open point;
it says nothing about whether the risk is a good one. A missing sum insured or
deductible is mentioned but does not hold a location back, because the app
cannot tell whether the contract has one.

## Goal

"Set a goal" in the work status limits the work to a part of the portfolio
(`src/renderer/src/components/work/GoalDialog.tsx`, `src/shared/goal-work.ts`).
There are two ways to set it:

- **From the dashboard filter**, without AI: every step for the filtered
  locations.
- **From one sentence** ("get the new business in Munich ready for my
  review"), with a measured AI model. The model picks from the app's six steps
  and its filter fields and does nothing else. A sentence that asks for
  something left to a person gets no step.

The dialog shows the selection as chips, how many locations it covers, and what
is open there per step, counted by the app. Nothing starts until the user
starts a step; the step then shows only these locations, and closing it leads
back to the goal. Open steps the sentence did not name are listed separately,
so a wrong translation hides no work. Locations without a hail zone are named
when the goal filters by zone. The locations are fixed when the goal is set;
the goal is forgotten when the app closes or another portfolio opens.

## Runs

A run (`src/shared/agent-runs.ts`) is stored with the portfolio: what was
started and by whom, how far it got, which locations failed and why, and the
requests, images and tokens really sent to an AI provider. Resuming looks at
what is open now, not at an old list. A location is tried at most twice in one
run, and only when the cause was temporary. The last 50 runs are kept.

## Proposed changes

Proposals (`src/shared/proposals.ts`) cover addresses, contract fields, what a
dealership states about its site, and a new analysis. Accepting one stores the
value before it, so it can be undone. A new analysis cannot be undone. When the
current value has changed since the proposal was made, it is out of date and
can no longer be accepted. Another program can add proposals through
`propose_change` ([agent-protocols.md](./agent-protocols.md)); only the app
window can accept them.

## Clearing addresses

For rows without a place the app tries the repair rules of the import, then the
business by its name in the town of the file
(`src/renderer/src/lib/locateRun.ts`). Every hit is a proposal. Corrections that
change only the spelling can be accepted together; all others singly. The AI is
asked only for what is left, after a click.

## Checking boundaries

The boundary sheet shows one uncertain outline after the other on its aerial
image, highest hail EAL first, to confirm, redraw or skip. Skipping leaves the
point open.

## Messages to dealerships

A message (`src/shared/dealer-case.ts`) is a draft, sent, answered or done. The
user marks it as sent; an answer is due after 14 days unless another day is
picked, and an overdue one comes back to the work status. A pasted reply can be
sorted by the AI; what it reads as a statement becomes a proposal with the
dealership's own words next to it.

**Hail watch** (`src/renderer/src/lib/hailWatch.ts`). When the local radar
archive shows a finished hail event of the last 14 days near a location of the
existing business, the app drafts a letter. It does so only for the classes
hail and large hail, not for the rain-hail mixture, which in the cold season is
mostly graupel. Radar shows where hail was likely, not damage. It works only
while the app is open and the radar archive is switched on.

Address and reply are treated like notes: files for others leave them out
unless notes are included on request.

## Decisions

The decision dialog goes through ready locations that have no decision, or one
from before a renewal changed the contract data
(`src/shared/decision-list.ts`). It shows the figures and notices and
recommends nothing.

## Renewal

Updating a portfolio from a new file saves the previous state first and then
keeps a list of what is left: addresses, analyses, boundaries, notices, the
comparison with the previous state, decisions. Its progress is read from the
portfolio. Locations the file does not name are removed only if the user
ticks them in the import; the others are listed. The
comparison names what else changed next to the figures (risk model, parameters,
boundary, image, hand count, vehicle value), so a change is not read as a
change of the risk.

## Measured before trusted

An AI answer may sort, preselect or be accepted in a group only after a
measurement supports it.

- **Boundary second opinion.** The boundary sheet counts how often the AI's
  stored answers agreed with what a person then decided
  (`src/shared/boundary-agreement.ts`). Reviewers have usually read the answer
  before deciding, so this is an upper bound, not an accuracy. Nothing is
  sorted by it.
- **Goal in one sentence** (`src/shared/goal-plan.ts`, `translateGoal`). The
  bar was set before any model was scored: clearly better than the keyword
  rules, and a refusal of all 8 sentences that must get no step.

  | Planner (26 invented cases)         | Right | Refused, of 8 |
  | ----------------------------------- | ----- | ------------- |
  | Fixed list of steps                 | 1     | 0             |
  | Keyword rules without AI            | 16    | 6             |
  | `claude-opus-5-6`, 26 December 2026 | 25    | 8             |

  The one miss (`gp17`, French, "ready for the decision") left out the last
  step, the decisions; it named no wrong one. Limits: one run of one model
  on 26 sentences written by the same author as the prompt, so the figure
  is likely better than on real sentences, and 8 refusals in a row do not show
  that a refusal never fails. Other providers and local models are not
  measured, so the sentence is not offered with them.

  To offer another model: run `npm run eval:ai -- --tasks goalPlan` with it,
  and add it to `GOAL_PLAN_SCORES` when it passes the same bar. A test compares
  the prompt with the one that was scored; changed wording needs a new
  measurement.
