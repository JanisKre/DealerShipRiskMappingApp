/** Location details read from OpenStreetMap tags. */
import { z } from "zod";

// --- Additional OSM info (location details from OpenStreetMap tags) -------

export const OsmDetailsSchema = z.object({
  name: z.string().optional(),
  /** shop=... or amenity=... of the nearest OSM object. */
  category: z.string().optional(),
  website: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  openingHours: z.string().optional(),
  brand: z.string().optional(),
  /** OSM `operator`: often the dealer group behind a branch. */
  operator: z.string().max(300).optional(),
  /** OSM `second_hand`: "only" (used cars only), "yes" or "no". */
  secondHand: z.string().max(20).optional(),
  /** OSM `service:vehicle:*=yes` keys, e.g. "repairs", "tyres". */
  vehicleServices: z.array(z.string().max(60)).max(20).optional(),
  address: z
    .object({
      road: z.string().optional(),
      houseNumber: z.string().optional(),
      postcode: z.string().optional(),
      city: z.string().optional(),
    })
    .optional(),
});
export type OsmDetails = z.infer<typeof OsmDetailsSchema>;
