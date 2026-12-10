import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { validTz } from "@/lib/tz";
import { moveAllDayReminders } from "@/lib/reminders";

export const dynamic = "force-dynamic";

export const GET = handler(async (req: Request) => {
  const u = await requireUser();
  const origin = new URL(req.url).origin;
  const inbound = process.env.INBOUND_EMAIL_ADDRESS; // e.g. abc123@inbound.postmarkapp.com
  const [local, domain] = inbound?.split("@") ?? [];
  return Response.json({
    email: u.email,
    timezone: u.timezone,
    captureUrl: `${origin}/api/capture?token=${u.inboxToken}`,
    inboxEmail: local && domain ? `${local}+${u.inboxToken}@${domain}` : null,
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? null,
    timerAlarm: u.timerAlarm,
    allDayTime: u.allDayTime,
    signupsOpen: process.env.ALLOW_SIGNUPS !== "false",
  });
});

/** Delete the account and everything in it (reminders, photos, categories, devices). */
export const DELETE = handler(async () => {
  const u = await requireUser();
  const db = await getDb();
  await db.delete(schema.users).where(eq(schema.users.id, u.id));
  return Response.json({ ok: true });
});

export const PATCH = handler(async (req: Request) => {
  const u = await requireUser();
  const body = (await req.json().catch(() => ({}))) as { timezone?: string; timerAlarm?: unknown; allDayTime?: unknown; newPassword?: unknown };
  const set: Partial<typeof schema.users.$inferInsert> = {};
  if (body.timezone !== undefined) {
    const tz = validTz(body.timezone);
    if (!tz) throw new HttpError(400, "Unknown time zone");
    set.timezone = tz;
  }
  if (typeof body.timerAlarm === "boolean") set.timerAlarm = body.timerAlarm;
  if (body.allDayTime !== undefined) {
    if (typeof body.allDayTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.allDayTime))
      throw new HttpError(400, "Pick a time like 09:00");
    set.allDayTime = body.allDayTime;
  }
  // Being signed in is the proof it's you, so the old password isn't needed (it may be forgotten).
  if (body.newPassword !== undefined) {
    if (typeof body.newPassword !== "string" || body.newPassword.length < 8 || body.newPassword.length > 200)
      throw new HttpError(400, "Use at least 8 characters");
    set.passwordHash = await bcrypt.hash(body.newPassword, 10);
  }
  if (!Object.keys(set).length) throw new HttpError(400, "Nothing to change");
  const db = await getDb();
  await db.update(schema.users).set(set).where(eq(schema.users.id, u.id));
  // Existing all-day reminders follow the new time.
  const moved = set.allDayTime && set.allDayTime !== u.allDayTime ? await moveAllDayReminders({ ...u, ...set }, set.allDayTime) : 0;
  return Response.json({ ok: true, moved });
});
