import { z } from "zod";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { siteIn } from "@/lib/media-capture";
import { toDTO } from "@/lib/reminders";
import { addShared } from "@/lib/share";

export const dynamic = "force-dynamic";

const Body = z.object({
  url: z.string().max(2000).nullable().optional(),
  text: z.string().max(2000).default(""),
  categoryId: z.string().uuid().nullable().optional(),
});

/**
 * Shared from another app (the iPhone share sheet) or a pasted link: a web
 * page is looked up (book, movie, show, album, product or website) and filed.
 */
export const POST = handler(async (req: Request) => {
  const u = await requireUser();
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) throw new HttpError(400, "Nothing to add");
  const raw = p.data.url?.trim() || null;
  const url = raw && /^https?:\/\//i.test(raw) ? raw : siteIn(p.data.text) ?? null;
  if (!url && !p.data.text.trim()) throw new HttpError(400, "Nothing to add");
  try {
    const { r, where, detail, links } = await addShared(u, { url, text: p.data.text, categoryId: p.data.categoryId ?? null });
    return Response.json({ reminder: toDTO(r, []), where, detail, links }, { status: 201 });
  } catch (e) {
    if (e instanceof Error && ["Unknown category", "Nothing to add"].includes(e.message)) throw new HttpError(400, e.message);
    throw e;
  }
});
