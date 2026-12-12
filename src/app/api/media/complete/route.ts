import { z } from "zod";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { completeMedia, matchNotes } from "@/lib/lookup";
import { MediaPick } from "@/lib/media-pick";

export const dynamic = "force-dynamic";

/** The match you picked, with its Wikipedia, IMDb and Spotify pages added, and the notes it makes. */
export const POST = handler(async (req: Request) => {
  await requireUser();
  const p = z.object({ media: MediaPick }).safeParse(await req.json().catch(() => null));
  if (!p.success) throw new HttpError(400, "Pick a match");
  const s = await Promise.race([completeMedia(p.data.media).catch(() => null), new Promise<null>((ok) => setTimeout(() => ok(null), 6000))]);
  const done = s ?? { ...p.data.media, url: p.data.media.links[0]?.url ?? "", score: 1 };
  return Response.json({ media: done, notes: matchNotes(done) });
});
