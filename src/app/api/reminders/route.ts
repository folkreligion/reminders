import { z } from "zod";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { photosByReminder } from "@/lib/photos";
import { createFromText, listReminders, toDTO } from "@/lib/reminders";
import { completeMedia, matchNotes } from "@/lib/lookup";
import { MediaPick } from "@/lib/media-pick";

export const dynamic = "force-dynamic";

export const GET = handler(async () => {
  const u = await requireUser();
  const list = await listReminders(u.id);
  const photos = await photosByReminder(
    u.id,
    list.map((r) => r.id),
  );
  return Response.json(list.map((r) => toDTO(r, photos.get(r.id) ?? [])));
});

const Body = z.object({
  text: z.string().trim().max(1000).default(""),
  // Used as the title when the text has none of its own (e.g. a photo's match).
  title: z.string().trim().max(500).optional(),
  categoryId: z.string().uuid().nullable().optional(),
  notes: z.string().max(5000).optional(),
  // Books/movies/TV: the author or director, typed in its own box.
  creator: z.string().trim().max(200).optional(),
  // Books/movies/TV: the year, typed in its own box.
  year: z.number().int().min(1000).max(2200).optional(),
  // Added from a day's list (Today, a calendar day): used only when the text has no date.
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  // A subtask of this reminder.
  parentId: z.string().uuid().nullable().optional(),
  // A matched book's cover or movie's poster.
  cover: z.string().url().max(2000).nullable().optional(),
  // A book/movie/show/album picked from the title search.
  media: MediaPick.optional(),
  // Add the title as typed: don't look it up.
  exact: z.boolean().optional(),
  // A movie's release day (from a photo's match): one still to come gets a reminder that day.
  release: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const POST = handler(async (req: Request) => {
  const u = await requireUser();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || (!parsed.data.text && !parsed.data.title)) throw new HttpError(400, "Type something to remind you about");
  let { notes, cover, title } = parsed.data;
  let url: string | undefined;
  let release: string | null = parsed.data.release ?? null;
  const m = parsed.data.media;
  if (m) {
    // Its Wikipedia, IMDb and Spotify pages too (a slow source doesn't hold it up).
    const done = (await Promise.race([completeMedia(m).catch(() => null), new Promise<null>((ok) => setTimeout(() => ok(null), 5000))])) ?? { ...m };
    title = m.title;
    notes = [matchNotes(done), notes].filter(Boolean).join("\n\n");
    cover = done.cover ?? cover;
    url = done.links[0]?.url;
    release = ("release" in done ? done.release : null) ?? m.release ?? null;
  }
  const r = await createFromText(u, m ? "" : parsed.data.text, {
    categoryId: parsed.data.categoryId ?? null,
    notes,
    title,
    creator: parsed.data.creator,
    year: parsed.data.year,
    day: parsed.data.day,
    parentId: parsed.data.parentId,
    cover,
    url,
    exact: parsed.data.exact,
    release,
  }).catch((e: Error) => {
    if (["Unknown category", "Unknown reminder", "Nothing to add"].includes(e.message)) throw new HttpError(400, e.message);
    throw e;
  });
  return Response.json(toDTO(r, []), { status: 201 });
});
