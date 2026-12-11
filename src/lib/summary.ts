import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { TZDate } from "@date-fns/tz";
import { getDb, schema } from "@/db";
import type { User } from "@/db/schema";
import { toDTO } from "./reminders";
import { localDate } from "./kitchen";
import type { ReminderDTO } from "./types";
import { getWeather, unitFor, weatherLine, type Weather } from "./weather";

export type Summary = {
  date: string;
  weather: Weather | null;
  /** Went off and still not done. */
  triggered: ReminderDTO[];
  focus: ReminderDTO[];
  /** Today's all-day reminders (daily items too). */
  allDay: ReminderDTO[];
  /** Today's reminders with a time still to come. */
  later: ReminderDTO[];
};

/** What still needs doing this morning, and the weather. */
export async function buildSummary(user: User, now = new Date()): Promise<Summary> {
  const db = await getDb();
  const r = schema.reminders;
  const rows = await db
    .select()
    .from(r)
    .where(and(eq(r.userId, user.id), isNull(r.completedAt), isNull(r.parentId)))
    .orderBy(sql`${r.dueAt} asc nulls last`);
  const today = localDate(now, user.timezone);
  const endOfToday = (() => {
    const [y, m, d] = today.split("-").map(Number);
    return new TZDate(y, m - 1, d + 1, 0, 0, 0, user.timezone).getTime();
  })();
  const isToday = (d: Date) => localDate(d, user.timezone) === today;
  const triggered = rows.filter((x) => x.dueAt && x.dueAt <= now && !(x.allDay && isToday(x.dueAt)) && !x.expiresOn);
  const allDay = rows.filter((x) => x.dueAt && x.allDay && isToday(x.dueAt));
  const later = rows.filter((x) => x.dueAt && !x.allDay && x.dueAt > now && x.dueAt.getTime() < endOfToday);
  const focus = rows.filter((x) => x.focused);
  const m = user.prefs?.morning;
  const weather = m?.lat !== undefined && m?.lng !== undefined ? await getWeather(m.lat, m.lng, unitFor(user.timezone)) : null;
  if (weather && m?.place) weather.place = m.place;
  return { date: today, weather, triggered: triggered.map((x) => toDTO(x)), focus: focus.map((x) => toDTO(x)), allDay: allDay.map((x) => toDTO(x)), later: later.map((x) => toDTO(x)) };
}

const list = (xs: ReminderDTO[], n = 3) => xs.slice(0, n).map((x) => x.title).join(", ") + (xs.length > n ? ` +${xs.length - n}` : "");

/** The notification's title and body. */
export function summaryText(s: Summary): { title: string; body: string } {
  const title = s.weather ? `Good morning · ${weatherLine(s.weather)}` : "Good morning ☀️";
  const parts: string[] = [];
  if (s.triggered.length) parts.push(`${s.triggered.length} still to do: ${list(s.triggered)}`);
  if (s.focus.length) parts.push(`★ ${list(s.focus, 2)}`);
  if (s.allDay.length) parts.push(`Today: ${list(s.allDay)}`);
  if (s.later.length) parts.push(`Later: ${list(s.later, 2)}`);
  return { title, body: parts.join(" · ") || "Nothing waiting on you. Enjoy the day!" };
}
