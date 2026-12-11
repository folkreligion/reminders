import { handler, HttpError, requireUser } from "@/lib/auth";
import { describeSuggestion } from "@/lib/lookup";
import { SECTION_LABEL } from "@/lib/media-capture";
import { imageFromForm, MAX_UPLOAD_BYTES } from "@/lib/photos";
import { toDTO } from "@/lib/reminders";
import { addScreenshot, PhotoError } from "@/lib/screenshot";

export const dynamic = "force-dynamic";

/**
 * New reminder from a photo (the iPhone app): multipart form with the image,
 * "imageText" read from it on the phone, optional "text" typed with it and
 * "categoryId". Books, movies, shows, things to buy and websites are filed
 * in Media's sections, with links.
 */
export const POST = handler(async (req: Request) => {
  const u = await requireUser();
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 200_000) throw new HttpError(413, "That photo is too large");
  const form = await req.formData().catch(() => null);
  if (!form) throw new HttpError(400, "Couldn't read the photo");
  const file = imageFromForm(form);
  const str = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string) : "");
  const categoryId = /^[0-9a-f-]{36}$/i.test(str("categoryId")) ? str("categoryId") : null;
  try {
    const { r, photo, sorted, where } = await addScreenshot(u, {
      typed: str("text").slice(0, 1000),
      imageText: str("imageText").slice(0, 20_000),
      image: file ? Buffer.from(await file.arrayBuffer()) : null,
      categoryId,
      source: "photo",
    });
    const m = sorted.matches[0];
    return Response.json(
      {
        reminder: toDTO(r, photo ? [photo] : undefined),
        where,
        detail: m ? describeSuggestion(m) : sorted.section ? SECTION_LABEL[sorted.section] : null,
        links: sorted.links,
      },
      { status: 201 },
    );
  } catch (e) {
    if (e instanceof PhotoError) throw new HttpError(400, e.message);
    throw e;
  }
});
