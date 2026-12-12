import { handler, HttpError, requireUser } from "@/lib/auth";
import { aboutMedia, joinMediaNotes, mediaKindOf, splitMediaNotes } from "@/lib/lookup";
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
  // Save what it found: the cover, and pages its row didn't link to yet (once each).
  const split = splitMediaNotes(r.notes);
  const patch: { cover?: string; notes?: string } = {};
  if (about?.cover && !r.cover) patch.cover = about.cover;
  if (split.head && about) {
    const have = split.head.links;
    const extra = about.links.filter((l) => !have.some((h) => h.url === l.url || h.label === l.label));
    if (extra.length) patch.notes = joinMediaNotes({ ...split.head, links: [...have, ...extra] }, split.rest);
  }
  if (Object.keys(patch).length) await updateReminder(u, id, patch).catch(() => null);
  return Response.json({
    title: r.title,
    summary: about?.summary ?? "",
    cover: r.cover ?? about?.cover ?? null,
    source: about?.source ?? null,
    links: about?.links ?? [],
    search: about?.search ?? null,
    kind: about?.kind ?? null,
  });
});
