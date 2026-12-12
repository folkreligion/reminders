import { z } from "zod";

/** A match picked from the title search, sent back to be saved. */
export const MediaPick = z.object({
  title: z.string().trim().min(1).max(500),
  creator: z.string().trim().max(200).nullable(),
  year: z.number().int().min(0).max(3000).nullable(),
  kind: z.enum(["book", "movie", "show", "music"]),
  cover: z.string().url().max(2000).nullable(),
  release: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  links: z.array(z.object({ label: z.string().max(40), url: z.string().url().max(2000) })).max(10),
});
