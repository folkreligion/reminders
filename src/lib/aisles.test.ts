import { test } from "node:test";
import assert from "node:assert/strict";
import { aisleOf } from "./aisles";

test("groceries land in the right aisle", () => {
  const cases: [string, string][] = [
    ["Bananas", "produce"],
    ["2 lbs chicken breast", "meat"],
    ["chicken broth", "pantry"],
    ["ice cream", "frozen"],
    ["frozen chicken nuggets", "frozen"],
    ["peanut butter", "breakfast"],
    ["butter", "dairy"],
    ["almond milk", "dairy"],
    ["chocolate chips", "baking"],
    ["tortilla chips", "snacks"],
    ["orange juice", "drinks"],
    ["oranges", "produce"],
    ["paper towels", "household"],
    ["Toothpaste", "personal"],
    ["dog food", "pets"],
    ["1 gallon milk", "dairy"],
    ["a dozen eggs", "dairy"],
    ["sourdough bread", "bakery"],
    ["garlic powder", "spices"],
    ["fresh garlic", "produce"],
    ["birthday card", "other"],
  ];
  for (const [item, aisle] of cases) assert.equal(aisleOf(item).key, aisle, item);
});
