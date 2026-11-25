# Editing a lot boundary

A boundary is edited on the map (layer panel → Edit → "Edit boundaries", the
review notice's "Correct", or the detail dialog's "Edit on map"). The notice
at the top of the map then offers three tools. Points acts on every
visible outline; Parcels and Address act on the selected location.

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

Every step goes through `updateBoundaryAndRescore` like a dragged corner:
it is one entry in the undo history (Ctrl+Z / ⌘Z), the risk is rescored at
once, and the vehicles are recounted when the edit is saved.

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
3. The parcels within 100 m of that point are read. The parcels whose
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
  stays along the old line.
- Only taps on the map itself count: a click on the zoom buttons or a notice
  never toggles the parcel underneath. Double-click zoom is off while
  Parcels or Address is active, because a double click would toggle the
  parcel twice; zoom with the buttons or the wheel.
- Adding a road parcel by tap is allowed, with a warning: a site can span a
  private access road, but the cascade never takes one on its own.
- A further address is stored in the boundary's evidence only. It is not
  passed to a later automatic run; the manual outline itself is kept.

Tests: `shared/parcel-picker.test.ts` (geometry, stored boundary) and
`main/services/parcel-picker.service.test.ts` (lookup, address matching).
