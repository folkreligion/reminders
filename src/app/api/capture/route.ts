import { handler, HttpError } from "@/lib/auth";
import { userByToken } from "@/lib/capture";
import { categoryDTO, createFromText, listCategories, toDTO } from "@/lib/reminders";

/**
 * Add a reminder from outside the app (Siri Shortcut, scripts, etc.).
 *
 *   POST /api/capture?token=YOUR_TOKEN
 *   Body: plain text, or JSON {"text": "..."}
 *
 * The token can also be sent as "Authorization: Bearer YOUR_TOKEN".
 */
export const POST = handler(async (req: Request) => {
  const url = new URL(req.url);
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const user = await userByToken(url.searchParams.get("token") ?? bearer);
  if (!user) throw new HttpError(401, "Invalid token");

  let text = "";
  let notes: string | undefined;
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as { text?: unknown; notes?: unknown };
    text = typeof body.text === "string" ? body.text : "";
    notes = typeof body.notes === "string" ? body.notes : undefined;
  } else if (type.includes("form")) {
    const form = await req.formData();
    text = String(form.get("text") ?? "");
  } else {
    text = await req.text();
  }
  text = text.trim().slice(0, 1000);
  if (!text) throw new HttpError(400, "Nothing to add");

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
