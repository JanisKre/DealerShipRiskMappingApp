# Optional AI features

The app works completely without AI. Every feature below is first a fixed,
rule-based function that is always available; an AI provider (Anthropic,
OpenAI, Google Gemini, a custom URL or a local runtime) only adds a layer on top that
**explains, orders or proposes**. Without a configured provider the AI
buttons are not shown and nothing is sent anywhere.

Rules every AI layer follows:

- **No figures from the model.** Amounts, EALs, counts and dates are computed
  by the app. Explanations receive them as fenced facts and may only quote
  them; notes with amounts or percentages are discarded.
- **Only actions the app already has.** The AI picks among existing controls
  (re-analyse, correct a boundary, apply a column assignment, apply a
  scenario). Anything with an effect waits for the user's click.
- **Validated answers.** Structured answers are parsed with Zod in the main
  process, unknown ids, tools and fields are dropped, and a broken answer is
  sent back once for a correction (`completeJson` in
  `src/main/services/ai/llm-agents.service.ts`). If it still fails, the fixed
  result stays.
- **Data minimisation.** Underwriting notes never leave the app. What each
  feature sends is listed below and in `PRIVACY.md`.
- **No native tool calling needed.** Planning is a JSON answer, so the
  features also work with local models.
- **Room for reasoning.** Current Anthropic, OpenAI and Gemini models think before
  they answer and the provider counts the thinking against the answer's
  limit. Their requests get 4 096 extra tokens; an answer cut off before
  its first character, or after visible reasoning (local models), is asked
  for once more with 12 288 more (`chatComplete`/`chatCompleteStream` in
  `src/main/services/ai/llm.service.ts`). A Claude refusal ends the request
  with an error, so the fixed result stays.
- **Waiting is visible.** While a request runs, chat, explanations, memo and
  dealership reply show the seconds. "The model is thinking" appears in
  streamed answers when the provider reports reasoning (Claude, Ollama,
  LM Studio, llama.cpp); OpenAI and Gemini do not report it on the interface
  the app uses. The reasoning itself is never shown: its figures are not
  checked against the app's data.

