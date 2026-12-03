import { test } from "node:test";
import assert from "node:assert/strict";
import { findDuration, formatCountdown } from "./duration";

test("durations", () => {
  assert.equal(findDuration("20m")?.ms, 20 * 60_000);
  assert.equal(findDuration("1h30m")?.ms, 90 * 60_000);
  assert.equal(findDuration("1 hr 5 mins")?.ms, 65 * 60_000);
  assert.equal(findDuration("90 seconds")?.ms, 90_000);
  assert.equal(findDuration("1.5 hours")?.ms, 90 * 60_000);
  assert.equal(findDuration("milk"), null);
  assert.equal(findDuration("2 apples"), null);
});

test("countdown format", () => {
  assert.equal(formatCountdown(65_000), "1:05");
  assert.equal(formatCountdown(3_723_000), "1:02:03");
  assert.equal(formatCountdown(-5), "0:00");
});
