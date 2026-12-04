import { handler, HttpError } from "@/lib/auth";
import { userByToken } from "@/lib/capture";
import { extractCaptureForm, extractCaptureText } from "@/lib/capture-text";
import { candidateLines, describeSuggestion, lookupScreenshot, matchNotes } from "@/lib/lookup";
import { addPhoto, imageFromForm, MAX_UPLOAD_BYTES, PhotoError } from "@/lib/photos";
import { catLabel } from "@/lib/category-tree";
import { createFromText, deleteReminder, listCategories, toDTO } from "@/lib/reminders";
import type { PhotoDTO } from "@/lib/types";

/**
 * Add a reminder from outside the app (Siri Shortcut, scripts, etc.).
 *
 *   POST /api/capture?token=YOUR_TOKEN
 *   Body: plain text, a form, or JSON {"text": "..."} (any key case;
 *   see src/lib/capture-text.ts). Or put it in the URL: &text=...
 *
 * The token can also be sent as "Authorization: Bearer YOUR_TOKEN".
 *
 * With a photo (multipart form, e.g. from the share sheet): the image in any
 * field, "imageText" with the text the iPhone read from it, and optionally
 * "text" such as "#movies". The app looks up the book or movie it shows and
 * uses that as the title.
 */
export const POST = handler(async (req: Request) => {
  const url = new URL(req.url);
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const user = await userByToken(url.searchParams.get("token") ?? bearer);
  if (!user) throw new HttpError(401, "Invalid token");

  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  let text = "";
  let notes: string | undefined;
  let file: File | null = null;
  let imageText = "";
  if (type.includes("multipart/form-data")) {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 200_000)
      throw new HttpError(413, "That photo is too large. Add a Convert Image (JPEG) step to the Shortcut.");
    const form = await req.formData().catch(() => null);
    if (!form) throw new HttpError(400, "Couldn't read the form the Shortcut sent");
    const c = extractCaptureForm(form);
    text = c.text;
    notes = c.notes;
    imageText = c.imageText;
    file = imageFromForm(form);
  } else {
    const raw = await req.text();
    const captured = extractCaptureText(raw, type, url.searchParams);
    text = captured.text;
    notes = captured.notes;
    if (!text) {
      // Log the shape (never the content) so a misconfigured Shortcut can be diagnosed.
      console.warn("capture: no text found", { contentType: type, bytes: raw.length });
    }
  }
  text = text.slice(0, 1000);
  if (!text && !file) throw new HttpError(400, "Nothing to add: the Shortcut didn't send any text");

  // A photo: look up what it shows. Wikipedia can rate-limit servers; the app
  // can retry from your phone later ("Find book or movie").
  let title: string | undefined;
  let detail: string | null = null;
  if (file) {
    const [match] = imageText ? await lookupScreenshot(imageText).catch(() => []) : [];
    if (match) {
      title = match.title;
      detail = describeSuggestion(match);
      notes = [matchNotes(match), notes].filter(Boolean).join("\n\n");
    } else {
      title = candidateLines(imageText)[0] ?? "Photo";
    }
  }

  const r = await createFromText(user, text, { source: "shortcut", notes, title });
  let photo: PhotoDTO | null = null;
  if (file) {
    try {
      photo = await addPhoto(user.id, r.id, Buffer.from(await file.arrayBuffer()), imageText);
    } catch (e) {
      await deleteReminder(user.id, r.id);
      if (e instanceof PhotoError) throw new HttpError(400, e.message);
      throw e;
    }
  }
  const cats = r.categoryId ? await listCategories(user.id) : [];
  const cat = cats.find((c) => c.id === r.categoryId);
  const where = cat ? catLabel(cat, cats) : "Inbox";
  // An alarm within 12 hours: minutes until it, so the Shortcut can also start
  // an iPhone Clock timer (which rings even when the phone is locked).
  const minsLeft = r.dueAt ? Math.round((r.dueAt.getTime() - Date.now()) / 60_000) : 0;
  const timerMinutes = r.alarm && !r.allDay && minsLeft > 0 && minsLeft <= 12 * 60 ? minsLeft : null;
  const when = r.dueAt
    ? r.dueAt.toLocaleString("en-US", {
        timeZone: user.timezone,
        weekday: "short",
        month: "short",
        day: "numeric",
        ...(r.allDay ? {} : { hour: "numeric", minute: "2-digit" }),
      })
    : null;
  return Response.json(
    {
      ok: true,
      message: timerMinutes && timerMinutes <= 180
        ? `Alarm set: “${r.title}” in ${timerMinutes} min`
        : r.expiresOn
          ? `Added “${r.title}” to ${where} · expires ${new Date(`${r.expiresOn}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}`
          : `Added “${r.title}”${detail ? ` (${detail})` : ""} to ${where}${when ? ` for ${when}` : ""}`,
      // For a Shortcut that also starts a real iPhone timer (rings when locked).
      timerMinutes,
      alarm: r.alarm,
      reminder: toDTO(r, photo ? [photo] : undefined),
    },
    { status: 201 },
  );
});
