import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReminder } from "./parse";
import { nextOccurrence } from "./recurrence";

const tz = "America/Chicago";
// Wednesday 2026-12-02 10:00 in Chicago (16:00 UTC)
const now = new Date("2026-12-02T16:00:00Z");
const p = (s: string) => parseReminder(s, { timezone: tz, now });
const local = (d: Date | null) =>
  d?.toLocaleString("en-US", { timeZone: tz, dateStyle: "short", timeStyle: "short" });

test("plain text goes to inbox with no date", () => {
  const r = p("buy milk");
  assert.equal(r.title, "Buy milk");
  assert.equal(r.dueAt, null);
  assert.equal(r.categoryTag, null);
});

test("date, time and category", () => {
  const r = p("call dentist tomorrow 9am #health");
  assert.equal(r.title, "Call dentist");
  assert.equal(local(r.dueAt), "12/3/26, 9:00 AM");
  assert.equal(r.categoryTag, "health");
  assert.equal(r.allDay, false);
});

test("remind me prefix and 'at 5pm'", () => {
  const r = p("Remind me to pick up dry cleaning at 5pm");
  assert.equal(r.title, "Pick up dry cleaning");
  assert.equal(local(r.dueAt), "12/2/26, 5:00 PM");
});

test("date without time is all-day at 9am", () => {
  const r = p("renew passport on friday");
  assert.equal(r.title, "Renew passport");
  assert.equal(local(r.dueAt), "12/4/26, 9:00 AM");
  assert.equal(r.allDay, true);
});

test("monthly with nag", () => {
  const r = p("pay rent on the 1st every month !nag");
  assert.equal(r.title, "Pay rent");
  assert.deepEqual(r.recurrence, { freq: "monthly", interval: 1 });
  assert.equal(r.nag, true);
  assert.equal(local(r.dueAt), "1/1/27, 9:00 AM");
});

test("every monday at 8", () => {
  const r = p("take out trash every monday at 8pm #home");
  assert.equal(r.title, "Take out trash");
  assert.deepEqual(r.recurrence, { freq: "weekly", interval: 1 });
  assert.equal(local(r.dueAt), "12/7/26, 8:00 PM");
});

test("repeat without date starts at next 9am", () => {
  const r = p("water plants every 3 days");
  assert.deepEqual(r.recurrence, { freq: "daily", interval: 3 });
  assert.equal(local(r.dueAt), "12/3/26, 9:00 AM");
});

test("in 2 hours", () => {
  const r = p("check oven in 2 hours");
  assert.equal(r.title, "Check oven");
  assert.equal(local(r.dueAt), "12/2/26, 12:00 PM");
});

test("next occurrence keeps wall-clock time across DST", () => {
  const start = new Date("2027-03-13T15:00:00Z"); // Sat 9am CST
  const next = nextOccurrence(start, { freq: "daily", interval: 1 }, tz, start);
  assert.equal(local(next), "3/14/27, 9:00 AM");
});

test("weekdays skip the weekend", () => {
  const fri = new Date("2026-12-04T15:00:00Z");
  const next = nextOccurrence(fri, { freq: "weekdays", interval: 1 }, tz, fri);
  assert.equal(local(next), "12/7/26, 9:00 AM");
});

test("the 15th this month, the 1st next month", () => {
  assert.equal(local(p("pay card on the 15th").dueAt), "12/15/26, 9:00 AM");
  assert.equal(p("pay card on the 15th").title, "Pay card");
  assert.equal(local(p("the 1st: rent").dueAt), "1/1/27, 9:00 AM");
});

test("timers", () => {
  const t1 = p("pasta timer 12 min");
  assert.equal(t1.title, "Pasta");
  assert.equal(t1.timer, true);
  assert.equal(t1.dueAt!.getTime() - now.getTime(), 12 * 60_000);

  const t2 = p("timer 1h30m laundry #home");
  assert.equal(t2.title, "Laundry");
  assert.equal(t2.categoryTag, "home");
  assert.equal(t2.dueAt!.getTime() - now.getTime(), 90 * 60_000);

  const t3 = p("20 minute timer for the oven");
  assert.equal(t3.title, "The oven");
  assert.equal(t3.dueAt!.getTime() - now.getTime(), 20 * 60_000);

  const t4 = p("timer 45s");
  assert.equal(t4.title, "Timer");
  assert.equal(t4.dueAt!.getTime() - now.getTime(), 45_000);

  const t5 = p("timer 1 hour and 15 minutes !nag");
  assert.equal(t5.nag, true);
  assert.equal(t5.dueAt!.getTime() - now.getTime(), 75 * 60_000);

  // "timer" with no duration is just a word
  assert.equal(p("buy kitchen timer").timer, false);
  // durations without "timer" stay normal reminders
  assert.equal(p("check oven in 20 minutes").timer, false);
});

test("alarms", () => {
  const a = p("pasta alarm 12 min");
  assert.equal(a.title, "Pasta");
  assert.equal(a.timer, true);
  assert.equal(a.alarm, true);
  assert.equal(a.dueAt!.getTime() - now.getTime(), 12 * 60_000);

  assert.equal(p("pasta timer 12 min").alarm, null); // uses the default
  assert.equal(p("pasta timer 12 min !quiet").alarm, false);
  assert.equal(p("pasta timer 12 min !quiet").title, "Pasta");
  assert.equal(p("call mom 6pm !alarm").alarm, true);
  assert.equal(p("call mom 6pm !alarm").title, "Call mom");

  const w = p("wake up alarm tomorrow 6am");
  assert.equal(w.alarm, true);
  assert.equal(w.timer, false);
  assert.equal(local(w.dueAt), "12/3/26, 6:00 AM");
});

test("a #parent/section tag", () => {
  const r = parseReminder("clean the dryer vent #house/basement", { timezone: "America/Chicago", now: new Date("2026-12-02T16:00:00Z") });
  assert.equal(r.categoryTag, "house/basement");
  assert.equal(r.title, "Clean the dryer vent");
});

// Now is Wednesday 10:00 AM.
test("a bare hour means the next sensible one", () => {
  assert.equal(local(p("meeting at 4").dueAt), "12/2/26, 4:00 PM");
  assert.equal(local(p("buy milk at 5:00").dueAt), "12/2/26, 5:00 PM");
  assert.equal(local(p("gym at 11").dueAt), "12/2/26, 11:00 AM");
  assert.equal(local(p("call at 9").dueAt), "12/2/26, 9:00 PM");
  assert.equal(local(p("flight tomorrow at 7").dueAt), "12/3/26, 7:00 PM");
  assert.equal(local(p("wake up tomorrow at 6am").dueAt), "12/3/26, 6:00 AM");
  assert.equal(local(p("lunch at 12:30").dueAt), "12/2/26, 12:30 PM");
});

test("today's weekday already past moves to next week", () => {
  assert.equal(local(p("pay rent wednesday 9am").dueAt), "12/9/26, 9:00 AM");
  assert.equal(local(p("pay rent wednesday 3pm").dueAt), "12/2/26, 3:00 PM");
});

test("tonight and this afternoon get times", () => {
  const r = p("call bob tonight");
  assert.equal(r.allDay, false);
  assert.equal(local(r.dueAt), "12/2/26, 8:00 PM");
  assert.equal(local(p("call jen this afternoon").dueAt), "12/2/26, 3:00 PM");
});
