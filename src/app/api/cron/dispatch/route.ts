import { and, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import { alertTimes, alertsToSend, leadText, pruneTimes } from "@/lib/alerts";
import { getDb, schema } from "@/db";
import { addDaysToDate, daysBetween, localDate, STORAGE_LABEL } from "@/lib/kitchen";
import { sendToUser } from "@/lib/push";
import { buildSummary, summaryText } from "@/lib/summary";
import { MAX_SLEEP_MS, needsCheck, savePlan } from "@/lib/wake";

export const dynamic = "force-dynamic";

/**
 * Sends notifications for reminders that are due. Call it every minute from
 * a scheduler (cron-job.org, Vercel Cron, etc.) with
 *   Authorization: Bearer $CRON_SECRET   or   ?key=$CRON_SECRET
 *
 * A reminder is sent once when due. Alarms repeat every minute, and with
 * nagging on it is sent again every
 * `nagMinutes` until it's marked done. Early alerts ("1 hour before") are
 * sent once each, as their time comes.
 */
async function run(req: Request) {
  const secret = process.env.CRON_SECRET;
  const url = new URL(req.url);
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? url.searchParams.get("key");
  if (!secret || given !== secret) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const now = new Date();
  // Nothing can be due yet: leave the database asleep.
  if (!(await needsCheck(now.getTime()))) return Response.json({ skipped: true });

  const db = await getDb();
  const r = schema.reminders;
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
      alarm: rem.alarm,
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

  // Early alerts: reminders coming up within the longest alert (4 weeks).
  const upcoming = await db
    .select()
    .from(r)
    .where(
      and(
        isNull(r.completedAt),
        isNotNull(r.dueAt),
        gt(r.dueAt, now),
        lte(r.dueAt, sql`now() + interval '29 days'`),
        sql`jsonb_array_length(${r.alerts}) > 0`,
      ),
    )
    .limit(1000);
  let early = 0;
  let nextAlert = Infinity;
  for (const rem of upcoming) {
    if (!zones.has(rem.userId)) {
      const [u] = await db.select({ tz: schema.users.timezone }).from(schema.users).where(sql`${schema.users.id} = ${rem.userId}`);
      zones.set(rem.userId, u?.tz ?? "UTC");
    }
    const later = alertTimes(rem, zones.get(rem.userId)).filter((a) => a.at > now.getTime() && a.at < +rem.dueAt!);
    for (const a of later) nextAlert = Math.min(nextAlert, a.at);
    const go = alertsToSend(rem, now.getTime(), zones.get(rem.userId));
    if (!go.length) continue;
    // If several came due together (e.g. the time was just changed), send the nearest one.
    const a = go.sort((x, y) => x.min - y.min)[0];
    const at = new TZDate(rem.dueAt!, zones.get(rem.userId)!);
    const when = rem.allDay ? format(at, "EEE, MMM d") : format(at, a.min >= 1440 ? "EEE, MMM d 'at' h:mm a" : "h:mm a");
    early += await sendToUser(rem.userId, {
      title: rem.alarm ? `⏰ ${rem.title}` : rem.title,
      body: `${leadText(a.min)} · ${when}`,
      tag: `${rem.id}:${a.at}`,
      reminderId: rem.id,
      // Its Snooze button snoozes this early alert, not the reminder.
      alertAt: a.at,
      alarm: rem.alarm,
      renotify: true,
      url: `/?r=${rem.id}`,
    });
    await db
      .update(r)
      .set({ alertsSent: pruneTimes([...(rem.alertsSent ?? []), ...go.map((x) => x.at)], now.getTime()) })
      .where(sql`${r.id} = ${rem.id}`);
  }
  const morning = await sendMorningSummaries(now);

  // When the next thing is due, so the minutes before it can skip the database.
  const [soon] = await db
    .select({
      // Epoch milliseconds, so there's no date-text parsing to go wrong.
      due: sql<string | null>`extract(epoch from min(${r.dueAt}) filter (where ${r.dueAt} > now())) * 1000`,
      nag: sql<string | null>`extract(epoch from min(${r.notifiedAt} + make_interval(mins => ${r.nagMinutes})) filter (where ${r.nag} and ${r.dueAt} <= now() and ${r.notifiedAt} is not null)) * 1000`,
      ringing: sql<boolean | null>`bool_or(${r.alarm} and ${r.dueAt} <= now())`,
    })
    .from(r)
    .where(and(isNull(r.completedAt), isNotNull(r.dueAt)));
  const times = [
    soon?.due != null ? Number(soon.due) : Infinity,
    soon?.nag != null ? Number(soon.nag) : Infinity,
    soon?.ringing ? now.getTime() + 60_000 : Infinity,
    nextAlert,
    morning.next,
  ];
  const nextAt = Math.min(now.getTime() + MAX_SLEEP_MS, ...times.filter((t) => Number.isFinite(t)));
  await savePlan(now.getTime(), nextAt);
  return Response.json({ due: due.length, sent, early, morning: morning.sent, nextAt: new Date(nextAt).toISOString() });
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Each morning at your chosen time: what's still to do, focus tasks, today's all-day items and the weather. */
async function sendMorningSummaries(now: Date) {
  const db = await getDb();
  const u = schema.users;
  const people = await db.select().from(u).where(sql`(${u.prefs}->'morning'->>'on') = 'true'`);
  let sent = 0;
  let next = Infinity;
  for (const p of people) {
    const m = p.prefs?.morning;
    if (!m) continue;
    const today = localDate(now, p.timezone);
    // Tomorrow's is the next one once today's is sent (or would be skipped).
    next = Math.min(next, atLocal(addDaysToDate(today, 1), m.time, p.timezone));
    if (p.prefs?.morningSent === today) continue;
    const hhmm = new Intl.DateTimeFormat("en-GB", { timeZone: p.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
    const late = toMin(hhmm) - toMin(m.time);
    if (late < 0) {
      next = Math.min(next, atLocal(today, m.time, p.timezone));
      continue;
    }
    // Mark it first, so an overlapping run can't send it twice.
    await db.update(u).set({ prefs: sql`coalesce(${u.prefs}, '{}'::jsonb) || ${JSON.stringify({ morningSent: today })}::jsonb` }).where(eq(u.id, p.id));
    if (late > 180) continue; // turned on later in the day: start tomorrow
    const { title, body } = summaryText(await buildSummary(p, now));
    sent += await sendToUser(p.id, { title, body, tag: `morning:${today}`, renotify: true, url: "/?summary=1" });
  }
  return { sent, next };
}

/** The instant of a local date ("2026-12-17") and time ("07:30") in a time zone. */
function atLocal(date: string, hhmm: string, tz: string) {
  const [y, mo, d] = date.split("-").map(Number);
  return new TZDate(y, mo - 1, d, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5)), tz).getTime();
}

export const GET = run;
export const POST = run;
