# Site questions

A fixed checklist per location, in the detail dialog (tab "Site & vehicles",
"Site questions"). It works without AI: the underwriter answers, or enters
what the dealer stated. An image model may answer the same questions on the
aerial image; a decision model also returns a probability per answer.

The answers are observations next to the result. **They change neither the
vehicle count, the boundary nor the hail EAL**: the model counts every
vehicle on the lot as exposed (`risk-model.md`), and only the underwriter
decides otherwise. A reduction for confirmed hail protection would be a
separate change to the risk model with its own methodology note.

## Questions

| Id                  | Question                                                         | Answers                        |
| ------------------- | ---------------------------------------------------------------- | ------------------------------ |
| `hailNet`           | Are hail nets stretched over parking areas?                      | yes, no, unclear               |
| `canopy`            | Are vehicles parked under carports or canopies?                  | yes, no, unclear               |
| `parkingStructure`  | Is there a parking deck or multi-storey car park on the lot?     | yes, no, unclear               |
| `openAirShare`      | How many vehicles stand in the open?                             | few, about half, most, unclear |
| `boundaryFits`      | Does the lot boundary fit the operating area?                    | yes, no, unclear               |
| `construction`      | Is there construction on the lot?                                | yes, no, unclear               |
| `dealershipVisible` | Does the aerial image show a dealership or vehicle storage site? | yes, no, unclear               |

A model is also asked first whether the image can be judged at all
(clouds, snow, shadow, blur). If not, every answer of that run is
"unclear". `boundaryFits` is asked only when the boundary is drawn on the
image. The wording sent to the models is in `MODEL_INSTRUCTIONS`
(`src/shared/site-questions.ts`).

Every yes/no question also says what counts as yes and as no
(`YES_NO_CRITERIA`), for example that tree crowns and shadows are not hail
nets. Google and Ollama have a field for this; the other engines get it as
part of the question. Whether the criteria make the answers better has **not
been measured yet**.

## Example images

The OpenAI Decisions API takes an image per question. For the three
protection questions the app can send one aerial image where the answer is
known to be yes, so the model can compare. The examples are the user's own:
open a location with visible protection, answer the question yourself with
"yes" and choose "Use as example image" (offered while OpenAI answers the
site questions). Settings → AI → site questions → "Example images" lists and
removes them.

- One example per question; a new one replaces the old one. It is a copy of
  the aerial image with the boundary drawn on it, at most 1024 px, with the
  location's name, the image date and source, in
  `userData/site-question-examples/`. "Delete all data" removes it.
- It is sent with every check through OpenAI, also for locations of other
  portfolios. The name is not sent. An example is left out for its own
  location (within about 100 m), because it would show the answer.
- Other engines get no example: there it would be read as a second view of
  the location in question.

## Which answer is shown

Every answer keeps its source, time and, for a model, the engine, model,
image date and image source. Per question the app keeps one answer of the
underwriter, one of the dealer, one of the last import and one per engine; a
new one replaces the old one in its slot. Shown is the underwriter's answer,
else the dealer's, else the import's, else the newest model answer. The others are listed underneath.

"Hail protection" in the filter and the export sums up the three protection
questions: **seen** if any is yes, **not seen** if all three are no,
**not answered** if none is answered, else **unclear**.

## Answers from an imported file

The columns `hailNet`, `canopy` and `parkingStructure` of a portfolio file
("Hagelnetz", "Überdachung", "Parkhaus", or assigned by hand) become answers
with the source `import`. Read are ja/nein, yes/no, oui/non, x, 1/0 and a few
plain equivalents; any other text is reported in the preview and gives no
answer. They are statements of the list's author, so they do not count as
labels when thresholds are measured. In a CSV exported from the app, a row
whose answers come (also) from an image model is left out, because the file
does not say which answer is the model's.

## Engines

Settings → AI → "Site questions on the aerial image". "Automatic" follows the AI provider: with
OpenAI it uses the OpenAI Decisions API, with Gemini the Gemini Decisions
API, with Claude or a custom URL the AI
model, with a local runtime a local decision model in Ollama if one is
chosen, else the local AI model.

| Engine               | Endpoint                                                 | Probabilities | Image leaves the computer     |
| -------------------- | -------------------------------------------------------- | ------------- | ----------------------------- |
| OpenAI Decisions     | `POST https://api.openai.com/v1/decisions`, `gpt-6-luna` | yes           | yes                           |
| Gemini Decisions     | `POST …/v1beta/decisions`, `gemini-decision-2`           | yes           | yes                           |
| SystemOne / Jev      | `POST <server>/v1/systemone` (TypeSafe Jev by default)   | yes           | only for a server elsewhere   |
| Open model in Ollama | `POST http://localhost:11434/v1/systemone`               | yes           | no                            |
| AI model (fallback)  | the configured chat model, as JSON                       | no            | as with the other AI features |

- **Anthropic** has no decision endpoint on the pages read (November 2026).
  With Claude the fallback answers in words, without probabilities.
