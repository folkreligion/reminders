import { handler, HttpError } from "@/lib/auth";
import { userByToken } from "@/lib/capture";
import { extractCaptureText } from "@/lib/capture-text";
import { categoryDTO, createFromText, listCategories, toDTO } from "@/lib/reminders";

/**
 * Add a reminder from outside the app (Siri Shortcut, scripts, etc.).
 *
 *   POST /api/capture?token=YOUR_TOKEN
 *   Body: plain text, a form, or JSON {"text": "..."} (any key case;
 *   see src/lib/capture-text.ts). Or put it in the URL: &text=...
 *
 * The token can also be sent as "Authorization: Bearer YOUR_TOKEN".
 */
export const POST = handler(async (req: Request) => {
  const url = new URL(req.url);
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const user = await userByToken(url.searchParams.get("token") ?? bearer);
  if (!user) throw new HttpError(401, "Invalid token");

  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  const raw = await req.text();
  const captured = extractCaptureText(raw, type, url.searchParams);
  const text = captured.text.slice(0, 1000);
  const notes = captured.notes;
  if (!text) {
    // Log the shape (never the content) so a misconfigured Shortcut can be diagnosed.
    console.warn("capture: no text found", { contentType: type, bytes: raw.length });
    throw new HttpError(400, "Nothing to add: the Shortcut didn't send any text");
  }

  const r = await createFromText(user, text, { source: "shortcut", notes });
  const cat = r.categoryId ? (await listCategories(user.id)).find((c) => c.id === r.categoryId) : null;
  const where = cat ? categoryDTO(cat).name : "Inbox";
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
    { ok: true, message: `Added “${r.title}” to ${where}${when ? ` for ${when}` : ""}`, reminder: toDTO(r) },
    { status: 201 },
  );
});
