// Extra alerts before a reminder's time ("1 day before", "1 hour before").
// Shared by the server (sending them) and the app (ringing early alarms).

export const ALERT_PRESETS = [5, 10, 15, 30, 60, 120, 1440, 2880, 10080];
export const MAX_ALERTS = 6;
const MAX_MINUTES = 4 * 7 * 24 * 60; // 4 weeks

/** Sent this late at most: a missed alert from long ago isn't worth sending. */
const SEND_WINDOW_MS = 15 * 60_000;
/** An early alarm rings in the open app for up to this long, until stopped. */
const RING_WINDOW_MS = 30 * 60_000;

export function normalizeAlerts(list: number[]) {
  const ok = list.map((m) => Math.round(m)).filter((m) => Number.isFinite(m) && m > 0 && m <= MAX_MINUTES);
  return [...new Set(ok)].sort((a, b) => b - a).slice(0, MAX_ALERTS);
}

/** "15 min before", "1 hour before", "2 days before", "1 week before" */
export function describeAlert(min: number) {
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (min % 10080 === 0) return `${unit(min / 10080, "week")} before`;
  if (min % 1440 === 0) return `${unit(min / 1440, "day")} before`;
  if (min % 60 === 0) return `${unit(min / 60, "hour")} before`;
  if (min > 60) return `${Math.floor(min / 60)} hr ${min % 60} min before`;
  return `${min} min before`;
}

/** "In 1 hour", "Tomorrow"-style lead text for an early alert's notification. */
export function leadText(min: number) {
  return `In ${describeAlert(min).replace(/ before$/, "").replace(/^1 (\w+)$/, "1 $1")}`;
}

type Alertable = {
  dueAt: Date | string | null;
  alerts: number[];
  alertsSent?: number[];
  alertsDone?: number[];
  alertSnoozedUntil?: Date | string | null;
  completedAt?: unknown;
  /** Snoozed or a timer: early alerts are for planned times only. */
  snoozedFrom?: unknown;
  timerStartedAt?: unknown;
};

/** Each early alert with the time (ms) it goes off. */
export function alertTimes(r: Alertable) {
  if (!r.dueAt || r.snoozedFrom || r.timerStartedAt) return [];
  const due = +new Date(r.dueAt);
  const list = r.alerts.map((min) => ({ min, at: due - min * 60_000 }));
  // A snoozed early alarm comes back once, at the snooze time.
  if (r.alertSnoozedUntil) {
    const at = +new Date(r.alertSnoozedUntil);
    if (at < due) list.push({ min: Math.max(1, Math.round((due - at) / 60_000)), at });
  }
  return list;
}

/** Early alerts that should be sent now (server, every minute). */
export function alertsToSend(r: Alertable, now: number) {
  if (!r.dueAt || r.completedAt) return [];
  const due = +new Date(r.dueAt);
  const sent = new Set(r.alertsSent ?? []);
  return alertTimes(r).filter((a) => a.at <= now && now - a.at < SEND_WINDOW_MS && now < due && !sent.has(a.at));
}

/** The early alarm ringing now in the open app, if any (latest first). */
export function ringingAlert(r: Alertable & { alarm: boolean }, now: number) {
  if (!r.alarm || !r.dueAt || r.completedAt) return null;
  const due = +new Date(r.dueAt);
  const done = new Set(r.alertsDone ?? []);
  const live = alertTimes(r).filter((a) => a.at <= now && now - a.at < RING_WINDOW_MS && now < due && !done.has(a.at));
  return live.sort((a, b) => b.at - a.at)[0] ?? null;
}

/** Keep only recent entries in a sent/done list so it doesn't grow forever. */
export const pruneTimes = (list: number[], now: number) => list.filter((t) => now - t < 8 * 24 * 3600_000).slice(-20);
