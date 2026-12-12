import { handler, HttpError, requireUser } from "@/lib/auth";
import { aboutMedia, mediaKindOf } from "@/lib/lookup";
import { getReminder, listCategories, updateReminder } from "@/lib/reminders";

type Ctx = { params: Promise<{ id: string }> };

/** What a book, movie or show is about (and its cover, saved for next time). */
export const GET = handler(async (_req: Request, ctx: Ctx) => {
  const u = await requireUser();
  const { id } = await ctx.params;
  const r = await getReminder(u.id, id);
  if (!r) throw new HttpError(404, "Not found");
  const cats = await listCategories(u.id);
  const cat = cats.find((c) => c.id === r.categoryId);
  const about = await aboutMedia(r, mediaKindOf(cat) ?? mediaKindOf(cats.find((c) => c.id === cat?.parentId)));
  if (about?.cover && !r.cover) await updateReminder(u, id, { cover: about.cover }).catch(() => null);
  return Response.json({
    title: r.title,
    summary: about?.summary ?? "",
    cover: r.cover ?? about?.cover ?? null,
    source: about?.source ?? null,
    links: about?.links ?? [],
  });
});
