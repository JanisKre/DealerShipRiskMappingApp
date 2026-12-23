# UI system

The renderer is built from one set of components so every page, dialog and
map card looks and behaves the same. This page is the rulebook; messages and
notices have their own page, [Messages and feedback](ui-feedback.md).

The rules came out of a full live test of every screen (26 Nov 2026): most
of the ~160 findings were the same job done in different ways in different
places. Before adding UI, map each need to a component below. A new building
block is the exception and needs a reason.

## Components

Only shadcn/ui components from `desktop-app/src/renderer/src/components/ui/`
and lucide-react icons. No raw `<button>`, `<input>` (hidden file inputs
aside), `<select>`, `<table>`, `<details>`/`<summary>`, native date or range
fields, and no hand-made menus, chips, tabs or popovers.

| Need                                                                    | Component                                                                                 |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Action                                                                  | `Button`; icon-only `HintButton` (tooltip and `aria-label`)                               |
| A link that reads as text                                               | `Button variant="link" asChild` around the `<a>`                                          |
| Fold a whole card                                                       | `common/FoldableCard`                                                                     |
| Fold a section inside a card, panel or dialog ("Advanced …", "Details") | `common/Disclosure`                                                                       |
| Card floating over the map                                              | `map/MapCard`                                                                             |
| One of 2–4 short options                                                | `ToggleGroup type="single" variant="outline"`                                             |
| One of several described options                                        | `RadioGroup`                                                                              |
| One of a longer list                                                    | `Select`                                                                                  |
| On/off that applies at once                                             | `Switch`                                                                                  |
| Pick items in a list or form                                            | `Checkbox` (`"indeterminate"` for a partial select-all)                                   |
| A single pressed state (panel toggle, mode)                             | `Toggle`                                                                                  |
| Number in a range                                                       | `Slider` (Radix; one number in, one number out)                                           |
| Date                                                                    | `DatePicker` (`ui/date-picker`, ISO in and out)                                           |
| Pages inside a view                                                     | `Tabs`                                                                                    |
| Menu of actions                                                         | `DropdownMenu`                                                                            |
| Searchable list, suggestions, switcher                                  | `Command` (in a `Popover` or `CommandDialog`)                                             |
| Explanation on demand                                                   | `TileInfo` / `SettingInfo` (the ⓘ, a `Popover`)                                           |
| Hint on hover or focus                                                  | `Tooltip` (Electron shows no native `title`; a disabled control says why in visible text) |
| Overlay                                                                 | `Dialog`, `Sheet`                                                                         |
| Data table                                                              | `Table`                                                                                   |
| Status, count, "changed"                                                | `Badge`                                                                                   |
| Charts                                                                  | `ui/chart` (shared tooltip box and colors)                                                |

## Folding (progressive disclosure)

Two components, both built on `ui/collapsible`, both with a `ChevronRight`
left of the title that turns down when open:

- **`FoldableCard`**: title, its ⓘ, a status badge and a one-line summary
  while folded. Settings and Parameters use it for every card.
- **`Disclosure`**: a bordered row with the title, the current value on the
  right, and the detail on demand. Its ⓘ goes into `titleExtra`, beside the
  row and outside the toggle.

Three levels, so a page shows what matters without opening anything and
still does not flood:

