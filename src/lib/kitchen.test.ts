import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReminder } from "./parse";
import { cleanKitchenTitle, expiryLabel, kitchenDetails, kitchenReminderAt } from "./kitchen";

const tz = "America/Chicago";
const now = new Date("2026-12-02T16:00:00Z"); // Wed Dec 2, 10:00 AM Chicago
const k = (text: string) => kitchenDetails(text, parseReminder(text, { timezone: tz, now }), { timezone: tz, now });

test("leftovers keep 4 days in the fridge", () => {
  assert.deepEqual(k("leftover chili"), { title: "Leftover chili", storage: "fridge", expiresOn: "2026-12-06" });
});

test("expiration dates in plain English", () => {
  assert.deepEqual(k("milk exp 12/20"), { title: "Milk", storage: "fridge", expiresOn: "2026-12-20" });
  assert.deepEqual(k("yogurt expires friday"), { title: "Yogurt", storage: "fridge", expiresOn: "2026-12-04" });
  assert.deepEqual(k("rice best by march 3 #pantry"), { title: "Rice", storage: "pantry", expiresOn: "2027-03-03" });
});

test("freezer items", () => {
  assert.deepEqual(k("frozen soup"), { title: "Frozen soup", storage: "freezer", expiresOn: "2027-03-02" });
  assert.equal(k("chicken #freezer").storage, "freezer");
});

test("no date: no expiry", () => {
  assert.deepEqual(k("ketchup"), { title: "Ketchup", storage: "fridge", expiresOn: null });
});

test("title cleanup", () => {
  assert.equal(cleanKitchenTitle("eggs use by"), "Eggs");
  assert.equal(cleanKitchenTitle("soup in the freezer"), "Soup");
});

test("leftovers: your own number of days, and everything in a Leftovers list counts", () => {
  const t = "chili";
  const opts = { timezone: tz, now, leftoverDays: 3, leftovers: true };
  assert.equal(kitchenDetails(t, parseReminder(t, { timezone: tz, now }), opts).expiresOn, "2026-12-05");
});

test("reminder: 9 AM the day it expires (fridge), a week before (pantry), never in the past", () => {
  assert.equal(kitchenReminderAt("2026-12-06", "fridge", tz, now)?.toISOString(), "2026-12-06T15:00:00.000Z");
  assert.equal(kitchenReminderAt("2027-03-03", "pantry", tz, now)?.toISOString(), "2027-02-24T15:00:00.000Z");
  assert.equal(kitchenReminderAt("2026-12-03", "fridge", tz, now)?.toISOString(), "2026-12-03T15:00:00.000Z");
  assert.equal(kitchenReminderAt("2026-12-01", "fridge", tz, now), null);
  assert.equal(kitchenReminderAt(null, "fridge", tz, now), null);
});

test("expiry labels", () => {
  assert.deepEqual(expiryLabel("2026-12-02", "2026-12-02"), { text: "Expires today", tone: "soon" });
  assert.deepEqual(expiryLabel("2026-12-03", "2026-12-02"), { text: "Expires tomorrow", tone: "soon" });
  assert.deepEqual(expiryLabel("2026-11-29", "2026-12-02"), { text: "Expired 3 days ago", tone: "expired" });
  assert.deepEqual(expiryLabel("2027-01-20", "2026-12-02"), { text: "Expires Jan 20, 2027", tone: "ok" });
});
