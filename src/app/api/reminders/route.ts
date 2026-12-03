import { z } from "zod";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { createFromText, listReminders, toDTO } from "@/lib/reminders";

export const dynamic = "force-dynamic";

export const GET = handler(async () => {
  const u = await requireUser();
  return Response.json((await listReminders(u.id)).map(toDTO));
});

const Body = z.object({
  text: z.string().trim().min(1).max(1000),
  categoryId: z.string().uuid().nullable().optional(),
  notes: z.string().max(5000).optional(),
});

export const POST = handler(async (req: Request) => {
  const u = await requireUser();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Type something to remind you about");
  const r = await createFromText(u, parsed.data.text, {
    categoryId: parsed.data.categoryId ?? null,
    notes: parsed.data.notes,
  }).catch((e: Error) => {
    if (e.message === "Unknown category") throw new HttpError(400, e.message);
    throw e;
  });
  return Response.json(toDTO(r), { status: 201 });
});