1. **Folded** answers "what is set?": the badge carries the state, the
   summary the current value ("Anthropic Claude · model", "3 requests
   recorded"). Until there is a value, the summary says what the card is for.
2. **Open** shows the few controls most users need.
3. **A `Disclosure` inside** holds lists and rare options (the hail provider
   list, "Advanced …").

Rules:

- Folded by default. Open by default (`defaultOpen`) is:
  - the one lead card of a view, the thing the user came for. Settings:
    General, AI assistant, Hail data source, one per tab. A lead card must
    stay short when open; move its long lists into a `Disclosure`.
  - a card whose state needs the user (no detection model, a waiting update,
    a service that is on but not running). `defaultOpen` may turn true after
    loading; the card then opens and stays open.
- Cards on tabbed or revisited pages get a `foldId`: the user's own fold wins
  over the default until the app is closed (`store/foldStore`), so a tab
  change does not undo it. It is not saved: the next start is calm again.
- "Advanced …" is the last row of a card and starts closed.
- Content is created on first open and then kept, so a half-typed entry or a
  computed chart survives closing it.
- A chevron turns with its own trigger (`[[data-state=open]>&]:rotate-90`),
  never with an open ancestor.
- Every `CollapsibleTrigger` has a `CollapsibleContent`; otherwise its
  `aria-controls` points nowhere (axe fails the e2e test).

## Buttons

| Role                                     | Variant           |
| ---------------------------------------- | ----------------- |
| The main action of a view (one per view) | `default`         |
| Secondary                                | `outline`         |
| Tertiary, inline, in toolbars            | `ghost` or `link` |
| Deletes or overwrites                    | `destructive`     |

Sizes come from the component, never from `className` (`h-*`, `size-*`,
`text-*`):

| Size                  | Use                                                                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default`, `sm`, `xs` | text buttons; `xs` in notices, popups and dense rows                                                                                                       |
| `icon` (36 px)        | standalone icon buttons                                                                                                                                    |
| `icon-sm` (32 px)     | toolbars, panel headers, table rows                                                                                                                        |
| `icon-xs` (28 px)     | dense list rows, chat messages                                                                                                                             |
| `inline`              | link or text button inside a sentence, a table cell or a dense row: no height or padding, the size of its surroundings (never `h-auto p-0` in `className`) |

A disabled button says why, in a helper line next to it or a tooltip.

## Explanations

One pattern: the ⓘ next to a title or label holds the background (what it
is, how it is calculated, its limits). Under the title there is at most one
short helper line. The same explanation never appears as ⓘ and paragraph and
inline note.

## States

| State                                     | Component                                                                    |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| Loading content that will appear in place | `Skeleton`                                                                   |
| A busy button                             | `Loader2` with `animate-spin` inside the `Button`                            |
| A long job with counts                    | `Progress`                                                                   |
| Nothing here yet                          | `EmptyState` (full on a page, `compact` in lists, panels, popovers)          |
| A control's own failure                   | `Alert variant="destructive"`                                                |
| A field's validation                      | inline under the field, `text-sm text-destructive`, cleared on the next edit |
| A lasting state, a warning with an action | `Alert` with the action inside (see [Messages and feedback](ui-feedback.md)) |

## Saving and feedback

- Field edits save on their own. They get no toast. `markAutosaved()`
  (`lib/autosave.ts`) updates the header's "Autosaved · time", the same
  indicator as for portfolio edits.
- Explicit actions (save a key, import, export, delete, reset) answer with
  one toast via `notify`.
- Destructive actions confirm in a `Dialog` with a `destructive` button, or
  offer Undo in the toast. Toasts stay clickable over an open dialog or
  sheet, and a click on one does not close it.
- Errors from the main process become a translated sentence: pass them as
  `cause` (`errorReason()` strips the IPC prefix and maps internal codes such
  as `LLM_NOT_CONFIGURED`). Never put `String(error)` into UI text.
- A new error the user reads gets a code in `shared/domain-errors.ts`
  (`DomainError`) and a text under `common.domainErrors` in every locale.
- Limitations and provenance are stored in English. `shared/provenance-text.ts`
  words them for the UI and for every report; a new line needs a rule there
  (`provenance-guard.test.ts` fails without one).
- AI features check `useLlmReady` / `isLlmConfigured` first and show the same
  "not set up" notice with "Set up AI" everywhere (see
  [AI features](ai-features.md)).

## Typography, color, icons

- Font sizes `text-xs` (smallest), `text-sm`, `text-base`; page titles
  `text-lg font-semibold` (h2, the shell holds the h1). No arbitrary sizes
  such as `text-[11px]`.
- Theme tokens only (`text-muted-foreground`, `bg-muted`, `border`,
  `primary`, `warning`, `destructive`). Fixed colors only for data
  (hail zones, charts), and those must read in dark mode.
- Icons `size-4`; `size-3.5` in dense text rows.

## Dates and numbers

Through `lib/format.ts` in the UI language:

- `isoDate(value)`: the one date format, medium style ("Nov 17, 2026",
  "17.11.2026", "17 nov. 2026").
- `formatDateTime(value)`: a moment, date and short time.
- `eur`, `eurCompact`, `num`, `pct` for numbers. German and French put a
  no-break space before `%`.

No `toLocaleDateString` with own options and no hard-coded locale in
components.

## Map cards

Legend, Layers, the hail cards and the hints are `MapCard`s. On a wide map
the notices sit on top, the cards below them (left: hail cards and legend,
right: layers). Below 680 px (assistant open) everything stacks in one
column that folds Legend and Layers and ends above the Leaflet attribution.
The marker popup is a React component (`map/MarkerPopup.tsx`) that pans clear
of the cards (`map/popupPan.ts`).

## Wording

- English: US spelling (analyze, color, neighbor, canceled), sentence case
  for titles, labels and buttons.
- German: impersonal where possible, otherwise "du" (never "Sie" or "ihr");
  German words where they exist (Vorlage, Beschriftung, Version). Domain
  terms stay: EAL, PML, Exposure.
- One "…" character for ellipses, no space before it.
- Plurals through i18next `_one` / `_other`; placeholders identical in every
  language (`locales.test.ts` checks this).
- Every key in `en.json`, `de.json` and `fr.json`.
- Shared terms:

| Meaning                            | EN                                                 | DE                                                      |
| ---------------------------------- | -------------------------------------------------- | ------------------------------------------------------- |
| The area a dealership uses         | operating area (not "parcel", "property")          | Betriebsfläche (nicht "Grundstück")                     |
| A boundary that needs a review     | Check boundary; N boundaries to check              | Grenze prüfen; N Grenzen zu prüfen                      |
| Running an analysis again          | Reanalyze                                          | Neu analysieren                                         |
| A hail event                       | hailstorm                                          | Hagelunwetter                                           |
| The AI                             | AI, AI assistant                                   | KI, KI-Assistent                                        |
| No AI configured                   | Not set up                                         | Nicht eingerichtet                                      |
| Sum of the vehicle values          | Exposure (vehicle stock)                           | Exposure (Fahrzeugbestand)                              |
| Value of one vehicle               | Value per vehicle                                  | Wert je Fahrzeug                                        |
| Declared value of the stock        | sum insured                                        | Versicherungssumme                                      |
| Coverage cap per site              | maximum indemnity (not "product limit")            | Höchstentschädigung (nicht "Produktlimit")              |
| Retention per loss event           | deductible                                         | Selbstbehalt                                            |
| Exposure × scenario damage share   | loss scenario N % (not "Nat Cat KPI")              | Schadenszenario N % (nicht "Nat-Cat-KPI")               |
| Expected hail loss per year        | Expected hail loss per year (EAL); short: hail EAL | Erwarteter Hagelschaden pro Jahr (EAL); kurz: Hagel-EAL |
| The EAL share of a portfolio       | the portfolio's hail EAL                           | Hagel-EAL des Portfolios                                |
| Series of archived images          | image series (one image: archived image)           | Bildreihe (ein Bild: Archivbild)                        |
| Room for the underwriter           | underwriting capacity                              | Zeichnungskapazität                                     |
| Parking spaces on the lot          | parking capacity                                   | Stellplatzkapazität                                     |
| Locations linked within the radius | accumulation (chained, new business included)      | Kumulation (verkettet, Neugeschäft eingerechnet)        |
| Vehicle detection                  | vehicle detection (not "detector")                 | Fahrzeugerkennung (nicht "Detektor")                    |
| Cut-off for counting a hit         | detection threshold                                | Erkennungsschwelle                                      |
| Certainty of a result              | confidence, as a level in %                        | Sicherheit (in %)                                       |

Screening messages never name prices or reinsurance decisions: they say
"check" (prüfen) and carry the line "Screening-Hinweise, keine Zeichnungs-
oder Preisentscheidung." Avoid jargon in the underwriter path (single
linkage, asset value, CAPE, "Fahrzeug-Lot"); explain a term in its ⓘ instead.

Icons come from the component; strings carry no "⚠".

## Checking a change

- Unit tests for logic; e2e (`npm run test:e2e`) runs axe on every page in
  light and dark.
- Look at the change in the running app in English and German, light and
  dark, with the assistant panel open and closed.
