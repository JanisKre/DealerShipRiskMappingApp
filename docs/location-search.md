# Location search

The address field (start page omnibox and "Add location" in the locations
panel) finds dealerships and addresses. Everything runs in the main process
(`places.service.ts`). The search has four steps.

## 1. Understand the query (offline)

`place-query.ts` reads the typed text before any source is asked:

| Step                                                                            | Example                                                             |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Legal forms are dropped                                                         | "Autohaus Muster GmbH & Co. KG" → "Autohaus Muster"                 |
| Letters are folded: lower case, ä/ö/ü → ae/oe/ue, ß → ss, other accents dropped | "Müller" = "Mueller", "Škoda" = "Skoda"                             |
| A five-digit number is a postcode, a short number is a house number             | "… 01067" is a place; "Ringweg 3" is an address                     |
| Kind words select Overture categories instead of matching names                 | "Motorradhändler", "Wohnmobil", "LKW", "Gebrauchtwagen", "Anhänger" |
| Brand spellings are aliases                                                     | "VW" ↔ "Volkswagen", "Mercedes" ↔ "Benz"/"Daimler"                  |
| A city or postcode is recognised from the Overture directory's own addresses    | "Autohaus Müller **Dresden**"                                       |

City recognition only looks at the last one to three words, and only when
something else is left to search for ("Dresden" alone stays a town search).
A query for a kind of dealer may be just the city ("Wohnmobil Hamburg"). The
city's position is the median of its dealers; a multi-word city is also found
by its first word ("Frankfurt" → the Frankfurt with the most dealers). Without
a downloaded directory this step is skipped and the query goes out unchanged.

Generic words ("Autohaus", "Auto", "Händler", "Center", …) say little about
which business is meant. They are not required to match once the query names
something more specific, so "Autohaus Müller" also finds "Müller Automobile".

## 2. Ask the sources

- **OpenStreetMap via Photon** (live): one query restricted to car dealers
  (`shop=car`) and one for everything. Photon is biased towards the city the
  query names, else the map view (city level at most), else Germany.
  Photon is a shared public service that throttles heavy clients and may
  refuse an address for a while. Answers are therefore cached for 10 minutes
  per query and bias, a failed request is not retried, and after a refusal,
  timeout (6 s), 403, 429 or 5xx Photon is not asked for 2 minutes (longer
  when `Retry-After` says so, at most 15). Meanwhile the search answers from
  the directory and the portfolios and says that the online part is missing.
- **Overture Maps directory** (local, see [dealer-directory.md](./dealer-directory.md)):
  SQLite FTS5 prefix search over name, brand, street, postcode and city. Each
  word also matches the spellings the index may hold ("mueller" → "muller",
  "strasse" → "straße", "vw" → "volkswagen"). A named city limits the search
  to its area first and widens to all of Germany when nothing matches there.
  Free places in the list are filled with likely typos: words of four
  letters or more match by letter-trigram similarity (≥ 0.6), and from five
  letters also by edit distance (one slip, two from eight letters; a swap of
  neighbouring letters counts as one), against the whole word and against
  its start, so "Zweriad", "Niederlasung" and "zweri" find "Zweirad" and
  "Niederlassung". Shorter words ("BMW") are not guessed at but must still
  start a name word, so "BMW Niederlasung" does not list every other make's
  branch. The ranking scores typos the same way. A query of only a kind and
  a place lists that kind's nearest dealers. With a name next to it, a kind
  word is tried both ways: as the kind of dealer, then as a name word in
  any category ("Orak Sport- und Gebrauchtwagen GmbH" is filed as a plain
  car dealer). Without a place, a kind word alone is searched as a name
  ("Gebrauchtwagenzentrum").
  Up to 20 directory hits go into the ranking. The words are joined with an
  explicit `AND`: FTS5 rejects a bracketed group of spellings next to another
  word without one, and until November 2026 that made every multi-word query
  with an umlaut, an ß or a brand alias return no directory hits at all.
  `dealer-directory.fts.test.ts` runs these queries against real SQLite.

## 3. Merge

Hits for the same place are combined: the same OSM object, the same label
within 75 m, or — across OSM and Overture — a similar business name within
150 m. The OSM label is shown when both sources know a place, because it
usually carries the full address. The tag on the suggestion lists every
source ("OSM + Overture").

Overture often lists one dealer several times, once per data provider.
An entry without a street usually has only the town, and its point may lie
anywhere: in one reported case it was in a forest 1 km from the yard. Such
an entry is dropped when the same business name with a street lies within
30 km. Otherwise it stays, ranked lower, and the suggestion reads
"approximate position – no street known".

## 4. Rank

Every merged place gets one score (`place-ranking.ts`, `RANK_WEIGHTS`):

| Signal         | Weight | Value                                                                                           |
| -------------- | ------ | ----------------------------------------------------------------------------------------------- |
| Name match     | 4      | Share of the identifying query words found in name or label (prefix = 1, typo = its similarity) |
| Kind           | 1.5    | 1 for a dealer; for an address query (house number) 1 for an address with a house number        |
| Confirmed      | 0.75   | 1 when OSM and Overture both know the place                                                     |
| Named place    | 1      | +1 inside the city (30 km) or postcode (8 km) area, −1 outside                                  |
| In a portfolio | 1      | 1 when the place already is a saved portfolio location                                          |
| Proximity      | 0.5    | −log10(1 + km/10) from the named place, else the map view                                       |
| Source order   | −0.15  | Per position in the source's own list (capped at 5)                                             |
| Approximate    | −1     | 1 when no source knows the street                                                               |

