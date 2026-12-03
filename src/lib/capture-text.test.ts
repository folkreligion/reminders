import { test } from "node:test";
import assert from "node:assert/strict";
import { extractCaptureText } from "./capture-text";

const none = new URLSearchParams();
const get = (raw: string, type = "", q = none) => extractCaptureText(raw, type, q).text;

test("JSON with lowercase or capitalized key", () => {
  assert.equal(get('{"text":"buy milk"}', "application/json"), "buy milk");
  assert.equal(get('{"Text":"buy milk"}', "application/json"), "buy milk");
  assert.equal(get('{" TEXT ":"buy milk"}', "application/json"), "buy milk");
});

test("JSON with an unexpected key uses its value", () => {
  assert.equal(get('{"Dictated Text":"call mom"}', "application/json"), "call mom");
});

test("JSON array or bare string", () => {
  assert.equal(get('["call", "mom"]', "application/json"), "call mom");
  assert.equal(get('"call mom"', "application/json"), "call mom");
});

test("form fields, any case", () => {
  assert.equal(get("Text=call+mom+tomorrow", "application/x-www-form-urlencoded"), "call mom tomorrow");
});

test("plain text body", () => {
  assert.equal(get("call mom tomorrow", "text/plain"), "call mom tomorrow");
  assert.equal(get("call mom", ""), "call mom");
});

test("text in the URL", () => {
  assert.equal(get("", "", new URLSearchParams("token=x&text=call+mom")), "call mom");
});

test("empty input", () => {
  assert.equal(get("", "application/json"), "");
  assert.equal(get('{"text":""}', "application/json"), "");
});

test("notes come along", () => {
  assert.deepEqual(extractCaptureText('{"text":"a","notes":"b"}', "application/json", none), { text: "a", notes: "b" });
});
