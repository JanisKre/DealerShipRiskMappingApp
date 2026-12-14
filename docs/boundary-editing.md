# Editing a lot boundary

A boundary is edited on the map (layer panel → Edit → "Edit boundaries", the
review notice's "Correct", or the detail dialog's "Edit on map"). The notice
at the top of the map then offers three tools. Points acts on every
visible outline; Parcels and Address act on the selected location. With
none selected (after a start, or when editing begins from the layer panel)
they select the location whose outline is in the map view, the one nearest
to its centre when there are several (`siteInView`). With no outline in
view, a tap says that a location has to be selected first. Before, such
taps did nothing at all, while the cadastre overlay showed parcels that
looked ready to be tapped.

| Tool        | What a user does                                      | What happens                                                                                                               |
| ----------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Points**  | Drags corner points (Geoman)                          | Free correction, for anything the cadastre gets wrong. This is the only tool that shows vertex handles.                    |
| **Parcels** | Taps a parcel on the map                              | A parcel that lies at least half inside the outline is taken out, any other is added whole. A second tap undoes the first. |
| **Address** | Types a further address of the site ("Kirchstraße 4") | The parcels of that address are drawn dashed green as a preview; "Add" merges them into the outline.                       |

Every edit starts with Points, the familiar tool; Parcels and Address
follow in that order. Where no parcels can be loaded (no open cadastre,
service down) the Parcels tool says so and points back to Points. The
tools can be mixed in any
order: a tap always unites the parcel with, or subtracts it from, the outline
as it is, including an outline whose corners were dragged.

With Parcels, the parcel under the pointer is filled green when a tap would
add it and red when a tap would take it out, so the thin parcel lines need
not be traced by eye. Only the Parcels tool reacts to taps: with Address
the map shows the parcels and the preview, and a click there changes
nothing.

A second tap on the parcel just added or taken out steps back exactly
(`tapUndoesLastTap`), as long as nothing else changed the outline in
between: it restores the outline before the first tap instead of toggling
again. Toggling again is not the same where the outline already covered
part of the parcel: subtracting the whole parcel would take that part with
it.

Every step goes through `updateBoundaryAndRescore` like a dragged corner:
it is one entry in the undo history (Ctrl+Z / ⌘Z), the risk is rescored at
once, and the vehicles are recounted when the edit is saved.

## Saving

An edited outline is saved with "Save & update car detection" in one
prompt below the editing notice. The prompt is for the selected location
when it has an unsaved edit, otherwise for the latest one
(`boundaryEditFocus`). Further unsaved edits are counted in it, and "Show
next" selects them in turn; earlier, every edited location kept a prompt of
its own, and after a few sites they covered the map.

When the map frames the lot (editing starts, another location is selected,
an address preview), it keeps the lot clear of what covers the map: the
notice stack at the top, measured at that moment, and the layer panel when
it is open. The notices keep left of the open layer panel, which used to
hide the editing notice's "Done".

## Where the parcels come from

The parcels are the ones the boundary cascade reads (`parcel-picker.service.ts`):
the state's ALKIS vectors (`fetchParcelsNear`, 250 m around the location,
from the same cache), or in Bayern the parcels traced from the open parcel
map (`bavariaParcelsNear`). Where the state publishes land-use sections, a
parcel is split into them, as in the cascade, so a yard can be taken without
its meadow. A tap beyond the loaded area loads the parcels around that point.

Channels: `parcels:around` (lat, lon) and `parcels:forAddress` (typed
address, the location's point and address). Both are validated with Zod in
the main process (`ipc-schema.ts`).

## Address lookup

1. The typed text is completed with the location's postcode and town when
   it has none ("Kirchstraße 4" → "Kirchstraße 4, 12345 Musterstadt"). Text
   without a street and house number is rejected.
2. The address is located with the state's official house coordinate, else
   with the geocoder. A point more than 1.5 km from the location is
   rejected (`ADDRESS_MAX_DISTANCE_M`): a further address of one dealership
   lies on the same block, and a far hit is a namesake street elsewhere.
   A geocoder hit whose label lacks the house number is rejected too: for
   a number it does not know, the geocoder answers with the street, on the
   carriageway, and the user should read "not found", not "no parcel".
3. The parcels around the address point are read: the ones around the
   location (`PARCEL_SEARCH_RADIUS_M`, 250 m, the set the editor shows and
   the cache holds) when the point lies within 150 m of the location and on
   one of them (`SITE_PARCELS_REACH_M`), else the parcels within 100 m of
   the point. The first needs no request and works while the service is
   down. The second asks every candidate state at once
   (`docs/boundary-model.md`, "Points near a state border"): asked in
   turn, Niedersachsen's services, down in November 2026, held up each new
   lookup in neighbouring NRW for 90 s, and the house coordinate for
   another 15 s ("Dingbreite 6", 400 m along the street from "Dingbreite
   5" in Petershagen, kept the search button spinning for 105 s). The
   parcels whose
   cadastre address has the same street and house number are taken
   (`sharesAddress`, the matching the cascade uses). Where the cadastre
   publishes no addresses (Bayern, Berlin, Bremen), the parcel at the point
   is taken instead, and the preview says so. A parcel at the point that
   carries another house number is the neighbour's and is not taken. Road
   parcels are never taken by address.

## What is stored

A picked outline is a manual boundary (`manualBoundary` in
`shared/parcel-picker.ts`): source `manual`, confidence 1, no review flag,
so it survives a re-analysis like a dragged one. Its provider is
`manual-parcels` and its evidence names the cadastre source, every address
added and the limitations: the open cadastre services are a screening aid,
not the certified record of the Kataster office, and in Bayern the parcels
are traced to about half a metre. Once a corner has been dragged, the
outline is a drawing (provider `manual`, no evidence), and later picks keep
it that way.

## Limitations

- A capped cadastre answer (dense towns) may lack parcels; the editor says
  so, and a tap further out loads more.
- Neighbouring parcels share their lines, but services round coordinates
  differently, and in Bayern the traced parcels leave the width of the drawn
  line between neighbours. Parts and holes under 1 m², or narrower than
  1 m on average, left by a union or a difference are dropped, so no seam
  stays along the old line. A narrow part or hole that is (mostly) the
  parcel just picked is kept: a strip parcel half a metre wide, tapped on
  its own, used to be dropped as a sliver, so the tap reported "added" and
  changed nothing.
- Only taps on the map itself count: a click on the zoom buttons or a notice
  never toggles the parcel underneath. Double-click zoom is off while
  Parcels or Address is active, because a double click would toggle the
  parcel twice; zoom with the buttons or the wheel.
- Adding a road parcel by tap is allowed, with a warning: a site can span a
  private access road, but the cascade never takes one on its own.
- A further address is stored in the boundary's evidence and, since
  cascade v17, on the location (`siteAddresses`, at most 20). A later
  automatic run joins the parcels of that address that border the site,
  except roads and up to the site's area limit. As long as the manual
  outline stands, a re-analysis keeps it anyway; the addresses matter once
  the outline is reset to the automatic one and the location is analysed
  again. Removing parcels by hand removes no stored address.

Tests: `shared/parcel-picker.test.ts` (geometry, narrow parcels, second
tap, stored boundary), `main/services/parcels/parcel-picker.service.test.ts`
(lookup, address matching, which parcels an address reads) and
`renderer/src/lib/boundaryUndo.test.ts` (which edit the save prompt shows).