The name match dominates, so a wrong name never wins on proximity. Equal
scores keep the order the sources returned, which makes the ranking
deterministic for the same inputs.

## Portfolio badge

A suggestion that already is a location in any saved portfolio (within 40 m,
or within 150 m with a similar name) shows "In portfolio: <name>" and the
first 90 characters of the location's note. Notes stay local: they are read
from the local database and are not sent to Photon, Overture or an LLM.

## Directory updates

Overture publishes a new release about once a month. Once a directory has
been downloaded, the app asks Overture's STAC catalog for the newest release
15 seconds after start, at most once every 24 hours, and remembers the
answer. A newer release is announced in Settings and under the search
results; the ~500 MB download itself only starts when the user clicks
"Refresh". Offline, the last known answer is kept.

## Result list

The search returns up to 24 ranked places. Both fields (start page and "Add
location") show the first eight and offer the rest eight at a time ("Show 8
more matches"). The arrow keys move the highlight and open the next page when
moving past the last shown suggestion; Enter picks the highlighted one,
Escape closes the list. A suggestion shows the place on its first line and
the address below it (the trailing "Deutschland" left out), with the source
tag at the end of the address.

## Recall check (November 2026)

400 records of the local directory (every n-th with street and city, 40,970
records in all), searched offline with Photon switched off; a hit counts when
the record is among the first eight suggestions.

| Query                                             | Before | `AND` fix | + typos, kind words |
| ------------------------------------------------- | ------ | --------- | ------------------- |
| Name + city                                       | 82 %   | 97 %      | 99 %                |
| City + name                                       | 63 %   | 97 %      | 99 %                |
| Street + house number + city                      | 57 %   | 97 %      | 97 %                |
| Name + street                                     | 27 %   | 95 %      | 97 %                |
| Name alone                                        | 69 %   | 81 %      | 82 %                |
| Two letters swapped in the name + city            | 22 %   | 27 %      | 91 %                |
| A word's middle only + city ("rsche" for Porsche) | 65 %   | 79 %      | 74 %                |

The typo test swaps two neighbouring letters in the first specific word of
six letters or more. A word's middle alone now loses more often to a real
word one letter away; nobody types that way, so the trade is kept. What is
still missed: names that are only a brand ("Nissan", "Fiat" without a place;
there are hundreds), names with several typos or a typo in the first two
letters, and dealers whose directory name differs from what is typed
("Auto und Service Münster").

## Searching the portfolio's own locations

The search field of the map's location list, the dashboard table and the
Cmd/Ctrl+K palette use one rule (`renderer/src/lib/locationSearch.ts`). It
runs in the renderer on the loaded portfolio; nothing is sent anywhere.

- Every word of the query must occur somewhere, in any order: "Müller
  Dresden" finds "Autohaus Müller, …, 01067 Dresden".
- Searched are name, address, group, sales partner, sub-portfolio and
  notes. Figures only match where they are written (postcode, house
  number), never the vehicle count or a sum.
- "Müller", "Mueller" and "Muller" are the same; "Straße", "Strasse" and
  "Str." too. Words of five letters or more forgive one slip in name and
  address (two from eight), with the same edit distance as the place search
  (`shared/edit-distance.ts`).
- The best matches come first: a word found in the name before one in the
  address, the portfolio fields and, last, the notes; at the start of a word
  before inside one; a name that starts with the query before all. The
  chosen sort orders equal matches. The table keeps its column sort.
- A row found by something other than its name says where ("Vertriebspartner:
  Makler West", "Notiz: …Carports über dem Neuwagenlager…").
- Matches hidden by the portfolio filters are counted under the field
  ("Hidden by filters: 4"), with a link to reset them.
- Enter selects the best match, Escape clears the search.

## Correcting a stored site

"Correct address or position…" in the site detail ("More actions") uses the
same search, or typed coordinates, and analyzes the site at the new place
(`shared/relocation.ts`). Nothing is stored until that analysis succeeded.

- The new point lies inside the stored boundary: a normal re-analysis. A
  confirmed or manual boundary, the manual count and the image series stay.
- Anywhere else, everything that shows the old place is dropped: boundaries,
  counts, risk, image series with reviews and hand counts, further site
  addresses, a website found on OpenStreetMap, model answers and the AI
  commentary. Contract data, notes, the review decision, people's answers
  and the history stay.

The history records it as `locationChanged` with both places and the
distance. A re-analysis still running for the old place is discarded.

An imported row whose address was not found has the same dialog, behind the
pencil in the location list. It starts the search with the address of the
file. The row is then analyzed as a new site at the chosen place with all
its other columns (`locateInput`), and the history names both addresses. If
that analysis fails, the row keeps its new place and can be retried.

## Limitations

- City recognition only knows places that have at least one Overture dealer,
  and a city name that is also part of a business name ("Autohaus Hof") is
  read as the city.
- Brand aliases and kind words are a fixed German/English list, not a
  language model; anything else is matched as typed.
- Photon receives the query as typed (minus legal forms); aliases and typo
  tolerance apply to the local directory and the ranking only.
- A hit is a candidate to pick, not a verified business register entry.
