import { and, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { daysBetween, localDate, STORAGE_LABEL } from "@/lib/kitchen";
import { sendToUser } from "@/lib/push";

export const dynamic = "force-dynamic";

/**
 * Sends notifications for reminders that are due. Call it every minute from
 * a scheduler (cron-job.org, Vercel Cron, etc.) with
 *   Authorization: Bearer $CRON_SECRET   or   ?key=$CRON_SECRET
 *
 * A reminder is sent once when due. Alarms repeat every minute, and with
 * nagging on it is sent again every
 * `nagMinutes` until it's marked done.
 */
async function run(req: Request) {
  const secret = process.env.CRON_SECRET;
  const url = new URL(req.url);
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? url.searchParams.get("key");
  if (!secret || given !== secret) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const db = await getDb();
  const r = schema.reminders;
  const now = new Date();
  const due = await db
    .select()
    .from(r)
    .where(
      and(
        isNull(r.completedAt),
        isNotNull(r.dueAt),
        lte(r.dueAt, now),
        or(
          isNull(r.notifiedAt),
          and(sql`${r.nag}`, lte(r.notifiedAt, sql`now() - make_interval(mins => ${r.nagMinutes})`)),
          // Alarms keep going off every minute until stopped or snoozed.
          and(sql`${r.alarm}`, lte(r.notifiedAt, sql`now() - interval '50 seconds'`)),
        ),
      ),
    )
    .limit(500);

  const zones = new Map<string, string>();
  const userIds = [...new Set(due.map((d) => d.userId))];
  if (userIds.length) {
    const us = await db.select({ id: schema.users.id, tz: schema.users.timezone }).from(schema.users).where(inArray(schema.users.id, userIds));
    for (const u of us) zones.set(u.id, u.tz);
  }

  let sent = 0;
  for (const rem of due) {
    const again = rem.notifiedAt !== null;
    if (rem.expiresOn) {
      // Kitchen item: say when it expires.
      const n = daysBetween(localDate(now, zones.get(rem.userId) ?? "UTC"), rem.expiresOn);
      const when = n < 0 ? "Expired" : n === 0 ? "Expires today" : n === 1 ? "Expires tomorrow" : `Expires in ${n} days`;
      sent += await sendToUser(rem.userId, {
        title: `Use soon: ${rem.title}`,
        body: `${when}${rem.storage ? ` · ${STORAGE_LABEL[rem.storage]}` : ""}. Tap to mark it used or snooze.`,
        tag: rem.id,
        reminderId: rem.id,
        renotify: true,
        url: `/?r=${rem.id}`,
      });
      continue;
    }
    const body = rem.alarm
      ? "Alarm. Tap to stop or snooze."
      : again
      ? "Still not done. Tap to snooze or mark it done."
      : rem.timerStartedAt
        ? "Timer's up. Tap to snooze or mark it done."
        : rem.notes.split("\n")[0] || "Tap to snooze or mark it done.";
    sent += await sendToUser(rem.userId, {
      title: rem.alarm ? `⏰ ${rem.title}` : rem.timerStartedAt ? `⏱ ${rem.title}` : rem.title,
      body,
      tag: rem.id,
      reminderId: rem.id,
      renotify: true,
      // Opens the app on this reminder, with Done and Snooze ready.
      url: `/?r=${rem.id}`,
    });
  }
  if (due.length) {
    await db
      .update(r)
      .set({ notifiedAt: now })
      .where(inArray(r.id, due.map((d) => d.id)));
  }
  return Response.json({ due: due.length, sent });
}

export const GET = run;
export const POST = run;
