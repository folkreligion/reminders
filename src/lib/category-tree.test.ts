import { test } from "node:test";
import assert from "node:assert/strict";
import { catLabel, matchTag, treeOrder } from "./category-tree";

const cats = [
  { id: "hw", name: "House Work", parentId: null, position: 1 },
  { id: "k", name: "Kitchen", parentId: null, position: 2, kind: "kitchen" },
  { id: "b", name: "Basement", parentId: "hw", position: 1 },
  { id: "hk", name: "Kitchen", parentId: "hw", position: 0 },
  { id: "w", name: "Work", parentId: null, position: 0 },
];

test("tree order: parents by position, each followed by its sections", () => {
  assert.deepEqual(treeOrder(cats).map((x) => `${x.depth}${x.c.id}`), ["0w", "0hw", "1hk", "1b", "0k"]);
});

test("labels include the parent", () => {
  assert.equal(catLabel(cats[2], cats), "House Work › Basement");
  assert.equal(catLabel(cats[0], cats), "House Work");
});

test("tags find sections", () => {
  assert.equal(matchTag("basement", cats)?.id, "b");
  assert.equal(matchTag("base", cats)?.id, "b");
  assert.equal(matchTag("housework", cats)?.id, "hw");
  assert.equal(matchTag("house/kitchen", cats)?.id, "hk");
  assert.equal(matchTag("house/kit", cats)?.id, "hk");
  assert.equal(matchTag("house/attic", cats), null);
});

test("#kitchen means the food Kitchen, except from inside House Work", () => {
  assert.equal(matchTag("kitchen", cats)?.id, "k");
  assert.equal(matchTag("kitchen", cats, "hw")?.id, "hk");
  assert.equal(matchTag("kitchen", cats, "b")?.id, "hk"); // from a sibling section too
  assert.equal(matchTag("leftovers", cats)?.id, "k");
});

test("tags to type and suggestions while typing", async () => {
  const { suggestCategories, tagFor } = await import("./category-tree");
  const cats = [
    { id: "hw", name: "House Work", parentId: null, position: 0 },
    { id: "b", name: "Basement", parentId: "hw", position: 0 },
    { id: "hk", name: "Kitchen", parentId: "hw", position: 1 },
    { id: "k", name: "Kitchen", parentId: null, position: 1, kind: "kitchen" },
    { id: "w", name: "Work", parentId: null, position: 2 },
  ];
  assert.equal(tagFor(cats[0], cats), "house-work");
  assert.equal(tagFor(cats[1], cats), "basement");
  assert.equal(tagFor(cats[2], cats), "house-work/kitchen");
  assert.equal(tagFor(cats[2], cats, "hw"), "kitchen");
  assert.equal(tagFor(cats[3], cats), "kitchen");
  assert.deepEqual(suggestCategories("hou", cats).map((c) => c.id), ["hw", "b", "hk"]);
  assert.deepEqual(suggestCategories("k", cats).map((c) => c.id), ["hk", "k"]);
  assert.deepEqual(suggestCategories("k", cats, "hw").map((c) => c.id), ["hk", "k"]);
  assert.deepEqual(suggestCategories("house/", cats).map((c) => c.id), ["b", "hk"]);
  assert.equal(suggestCategories("", cats).length, 5);
});
