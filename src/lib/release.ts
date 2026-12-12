import { TZDate } from "@date-fns/tz";
import { parseHHMM } from "./parse";

/** A release day (YYYY-MM-DD) still to come, at your all-day reminder time; null once it's out. */
export function upcomingDay(release: string, user: { timezone: string; allDayTime: string }, now = new Date()): Date | null {
  const m = release.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const today = new TZDate(now.getTime(), user.timezone);
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  if (release <= todayStr) return null;
  const [h, min] = parseHHMM(user.allDayTime);
  return new Date(new TZDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, min, user.timezone).getTime());
}

