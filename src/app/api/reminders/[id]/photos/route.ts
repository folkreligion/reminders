import { z } from "zod";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { addPhoto, imageFromForm, PhotoError } from "@/lib/photos";

export const dynamic = "force-dynamic";

/** Attach a photo: multipart form with the image (any field name) and optional "text" read from it. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) throw new HttpError(404, "Reminder not found");
  const form = await req.formData().catch(() => null);
  const file = form && imageFromForm(form);
  if (!file) throw new HttpError(400, "No photo was sent");
  const text = form.get("text");
  try {
    const photo = await addPhoto(u.id, id, Buffer.from(await file.arrayBuffer()), typeof text === "string" ? text : "");
    return Response.json(photo, { status: 201 });
  } catch (e) {
    if (e instanceof PhotoError) throw new HttpError(400, e.message);
    throw e;
  }
});
