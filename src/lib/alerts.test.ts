import { test } from "node:test";
import assert from "node:assert/strict";
import { alertsToSend, alertTimes, describeAlert, normalizeAlerts, ringingAlert } from "./alerts";

const MIN = 60_000;

test("alerts are tidied: whole minutes, no repeats, latest first, capped", () => {
  assert.deepEqual(normalizeAlerts([60, 1440, 60, 0, -5, 15.4]), [1440, 60, 15]);
  assert.deepEqual(normalizeAlerts([1, 2, 3, 4, 5, 6, 7, 8]).length, 6);
  assert.equal(describeAlert(2880), "2 days before");
  assert.equal(describeAlert(10080), "1 week before");
});

test("an early alert is sent once when its time comes, not late or after the due time", () => {
  const now = Date.UTC(2026, 11, 5, 14, 0);
  const r = { dueAt: new Date(now + 60 * MIN), alerts: [1440, 60, 15], alertsSent: [] as number[] };
  assert.deepEqual(alertsToSend(r, now).map((a) => a.min), [60]); // 1 day before was long ago; 15 min is later
  assert.deepEqual(alertsToSend({ ...r, alertsSent: [now] }, now), []);
  assert.deepEqual(alertsToSend(r, now + 45 * MIN).map((a) => a.min), [15]);
  assert.deepEqual(alertsToSend({ ...r, completedAt: new Date() }, now), []);
  // Snoozed or a timer: no early alerts.
  assert.deepEqual(alertsToSend({ ...r, snoozedFrom: new Date() }, now), []);
  // Moving the time makes new alert times, so they go off again.
  assert.deepEqual(alertsToSend({ ...r, dueAt: new Date(now + 14 * MIN), alertsSent: [now] }, now).map((a) => a.min), [15]);
});

test("an early alarm rings in the app until stopped, for up to 30 minutes", () => {
  const now = Date.UTC(2026, 11, 5, 14, 0);
  const r = { dueAt: new Date(now + 50 * MIN), alerts: [60], alarm: true, alertsDone: [] as number[] };
  const ring = ringingAlert(r, now);
  assert.equal(ring?.min, 60);
  assert.equal(ringingAlert({ ...r, alertsDone: [ring!.at] }, now), null);
  assert.equal(ringingAlert({ ...r, alarm: false }, now), null);
  assert.equal(ringingAlert({ ...r, dueAt: new Date(now + 20 * MIN) }, now), null); // went off 40 min ago
});

test("a snoozed early alarm rings again at the snooze time, once", () => {
  const now = Date.UTC(2026, 11, 5, 14, 0);
  const r = { dueAt: new Date(now + 50 * MIN), alerts: [60], alarm: true, alertsDone: [now - 10 * MIN], alertSnoozedUntil: new Date(now + 10 * MIN) };
  assert.equal(ringingAlert(r, now), null); // stopped; snooze not up yet
  const again = ringingAlert(r, now + 10 * MIN);
  assert.equal(again?.at, now + 10 * MIN);
  assert.equal(again?.min, 40);
  assert.deepEqual(alertsToSend({ ...r, alertsSent: [now - 10 * MIN] }, now + 10 * MIN).map((a) => a.min), [40]);
  // A snooze past the due time is ignored; the reminder's own alarm takes over.
  assert.equal(ringingAlert({ ...r, alertSnoozedUntil: new Date(now + 60 * MIN) }, now + 55 * MIN), null);
});

test("all-day alerts: same clock time N days earlier, across daylight saving", async () => {
  const { TZDate } = await import("@date-fns/tz");
  const tz = "America/Chicago";
  // Due Mon Nov 3 2025 at 9:00 AM; DST ended Sun Nov 2.
  const due = new TZDate(2025, 10, 3, 9, 0, 0, tz);
  const [a] = alertTimes({ dueAt: new Date(due.getTime()), allDay: true, alerts: [2880] }, tz);
  const at = new TZDate(a.at, tz);
  assert.equal(`${at.getDate()} ${at.getHours()}:${at.getMinutes()}`, "1 9:0");
  assert.equal(describeAlert(1440, "18:30"), "1 day before at 6:30 PM");
  assert.equal(describeAlert(60, "09:00"), "1 hour before");
});

test("all-day time: parsed dates and kitchen reminders use it", async () => {
  const { parseReminder } = await import("./parse");
  const { kitchenReminderAt } = await import("./kitchen");
  const { TZDate } = await import("@date-fns/tz");
  const tz = "America/Chicago";
  const now = new Date(new TZDate(2026, 11, 4, 8, 0, 0, tz).getTime());
  const r = parseReminder("dentist friday", { timezone: tz, now, allDayTime: "07:30" });
  const d = new TZDate(r.dueAt!.getTime(), tz);
  assert.equal(`${d.getDay()} ${d.getHours()}:${d.getMinutes()}`, "5 7:30");
  assert.equal(r.allDay, true);
  const k = new TZDate(kitchenReminderAt("2026-12-10", "fridge", tz, now, "18:00")!.getTime(), tz);
  assert.equal(`${k.getDate()} ${k.getHours()}`, "10 18");
});
