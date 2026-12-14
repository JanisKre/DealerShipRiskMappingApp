/** Dealer directory status and place search suggestions. */
import { z } from "zod";

export const DealerDirectoryStatusSchema = z.object({
  release: z.string(),
  retrievedAt: z.string(),
  count: z.number().int().nonnegative(),
});
export type DealerDirectoryStatus = z.infer<typeof DealerDirectoryStatusSchema>;

export const DealerDirectoryUpdateSchema = z.object({
  latestRelease: z.string(),
  checkedAt: z.string(),
  updateAvailable: z.boolean(),
});
export type DealerDirectoryUpdate = z.infer<typeof DealerDirectoryUpdateSchema>;

const PlaceSourceSchema = z.enum(["osm", "overture"]);

export const PlaceSuggestionSchema = z.object({
  label: z.string(),
  lat: z.number(),
  lon: z.number(),
  /** Source of the label shown next to the suggestion. */
  source: PlaceSourceSchema.optional(),
  /** Every source that knows the place; both = confirmed. */
  sources: z.array(PlaceSourceSchema).optional(),
  /** No source knows the street; the point may lie off the site. */
  approximate: z.boolean().optional(),
  /** Saved portfolio locations this place already is (local notes excerpt). */
  portfolio: z
    .array(
      z.object({
        sessionId: z.string(),
        sessionName: z.string(),
        dealershipId: z.string(),
        name: z.string(),
        notesExcerpt: z.string().optional(),
      }),
    )
    .optional(),
});
export type PlaceSuggestion = z.infer<typeof PlaceSuggestionSchema>;
