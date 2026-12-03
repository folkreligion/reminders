import { z } from "zod";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { deletePhoto, getPhotoBytes, setPhotoText } from "@/lib/photos";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** The image itself. ?thumb=1 for the small square version. */
export const GET = handler(async (req: Request, ctx: Ctx) => {
  const u = await requireUser();
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) throw new HttpError(404, "Not found");
  const bytes = await getPhotoBytes(u.id, id, new URL(req.url).searchParams.has("thumb"));
  if (!bytes) throw new HttpError(404, "Not found");
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": "image/jpeg",
      // Photos never change once uploaded.
      "cache-control": "private, max-age=31536000, immutable",
    },
  });
});

/** Save text read from the photo later (in the app). */
export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const u = await requireUser();
  const { id } = await ctx.params;
  const body = z.object({ text: z.string().max(5000) }).safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Expected {text}");
  const p = await setPhotoText(u.id, id, body.data.text);
  if (!p) throw new HttpError(404, "Not found");
  return Response.json(p);
});

export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const u = await requireUser();
  const { id } = await ctx.params;
  if (!(await deletePhoto(u.id, id))) throw new HttpError(404, "Not found");
  return Response.json({ ok: true });
});
