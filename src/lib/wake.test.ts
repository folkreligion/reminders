import { test } from "node:test";
import assert from "node:assert/strict";
import { needsCheckFrom } from "./wake-plan";

test("the notification check skips the database only while nothing can be due", () => {
  const plan = { at: 1_000, nextAt: 10_000 };
  assert.equal(needsCheckFrom(null, null, 5_000), true, "no plan yet");
  assert.equal(needsCheckFrom(plan, null, 5_000), false, "nothing due yet");
  assert.equal(needsCheckFrom(plan, 500, 5_000), false, "change before the plan was made");
  assert.equal(needsCheckFrom(plan, 1_000, 5_000), true, "change while the plan was made");
  assert.equal(needsCheckFrom(plan, 3_000, 5_000), true, "change after the plan");
  assert.equal(needsCheckFrom(plan, null, 10_000), true, "its time has come");
});
