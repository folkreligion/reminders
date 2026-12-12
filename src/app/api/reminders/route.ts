import { z } from "zod";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { photosByReminder } from "@/lib/photos";
import { createFromText, listReminders, toDTO } from "@/lib/reminders";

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
  // Added from a day's list (Today, a calendar day): used only when the text has no date.
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  // A subtask of this reminder.
  parentId: z.string().uuid().nullable().optional(),
  // A matched book's cover or movie's poster.
  cover: z.string().url().max(2000).nullable().optional(),
});

export const POST = handler(async (req: Request) => {
  const u = await requireUser();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || (!parsed.data.text && !parsed.data.title)) throw new HttpError(400, "Type something to remind you about");
  const r = await createFromText(u, parsed.data.text, {
    categoryId: parsed.data.categoryId ?? null,
    notes: parsed.data.notes,
    title: parsed.data.title,
    creator: parsed.data.creator,
    day: parsed.data.day,
    parentId: parsed.data.parentId,
    cover: parsed.data.cover,
  }).catch((e: Error) => {
    if (["Unknown category", "Unknown reminder", "Nothing to add"].includes(e.message)) throw new HttpError(400, e.message);
    throw e;
  });
  return Response.json(toDTO(r, []), { status: 201 });
});
