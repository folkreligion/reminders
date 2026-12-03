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
