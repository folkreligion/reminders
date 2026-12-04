import { test } from "node:test";
import assert from "node:assert/strict";
import { alertsToSend, describeAlert, normalizeAlerts, ringingAlert } from "./alerts";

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
