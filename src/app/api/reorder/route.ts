import { z } from "zod";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { reorder } from "@/lib/reminders";

const Body = z.object({ kind: z.enum(["reminders", "categories"]), ids: z.array(z.string().uuid()).min(1).max(500) });

/** Drag and drop: saves the new order of a list's reminders, or of categories. */
export const POST = handler(async (req: Request) => {
  const u = await requireUser();
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Invalid input");
  await reorder(u.id, body.data.kind, body.data.ids);
  return Response.json({ ok: true });
});
