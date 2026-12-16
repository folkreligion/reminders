import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { validTz } from "@/lib/tz";
import { moveAllDayReminders } from "@/lib/reminders";

export const dynamic = "force-dynamic";

// Settings shared by all your devices; each one given replaces the old value.
const PrefsPatch = z
  .object({
    collapsed: z.array(z.string().max(60)).max(200),
    autoNudge: z.boolean(),
    nudgeMinutes: z.number().int().min(5).max(1440),
    alarmSound: z.string().regex(/^[a-z0-9-]{1,30}$/),
    morning: z.object({
      on: z.boolean(),
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
      place: z.string().max(120).optional(),
    }),
    leftoverDays: z.number().int().min(1).max(30),
    homeTiles: z.array(z.string().max(30)).max(30),
    homeCards: z.array(z.string().max(40)).max(40),
    homeGroups: z.array(z.object({ id: z.string().regex(/^[a-z0-9]{1,20}$/), name: z.string().trim().min(1).max(60), ids: z.array(z.string().uuid()).max(100) })).max(20),
    homeCollections: z.array(z.string().uuid()).max(100),
    sorts: z
      .record(
        z.string().max(60),
        z.object({ order: z.enum(["manual", "due", "newest", "oldest", "title", "category", "cuisine"]), triggeredFirst: z.boolean(), grouped: z.boolean() }),
      )
      .refine((r) => Object.keys(r).length <= 300),
  })
  .partial();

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
    prefs: u.prefs ?? {},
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
  const body = (await req.json().catch(() => ({}))) as {
    timezone?: string;
    timerAlarm?: unknown;
    allDayTime?: unknown;
    newPassword?: unknown;
    prefs?: unknown;
  };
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
  if (body.prefs !== undefined) {
    const p = PrefsPatch.safeParse(body.prefs);
    if (!p.success) throw new HttpError(400, "Invalid settings");
    set.prefs = { ...(u.prefs ?? {}), ...p.data };
  }
  if (!Object.keys(set).length) throw new HttpError(400, "Nothing to change");
  const db = await getDb();
  await db.update(schema.users).set(set).where(eq(schema.users.id, u.id));
  // Existing all-day reminders follow the new time.
  const moved = set.allDayTime && set.allDayTime !== u.allDayTime ? await moveAllDayReminders({ ...u, ...set }, set.allDayTime) : 0;
  return Response.json({ ok: true, moved });
});
