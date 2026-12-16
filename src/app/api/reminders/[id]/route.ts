import { z } from "zod";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { deleteReminder, toDTO, updateReminder } from "@/lib/reminders";

type Ctx = { params: Promise<{ id: string }> };

const Patch = z
  .object({
    title: z.string().max(500),
    notes: z.string().max(5000),
    dueAt: z.string().datetime({ offset: true }).nullable(),
    allDay: z.boolean(),
    recurrence: z
      .object({
        freq: z.enum(["daily", "weekdays", "weekly", "monthly", "yearly"]),
        interval: z.number().int().min(1).max(365),
      })
      .nullable(),
    nag: z.boolean(),
    nagMinutes: z.number().int().min(1).max(1440),
    categoryId: z.string().uuid().nullable(),
    completed: z.boolean(),
    snoozeUntil: z.string().datetime({ offset: true }),
    timerSeconds: z.number().int().min(1).max(7 * 86400).nullable(),
    alarm: z.boolean(),
    alerts: z.array(z.number().int().min(1).max(40320)).max(10),
    dismissAlert: z.number().int().positive(),
    alertSnoozeUntil: z.string().datetime({ offset: true }).nullable(),
    expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    storage: z.enum(["fridge", "freezer", "pantry"]).nullable(),
    focused: z.boolean(),
    position: z.number().finite(),
    parentId: z.string().uuid().nullable(),
    url: z.string().max(2000).nullable(),
    cover: z.string().url().max(2000).nullable(),
    cuisine: z.string().max(60).nullable(),
    spot: z
      .object({
        name: z.string().trim().min(1).max(200),
        address: z.string().trim().max(300).optional(),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
      })
      .nullable(),
    place: z
      .object({
        name: z.string().trim().min(1).max(200),
        address: z.string().trim().max(300).optional(),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        radius: z.number().min(50).max(5000),
        on: z.enum(["arrive", "leave"]),
      })
      .nullable(),
  })
  .partial();

export const PATCH = handler(async (req: Request, { params }: Ctx) => {
  const u = await requireUser();
  const { id } = await params;
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid input");
  const res = await updateReminder(u, id, parsed.data).catch((e: Error) => {
    if (e.message === "Unknown category" || e.message === "Unknown reminder") throw new HttpError(400, e.message);
    throw e;
  });
  if (!res) throw new HttpError(404, "Not found");
  return Response.json({ reminder: toDTO(res.reminder), spawned: res.spawned ? toDTO(res.spawned) : null });
});

export const DELETE = handler(async (_req: Request, { params }: Ctx) => {
  const u = await requireUser();
  const { id } = await params;
  // Already gone counts as deleted (e.g. sent twice, or from another device).
  await deleteReminder(u.id, id);
  return Response.json({ ok: true });
});