| Feature                        | Without AI                                                                                                                                                                                                                                                              | Optional AI layer                                                                                                                                                                                                                                                    | Sent to the provider                                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Review queue                   | Open review points by hail EAL; fixed recommended action per reason (correct boundary, re-analyse on newer imagery, read underwriting notices) with its button in the review strip                                                                                      | "AI order" (`llm:reviewPlan`) reorders the queue and adds a short note per location                                                                                                                                                                                  | Opaque id, reasons, hail zone, EAL rank, image age, boundary source and confidence, vehicle source. No names, addresses, notes or amounts |
| Change report (dashboard tile) | On request: newer imagery sharp enough for vehicle counting (0.25 m or finer, captured after the counted image), radar hail cells within 1 km after the analysis date, open review points                                                                               | "Summarise" (`llm:stream`, `explain`/`changes`)                                                                                                                                                                                                                      | The computed report lines (location names, dates, counts)                                                                                 |
| Chat                           | Detail dialog shows evidence, sources and limitations                                                                                                                                                                                                                   | Before an answer about a named or the selected location, `llm:chatTools` picks up to five read-only lookups (evidence, DWD station hail history, radar hail, imagery); the app runs them and passes the results to the chat                                          | Location ids and names for the planner; the lookup results (no notes, no street address) for the answer                                   |
| Import                         | Columns the parser does not recognise can be assigned by hand to an unfilled field; the file is parsed again; the assignment is remembered for files with the same headers                                                                                              | "AI suggestion" (`llm:columnMapping`) prefills the assignment                                                                                                                                                                                                        | Column names and local type hints only (text, number, amount, latitude, longitude, postcode, URL, yes/no). Never a cell value             |
| Scenario                       | Draw a corridor on the map                                                                                                                                                                                                                                              | One sentence → `llm:scenarioDraft` extracts places, width and intensity; the app geocodes and shows the draft before applying it                                                                                                                                     | The sentence                                                                                                                              |
| Questions for the dealership   | Fixed questions picked by rules (always; estimated stock; hail zone 4+; boundary to check; old image), copied as text                                                                                                                                                   | "Write as a message" rewords the same questions in the same order                                                                                                                                                                                                    | Dealership name and the question text                                                                                                     |
| Portfolio comparison           | Location-by-location diff incl. added and removed locations (`shared/portfolio-diff.ts`)                                                                                                                                                                                | "Explain the changes"                                                                                                                                                                                                                                                | Totals and the 15 largest changes (names, vehicles, EAL, zone)                                                                            |
| Weakest assumptions            | "Schwächste Annahmen" in the detail dialog: fixed rules rank where the result is most likely wrong (no count, fallback boundary, old image, untypical stock, estimated zone, placeholder parameters) and in which direction (`shared/assumption-challenge.ts`)          | "Write the counter-argument" (`llm:stream`, `explain`/`challenge`) words the same points                                                                                                                                                                             | Location name and the listed weak points. No amounts                                                                                      |
| Memo with checked figures      | The EAL derivation, sources and limitations in the detail dialog                                                                                                                                                                                                        | `llm:evidenceMemo` writes a note; every number in it is checked against the app's facts and sentences with any other number are removed before display (`shared/evidence-memo.ts`, `shared/number-check.ts`)                                                         | Location name, the numbered facts (vehicles, zone, EAL, exposure, boundary source, dates) and the weak points. No notes                   |
| Aerial image check             | Vehicle count, boundary and imagery details in the detail dialog; the dealer question on hail protection                                                                                                                                                                | `llm:siteCheck` (vision model): hail nets, canopies, parking structure, share in the open; optionally on up to four archived images for "since when"                                                                                                                 | The aerial image of the lot with the boundary drawn on it. No name, no address                                                            |
| Site questions                 | A checklist per location (hail nets, canopies, parking deck, share in the open, boundary, construction, dealership visible), answered by the underwriter or as the dealer states; filter, export and dealer questions use it ([site-questions.md](./site-questions.md)) | `decisions:answer`: a decision API (OpenAI, Google, SystemOne) or an open model in a local Ollama answers with probabilities; the AI model answers in words. Probabilities are shown only after thresholds were measured on your own answers                         | The aerial image of the lot with the boundary drawn on it. No name, no address. Nothing with a local engine                               |
| Boundary second opinion        | Boundary review flags and manual correction on the map                                                                                                                                                                                                                  | `llm:boundaryOpinion` (vision model): plausible, too large, too small, wrong place                                                                                                                                                                                   | The aerial image with the boundary drawn on it                                                                                            |
| Dealership reply               | The underwriter reads the reply and writes notes                                                                                                                                                                                                                        | `llm:questionnaireAnswers` assigns passages to the questions; only answers whose quote is literally in the reply are shown (`shared/questionnaire-answers.ts`); what it reads as a statement about the site becomes a proposed change the underwriter accepts singly | The questions asked and the pasted reply                                                                                                  |
| Photos in the reply            | The underwriter looks at the photos                                                                                                                                                                                                                                     | `llm:replyPhotos` says per photo what it shows about hail protection, covered spaces and changes (`shared/reply-photos.ts`); up to four photos, needs image input                                                                                                    | The fitting questions and the photos, scaled down and without metadata (place, time, device)                                              |
| Event watch                    | Locations a real hail event reached, as a list to copy (`shared/event-notice.ts`) with address, contract number, time and distance, and as an Excel or CSV file                                                                                                         | "Draft a message to the dealerships" (`llm:stream`, `explain`/`eventNotice`)                                                                                                                                                                                         | Event name, location names, dates, hail class, distance. No amounts, addresses or contract numbers                                        |
| External lookups in the chat   | —                                                                                                                                                                                                                                                                       | With a connected MCP server, `mcp:chatLookup` picks up to two read-only tools                                                                                                                                                                                        | The question and the tool descriptions to the AI provider; the tool arguments to that server                                              |
| Portfolio questions            | Dashboard filters and the table give counts and sums over every location                                                                                                                                                                                                | For a question over the whole portfolio, `llm:portfolioQuery` translates it into a validated filter and aggregation; the app computes it over every location, shows it as chips with the figures and flags numbers in the answer the result does not back            | The question, the number of locations and the listed sales partners, sub-portfolios, groups and towns (fenced). No amounts                |
| Goal in one sentence           | The same list of steps for the locations of the dashboard filter                                                                                                                                                                                                        | `llm:goalPlan` translates the sentence into steps the app has and a filter; the app counts what is open, and the user starts every step ([agentic-workflows.md](./agentic-workflows.md#goal)). Only with a model that passed the evaluation set                      | The sentence, the number of locations and the listed sales partners, sub-portfolios, groups and towns (fenced). No locations, no amounts  |
| Screening run                  | Analysis of every location without a result, then the review queue with a summary of what needs a human                                                                                                                                                                 | Optionally the AI site questions in between, within a budget (see "Screening run")                                                                                                                                                                                   | As for the site questions                                                                                                                 |
| Report commentary              | The site report shows the derivation, sources and limitations                                                                                                                                                                                                           | A checked memo can be taken into the site report, labelled as AI-generated (see "Report commentary")                                                                                                                                                                 | Nothing beyond the memo                                                                                                                   |

How these features fit into the way from import to decision (work status,
runs, proposed changes, messages to dealerships, renewal) is in
[agentic-workflows.md](./agentic-workflows.md).

## Address repair at import

Rows of an import file that the geocoder does not find get a repair in
two steps (`src/shared/address-repair.ts`,
`src/renderer/src/components/upload/rowRepair.ts`):

1. **Fixed rules, no AI.** While "Check addresses" runs, a row that is not
   found is tried again with: spaces and commas tidied and "D-" before the
   postcode removed; abbreviations written out (Str., Pl., Gewerbegeb.,
   Ind.-Geb., Bhf., a. M.); a house number glued to the street separated
   ("Hauptstraße12" → "Hauptstraße 12", "4 b" → "4b"); postcode and town
   put in order ("München 80331", "80331, München" → "80331 München");
   then the first number of a range ("12-14" → "12"); and last umlauts for
   ae/oe/ue after a consonant ("Muenchen" → "München"; names such as Soest
   or Kevelaer are left to the geocoder to refuse). The candidates are
   geocoded in this order; the first one found is the suggestion.
2. **Optional model suggestion** (`llm:addressRepair`) for rows still not
   found. It sends the address text and an opaque row id only (fenced as
   `<addresses>`), at most 50 rows per request. A model on this computer
   (local provider, or a base URL on localhost, but not an Ollama cloud
   model; under the policy `local-only` nothing else is possible) is asked
   directly. A cloud
   provider is asked only after a tick in the preview that names its host
   and says that the addresses are sent; the tick holds for this import
   and is checked again in the main process against the provider's origin
   (`ADDRESS_REPAIR_CONSENT_REQUIRED`). Answers for unknown rows, a changed
   postcode or another place are dropped (`cleanRepairSuggestions`).

Every suggestion is shown per row as a change (file address struck
through, corrected address, the geocoder's hit) and changes the row only
on "Übernehmen". A suggestion is kept only when the geocoder found the
corrected address and not under another postcode. "Verwerfen" drops it
for the rest of the import.

## Review points from observations

Three review reasons rest on stored observations instead of the app's own
checks. The model only supplies the observation (a site answer with model,
engine, time and image date); the rule that turns it into a review point is
code with tests (`src/shared/review-signals.ts`), and the line in the review
strip says that it rests on an AI observation and names model and date.
They count in the one review count of the map and the dashboard
(`buildReviewQueue`).

- **"Grenze passt laut Bildprüfung nicht"**: the answer shown for
  "Does the lot boundary fit?" is a model's "no" (the boundary second
  opinion files "too large", "too small" and "wrong place" as "no"; a
  decision engine's probability is read with the default thresholds). A
  person's answer wins; a boundary changed or confirmed after the model
  answered ends the point.
- **"Luftbild unbrauchbar"**: the newest model run that judged the image
  (aerial image check or site questions) found it unusable. It counts only
  while the analysis counts on an image of the same date.
- **"Abweichung zur Handzählung"** (no AI): on an image of the site's
  series that the user counted by hand, the vehicle detection is off by more
  than 20 % of the hand count, the tolerance of the series validation
  ([stock-over-time.md](./stock-over-time.md), "Validation"). The hand counts
  are copied into the site after each hand count and each scan.

A location marked as reviewed comes back into the queue when an observation
newer than the review arrives. None of the three changes a count, a
boundary or the hail EAL.

## Portfolio questions

The chat sees a sized excerpt of the portfolio, so a question about all
locations ("how many sites in hail zone 4 or higher are new business?",
"hail EAL per sales partner", "the five highest exposures") goes another way
(`shared/portfolio-query.ts`):

1. A question that looks like a count, sum, grouping or ranking (fixed
   word list in German, English and French) is sent to
   `llm:portfolioQuery`. The model answers with a query or with none. The
   query is checked with Zod against an allowlist: the dashboard filter
   fields (hail zone range, business, sales partner, sub-portfolio, group,
   town, postcode prefix, boundary to check), an analysis status, one measure
   (count, hail EAL, exposure, vehicles), an optional grouping by a dashboard
   dimension and an optional top list of at most 25. Unknown fields are
   sent back once for a correction; the listed spelling of a name is used.
   Imported names reach the prompt only inside a fence.
2. The app computes the result over every location with the dashboard's own
   filter (`applyFilter`). A location without a vehicle count has no hail
   EAL and is left out of a sum, not counted as 0; the result says how many.
   Declined locations are in the counts but in no sum of an amount, also
   with their number.
3. The chat shows the applied filter as chips, "x of y sites" and the
   computed figures above the answer, and passes the same figures to the
   model as a lookup.
4. Once an answer is complete, its numbers are checked
   (`shared/number-check.ts`): against the computed result when there is
   one, otherwise against the portfolio data and lookups the app gave the
   model and what the user wrote, never against earlier answers. Numbers
   found in neither are named under the answer. The result of the check is
   stored with the message, so it is still there when the conversation is
   opened again; it is not sent to a provider.

Any failure (no AI, a refused or broken answer, the stop button) leaves the
ordinary chat answer. The translation is part of the evaluation set.

## Screening run

"Screening up to review" in the dashboard's actions menu (and the
`run_screening` tool of the agent gateway) runs a fixed pipeline, not an
agent loop (`shared/screening-run.ts`, `renderer/src/lib/screeningRun.ts`):

1. analysis of every location without a result (an interrupted import
   first; locations whose analysis failed before are left to the user);
2. optionally the AI site questions for analysed locations without this
   engine's answers, highest hail EAL first, only when an engine is set up,
   the AI policy allows it (`off` skips it, `local-only` lets only a local
   engine through) and, for the app's own AI, the connection test did not
   find that the model cannot read images;
3. the review queue, built by the same rules as "Start review";
4. a summary of what needs a human: locations with open review points by
   reason, failed analyses, rows still waiting, and locations the AI step
   did not reach and why.

Stop rules of the AI step: at most 50 requests and 50 aerial images per
run, a stop after three failed locations in a row, and an immediate stop on
a policy block. The three limits are settings (AI tab, site questions card,
"Screening bis zur Prüfung: Grenzen für die KI"; 1–500 requests, 1–500
images, 1–20 failures, `shared/screening-budget.ts`). The machine-wide
policy can lower each of them (`screeningRun` in the
[administrator guide](admin-guide.md#keys)); the run uses the lower value
and the settings name the cap. The run's dialog shows the limits that
apply. The run stops between locations when the user (or
`stop_analysis`) stops it. Without AI the run does steps 1, 3 and 4. The AI
decides nothing: its answers become review points through the same fixed
rules as answers asked by hand.

## Report commentary

The memo with checked figures can be taken into the site report with "In
Bericht übernehmen". The app stores the sentences that passed the figure
check with the model, the prompt id, the date written, the date approved and
the time of the result they describe (`aiCommentary` on the location,
`shared/report-commentary.ts`). The site report prints them under their own
heading, labelled as AI-generated, with model, prompt id and dates and the
note that the figures were checked but the wording is the model's. Before
printing, the sentences are checked against the current figures again;
after a re-analysis the commentary is marked outdated and left out of the
report until a new memo is taken. "Remove from report" deletes it.

## Cancelling and site ids

The memo, the dealership reply, the column suggestion and the portfolio
question can be cancelled while they run (`llm:cancel` with the request id
the renderer chose; the main process aborts the provider request, which is
filed as aborted). The explanation streams already stop with their button.
Site questions (`decisions:answer`) and the explanation streams started from
a location's detail dialog file their record-book entries under that
location's id.

## AI record book

Every request to an AI provider is written to a local table (`ai_log`): time,
the feature that asked, provider, model, destination host, whether the
destination is this computer, duration, status, and the request and answer
text (each cut at 20 000 characters; images are counted, never stored). For
model governance each entry also carries, when known:

- the model id the provider reported in its answer (`resolved_model`; an
  alias such as `gpt-4.1` resolves to a dated snapshot), next to the
  configured one;
- input, output and cached input tokens as the provider reported them
  (Claude: uncached rest plus cache writes plus cache reads);
- a prompt-template id with version (`evidenceMemo@1`,
  `portfolioChat@2`, `probe/json@1`, …; bumped when a template changes)
  and a 16-hex SHA-256 of the system prompt as sent;
- the location id for site features (memo, aerial image check, boundary
  opinion, dealership reply, site questions, explanations from the detail
  dialog).

Calls of the agent gateway's tools are filed too, as `kind = 'tool'`
(feature `gateway:<route>:<tool>`, the caller in `resolved_model`, the
argument summary, the result size, never the result). Calls of the chat to
MCP servers the user connected are filed with their arguments and the
answer, because they carry data off the app (feature `mcp:<tool>`, provider
`mcp-server`).

Retention is set in **Settings → AI → AI record book**: 1 000, 5 000
(default), 20 000 or 100 000 entries and optionally a maximum age in days; older and
surplus entries are deleted on each new entry. The entry limit applies to
gateway calls and to everything else separately. The same card lists the
entries, exports all of them as JSON or as CSV (semicolon-separated, UTF-8
with BOM, every field above as a column; cells that a spreadsheet would read
as a formula are prefixed with an apostrophe) and clears them; clearing leaves one entry that records when and how many entries
were removed. The record can be switched off. The diagnostics report does
not contain it. Chat answers carry the model that wrote them, and the
memo and the dealership-reply notes name it in their heading.

## Requests, retries and cost

- One retry after 1 s on HTTP 429, 503 and 529 (Anthropic's "overloaded"),
  never after a timeout. Every provider call takes an `AbortSignal`; the
  streams (chat, explanations) stop when the user cancels.
- JSON agents ask for temperature 0.1, but only from custom and local
  servers: Anthropic's current models and OpenAI's reasoning models refuse
  a sampling setting, so none is sent to them.
- **Structured outputs.** OpenAI, Claude, Gemini, custom servers and Ollama models
  on this computer get the answer's JSON schema with the request
  (`answer-schema.ts` derives a strict one from the Zod schema; optional
  fields become nullable). Ollama's cloud does not support it. A schema with
  free keys has no strict form and is left out. The Zod check in the app
  stays the one that counts.
- **Effort.** Claude, Gemini and OpenAI's own API get a reasoning effort: low for
  mappings, plans and tests, medium for notes, assessments and images. The
  chat keeps the model's default.
- A server that refuses one of the two fields (HTTP 400 or 422) is asked once
  more without it, and the app remembers this per server and model until it
  is closed. Both requests are in the record book.
- Prompt caching: for Claude, the stable start of the system prompt (rules
  and the portfolio context) gets `cache_control: {type: "ephemeral"}` and
  the per-question part (lookup results) follows uncached. OpenAI caches
  long identical prefixes on its own; the chat prompt therefore puts the
  stable part first. Local and custom servers get nothing extra.

## Photos in a dealership's reply

Under the pasted reply, up to four photos (JPEG, PNG, WebP, 15 MB each) can
be added. The main process decodes them, turns them upright, scales them to
at most 1 568 pixels and writes them anew, so the metadata of the file is not
sent. The content decides whether a file is a photo, not its name or type.

`groundPhotoFindings` keeps a finding only if it names a photo that was sent
and one of the questions a photo can speak to, and drops any with a digit in
it: a photo shows a part of the lot, so a count would mislead. Each finding
stands next to its photo with what is visible and, if the model was not
sure, "uncertain". It can be added to the notes; it answers no site question
and changes no figure. The photos themselves are not stored. Limits: the
app does not check where or when a photo was taken, and the quality of the
findings has not been measured on real photos.

## Providers and models

| Provider | Address                                                   | Key from the environment                    |
| -------- | --------------------------------------------------------- | ------------------------------------------- |
| OpenAI   | `https://api.openai.com/v1`                               | `OPENAI_API_KEY`                            |
| Claude   | `https://api.anthropic.com`                               | `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` |
| Gemini   | `https://generativelanguage.googleapis.com/v1beta/openai` | `GEMINI_API_KEY`, `GOOGLE_API_KEY`          |
| Local    | this computer only                                        | none is sent                                |
| Custom   | as entered, OpenAI format                                 | `LLM_API_KEY` with `LLM_BASE_URL`           |

- Gemini runs through Google's OpenAI-compatible interface, which Google
  calls beta. A wrong key comes back as HTTP 400; the app treats it like a 401. On the free tier Google uses the input to improve its products; the
  settings say so. "Automatic" site questions then use the Gemini Decisions
  API with the same key.
- **Recommendation and shutdown dates** (`src/shared/model-advice.ts`). While
  no model is chosen, the settings suggest a current one from the
  provider's live list. For a model the vendor has announced to switch off,
  they show the date and the vendor's replacement; if it is off already, AI
  features say so instead of showing a 404. The dates come from the vendors'
  pages as read on 23 December 2026 and are not updated by themselves. They
  apply to the vendors' own addresses only: Azure, Bedrock and proxies have
  their own. The suggestion follows the vendors' descriptions; the app has
  not compared the models on its own tasks.

## Small local models

The connection test also probes what the model can serve and stores the
result with the model (`llmCapabilities` in the settings):

- context window: Claude from the Models API (`max_input_tokens`), Gemini
  from Google's (`inputTokenLimit`); Ollama
  from `/api/ps` (the window the model is loaded with), else `/api/show`
  (`num_ctx` of the Modelfile, else its 4 096 default; a cloud model runs
  with its full window), LM Studio from `/api/v1/models` (older versions:
  `/api/v0/models/{id}`), llama.cpp from `/props`; otherwise a
  conservative default per provider;
- image input: what the runtime reports, else one question about a 64×64
  red test image;
- JSON: one short request for a fixed JSON object.

The chat's portfolio context is sized to the window (fewer locations and a
shorter text for a 4 096-token model; numbers still come from the app).
Features the model cannot serve (aerial image check, boundary opinion and
reply photos without image input; memo, dealership reply and column suggestion without
JSON) are hidden; Settings → AI shows the probe result under the
connection test and names the hidden features in one line each. "Unknown"
never hides a feature. The deterministic function of each feature stays.

## Agent protocols

MCP (server, client and an MCP App), A2A and AG-UI are described in
[agent-protocols.md](./agent-protocols.md).

## Limitations

- A vision model can miss hail nets, mistake roofs for canopies and misjudge
  a boundary. The aerial image check and the boundary opinion are
  observations with their image date and model; they change neither the
  vehicle count nor the boundary nor the hail EAL, which counts every
  vehicle on the lot as exposed (`risk-model.md`).
- The figure check proves that a memo quotes only figures the app computed.
  It does not prove that the sentence around a figure is right. The hail
  zone is checked by name: a sentence with another zone than the site's is
  dropped, and the ends of the scale count only where a scale is named.
- The check of chat answers has the same limit. A sum or share the model
  works out itself is flagged even when it is right.
- An answer taken from a dealership's reply is backed by a literal quote; the
  one-sentence summary next to it is the model's and should be read against
  the quote.

- Explanations and notes are language output, not analysis. They can be
  wrong or incomplete even when every figure they quote is right; the table
  or list above them is the result.
- The change report's radar part covers only days on which the app ran (the
  local KONRAD3D archive); a newer image changes the vehicle count only after
  a re-analysis.
- The review order is a suggestion for the sequence of work. It does not
  change which locations need a review.
- A drafted scenario uses the first geocoder hit per place; check the
  corridor on the map before relying on its impact figures, which remain
  screening estimates.
- A portfolio question the model translates wrongly is computed correctly
  for the wrong selection. The chips show the selection that was computed;
  read them before the figures.
- The screening run's summary is a work list. A location without open
  review points has not been checked by anyone.
- The AI policy also gates the connection test and chat lookups of
  external MCP servers and the download of local models through Ollama:
  `off` blocks them, `local-only` allows only this computer.
- **Ollama cloud models are not local.** Ollama forwards a model named
  `…:cloud` or `…-cloud` to `ollama.com`, although the app talks to
  `localhost`. The app recognises them by name and, for any other name, by
  `remote_host` in Ollama's `/api/show`
  (`src/main/services/ai/ollama-cloud.service.ts`). They count as a cloud
  provider: `local-only` blocks them, `allowed-hosts` needs `ollama.com`,
  the address repair asks for the tick, the record book files them under
  `ollama.com`, and the settings say so. If Ollama does not answer the
  question, or another local program forwards requests by itself, the app
  cannot tell and treats the model as local.

## Evaluation set

The AI functions whose result can be checked without judgement are scored
against a frozen set of invented cases (no customer data) in
`src/main/services/ai/ai-eval/fixtures/`:

| Task             | Function                                                                                 | Cases                                                                                                  | A case is right when                                                                 |
| ---------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `columnMapping`  | `suggestColumnMapping`                                                                   | 18 header lists (German, English, French) with type hints and distractors                              | The mapping after `cleanMappingSuggestion` equals the expected one                   |
| `scenarioDraft`  | `draftScenario`                                                                          | 16 one-sentence storm descriptions, one without a track                                                | Places (in order), width and intensity after `normaliseScenarioDraft`                |
| `dealerReply`    | `extractQuestionnaireAnswers`                                                            | 12 dealership replies with the questions asked, one with an injection                                  | The questions answered (after `groundAnswers`) are exactly those labelled            |
| `portfolioQuery` | `translatePortfolioQuery`                                                                | 32 portfolio questions (German, English, French), four of them no query, one with an injection         | The query after `normalisePortfolioQuery` equals the expected one (or both are none) |
| `goalPlan`       | `translateGoal` ([agentic-workflows.md](./agentic-workflows.md#measured-before-trusted)) | 26 goals in one sentence (German, English, French), eight that must get no plan, one with an injection | Steps and filter after `cleanGoalPlan` equal the expected ones (or both are none)    |

Each case runs through the real agent function, so the app's own cleaning
is part of the score: it measures what the user would see. Per task the
scorer (`ai-eval/score.ts`) reports:

- **accuracy**: share of cases whose result equals the expected one;
- **unclear rate**: share of cases whose answer could not be used (still
  broken after the one correction round, or nothing came out where
  something was expected); the app then keeps its fixed result;
- **partial**: share of single labels right (per unmapped column, per
  scenario field, per question asked, per part of a portfolio query).

`ai-eval/score.test.ts` runs the scorer offline in `npm test` against fixed
fake answers (`fake-answers.json`, written for the test, not by a model),
so CI never calls a provider. To score a real model:

```bash
npm run eval:ai -- --provider local --model qwen3:1.7b
DRM_EVAL_API_KEY=sk-... npm run eval:ai -- --provider openai --model <id>
npm run eval:ai -- --provider custom --model <id> --base-url https://…/v1 \
  [--tasks columnMapping,dealerReply] [--out scores.json] [--language de]
npm run eval:ai -- --from-app [--check] [--tasks goalPlan] [--out scores.json]
```

Without `--from-app` the run (`scripts/eval-ai.mjs` →
`ai-eval/ai-eval.run.test.ts`, skipped unless started this way) reads neither the app's settings nor its keychain:
the provider comes from the flags, the key from `DRM_EVAL_API_KEY`. It
sends about 105 short requests, one at a time, and writes nothing to the AI
record book. A score is a measurement on 104 invented cases, not a
guarantee for real files; the cases are frozen, so scores of different
models and app versions can be compared. Change a case only with a new
`version` in its fixture file.

`--from-app` (macOS, app started from the repository) uses the provider,
model and key saved in the app instead, so the key never has to be typed into
a terminal. `ai-eval/stored-key.main.ts` is built on demand as a separate
Electron program and is in no release. It opens the app's database read-only,
sends the key only to the endpoint it was saved for, prints and writes no key,
ignores keys from the environment, and asks each case once, four at a time.
`--check` shows provider, model and whether a key is stored, and sends
nothing.

## Testing against a real model

`e2e/ai-live.spec.ts` runs the memo, the dealership reply, the
counter-argument, the image checks and the record book in the built app
against a real model. It is skipped unless `DRM_E2E_LLM_BASE_URL` (an
OpenAI-compatible endpoint on this computer, e.g. Ollama) and
`DRM_E2E_LLM_MODEL` are set; `DRM_E2E_LLM_VISION=1` adds the image checks.
`e2e/agent-gateway.spec.ts` always runs and speaks MCP, A2A and AG-UI to the
running app over HTTP; with `DRM_E2E_CLAUDE_HOST=1` it also connects the
`claude` CLI as an MCP host.

## Implementation

- Agents: `src/main/services/ai/llm-agents.service.ts` (tests:
  `llm-agents.service.test.ts`, `ai-layer.test.ts`), vision in
  `site-check.service.ts`, decision engines in `decision.service.ts`, record
  book in `ai-log.service.ts`.
- Pure rules: `src/shared/{review-plan,change-report,import-fields,chat-tools,scenario-draft,dealer-questionnaire,portfolio-diff,assumption-challenge,evidence-memo,number-check,site-check,questionnaire-answers,event-notice}.ts`,
  each covered by tests.
- Renderer: `components/ai/AiExplanation.tsx` (shared explanation block),
  `dashboard/ChangeReportPanel.tsx`, `dashboard/QuestionnaireSection.tsx`,
  `upload/ColumnAssignment.tsx`, `map/ScenarioFromSentence.tsx`,
  `lib/chatLookups.ts`, `dashboard/AiInsightSections.tsx`,
  `map/EventNotice.tsx`, `settings/AiIntegrationsCards.tsx`.