- **Open source.** The settings offer four open-weight decision models that
  read images, downloaded into a local Ollama: Semantic Router Labs
  `d3.1-nano` (2.2B, 2.6 GB, Apache 2.0; listed in December 2026, **not yet
  tried on aerial images**), Liquid AI `d1:2b` (a 3.9 GB
  download, LFM Open License v1.0), Cloudflare `clef-flash` (9B, 10.6 GB;
  on a Mac Ollama fetches the 12.4 GB MLX build, Apache 2.0) and `clef`
  (27B, 20.2 GB, Apache 2.0). The settings name the memory each needs:
  8, 8, 24 and 32 GB. On a Mac the graphics chip may use only about 70 % of
  the memory, so `clef-flash` (11.5 GiB loaded) does not fit a 16 GB Mac;
  Ollama refuses it, and the app says so in plain words. The GGUF build
  `clef-flash:9b-q8_0` (10 GB) does load on 16 GB but spills to the CPU
  (18 GB in use): a single test answer took a minute, and the first
  location did not finish. On 16 GB, use `d1:2b`. Only these names can be
  pulled from the app; any other installed decision model can be entered
  by name. Self-hosted
  servers in the SystemOne format (SGLang with Clef, `laya-serve`) are set
  as a SystemOne server on `localhost`.
- **Keys.** OpenAI uses the key of the AI settings. Google and SystemOne
  keys are stored in the OS keychain; without one of its own, Google uses the
  Gemini key stored in the AI settings. The environment (`GEMINI_API_KEY`,
  `GOOGLE_API_KEY`, `TYPESAFE_AI_API_KEY`) is read only for the vendor's own
  endpoint; a local server never receives a cloud key.
- **Addresses.** A SystemOne server must use HTTPS or run on this computer;
  Ollama must run on this computer. Both are checked when saved and before
  every request. An Ollama cloud model (`…:cloud`) sends the image on to
  `ollama.com`: it does not count as local, and the settings say so.
- **OpenAI address.** The OpenAI engine follows the base URL of the AI
  settings while OpenAI is the provider there, so a regional address such
  as `https://eu.api.openai.com/v1` applies to site questions as well.
- Every request is filed in the AI record book as `decisions:<engine>`.

The request formats follow each vendor's documentation as read in November
2026 (`src/main/services/ai/decision.service.ts`). They are covered by tests
against recorded shapes. The Ollama format was checked against Ollama
0.40.17 with `d1:2b` on real aerial images: about 10–13 s per location on an
Apple M4. Run it with `DRM_E2E_DECISION_MODEL=d1:2b npx playwright test
e2e/decision-live.spec.ts`. On a Mac, keep the lid open and the power on:
when the computer sleeps mid-answer, Ollama returns an error. OpenAI,
Google and TypeSafe are **not yet checked against the live services**.

## Probabilities and thresholds

A decision endpoint scores the options; the app stores the probabilities as
returned. Neither OpenAI nor Google publishes calibration figures, and both
advise setting thresholds on one's own labelled examples. The app does that:

- **Until something is measured**, a yes/no probability counts as "yes" from
  0.8 and as "no" up to 0.2; between the two it is "unclear". The
  probability itself is not shown. The raw answer stored with it is the
  likelier option, and "unclear" for an even 0.5, which `d1:2b` returns
  when it cannot tell.
- **"Comparison with your answers"** in the settings compares each engine's
  probabilities with the answers of the underwriter (or else the dealer) on
  the same questions in the open portfolio: number of comparisons, Brier
  score, share right and share "unclear" with the default thresholds.
- From **20 comparisons with at least 5 yes and 5 no**, it suggests the
  lowest "yes" threshold above which at least 90 % of the answers are yes,
  and the highest "no" threshold below it under which at least 90 % are no.
  A suggestion is used only after "Adopt thresholds"; from then on the
  probability is shown next to the answer.
- `openAirShare` has no threshold: the most likely level is shown when it
  has at least 0.6, else "unclear".

Thresholds measured on one portfolio may not hold for another (other
regions, other image sources). They are stored per engine, model and wording
of the questions, with the number of comparisons and the date.

**A threshold holds only for the wording it was measured on.** Each answer
of a decision engine stores the version of the questions (`QUESTION_SET`) and
a short hash of the example image, if one was sent. After a change of either,
new answers use the default thresholds until enough of them are measured
again; earlier answers keep theirs. The same applies to a change of model,
for example from `gemini-decision-1` to `gemini-decision-2`, the default
since December 2026. "Comparison with your answers" lists the groups apart
("earlier questions", "with example image").

## Where the answers are used

- **Dashboard filter "Hail protection"** (seen, not seen, unclear, not
  answered).
- **Portfolio run**: dashboard menu → "Check site questions for all" asks
  the engine about every analysed location it has not answered yet, highest
  hail EAL first, up to 200 per run, stoppable between locations.
- **Export**: CSV and Excel carry the shown answer per question, hail
  protection in one word and who gave the answers.
- **Dealer questions**: protection seen only by a model, a boundary answered
  as not fitting, and reported construction each select a question.
- **Review queue**: a model's "no" to `boundaryFits` (unless a person
  answered) and a model run that found the image unusable become review
  points with the model and date in their text
  ([ai-features.md](./ai-features.md), "Review points from observations").
  Every model answer stores whether the image was judged usable.
- **MCP** `get_location` includes the answered questions with their source.
- The existing aerial image check also files its findings as answers of the
  AI model, and the boundary second opinion its verdict as the answer to
  `boundaryFits` ("plausible" = yes; too large, too small, wrong place = no).

## Limitations

- Image models miss hail nets, mistake roofs for canopies and misjudge a
  boundary. An answer is only as current as the image it was given; the
  image date is stored with it.
- The probabilities of a decision model are the vendor's scores, not
  measured frequencies, until thresholds are adopted from your own answers.
- The comparison uses the open portfolio only. A person's answer is taken as
  right; a wrong label makes the suggestion wrong too.
- The open models are listed with their size and licence as Ollama and
  Hugging Face state them; check the licence before commercial use.
