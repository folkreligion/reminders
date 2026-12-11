import { test } from "node:test";
import assert from "node:assert/strict";
import { linksInNotes } from "./lookup";
import { looksLikeShopping, mediaRoot, sectionOfName, sectionTarget, siteIn, sortScreenshot } from "./media-capture";

const empty = (async () => Response.json({ docs: [], query: { search: [] } })) as unknown as typeof fetch;

test("shopping screenshots go to Things to buy, with Amazon and the site", async () => {
  const text = "Patagonia Better Sweater Fleece Jacket\n$139.00\nSelect size\nAdd to cart\nFree shipping on orders over $99\npatagonia.com";
  assert.ok(looksLikeShopping(text));
  const s = await sortScreenshot(text, empty);
  assert.equal(s.section, "buy");
  assert.equal(s.title, "Patagonia Better Sweater Fleece Jacket");
  assert.deepEqual(s.links.map((l) => l.label), ["Website", "Amazon", "Compare prices"]);
  assert.equal(s.links[0].url, "https://patagonia.com");
  assert.deepEqual(linksInNotes(s.notes).map((l) => l.label), ["Website", "Amazon", "Compare prices"]);
});

test("a web page goes to Websites", async () => {
  const s = await sortScreenshot("How to grow tomatoes in pots\nhttps://www.gardenersworld.com/how-to/grow-tomatoes", empty);
  assert.equal(s.section, "website");
  assert.equal(s.url, "https://www.gardenersworld.com/how-to/grow-tomatoes");
});

test("plain text isn't sorted", async () => {
  const s = await sortScreenshot("Call mom about Sunday dinner", empty);
  assert.equal(s.section, null);
  assert.equal(siteIn("meet at 5.30 tomorrow"), null);
});

test("Media sections are found by name", () => {
  assert.equal(sectionOfName("Books to read"), "book");
  assert.equal(sectionOfName("Shows to watch"), "show");
  assert.equal(sectionOfName("Things to buy"), "buy");
  assert.equal(sectionOfName("Websites"), "website");
  const cats = [
    { id: "m", name: "Media", kind: "media", parentId: null },
    { id: "b", name: "Things to buy", kind: "list", parentId: "m" },
    { id: "x", name: "Work", kind: "normal", parentId: null },
  ];
  assert.equal(mediaRoot(cats, "b")?.id, "m");
  assert.equal(mediaRoot(cats, "x"), null);
  assert.equal(sectionTarget(cats, "m", "buy"), "b");
  assert.equal(sectionTarget(cats, "m", "website"), "m");
});
