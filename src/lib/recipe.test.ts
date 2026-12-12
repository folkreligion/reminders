import { test } from "node:test";
import assert from "node:assert/strict";
import { isoMinutes, isStepTitle, parseRecipe, stepTitle } from "./recipe";

const page = (data: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify(data)}</script></head><body>x</body></html>`;

test("a recipe page's ingredients, steps, picture and time", () => {
  const r = parseRecipe(
    page({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebPage", name: "Site" },
        {
          "@type": "Recipe",
          name: "Chicken Tikka Masala",
          image: [{ url: "https://example.com/tikka.jpg" }],
          recipeYield: ["4", "4 servings"],
          totalTime: "PT1H15M",
          recipeIngredient: ["2 lbs chicken thighs", "1 cup yogurt", "1 &frac12; tsp salt"],
          recipeInstructions: [
            { "@type": "HowToSection", name: "Marinate", itemListElement: [{ "@type": "HowToStep", text: "Mix the yogurt and spices." }] },
            { "@type": "HowToStep", text: "<p>Grill the chicken.</p>" },
          ],
        },
      ],
    }),
  )!;
  assert.equal(r.name, "Chicken Tikka Masala");
  assert.deepEqual(r.ingredients, ["2 lbs chicken thighs", "1 cup yogurt", "1 ½ tsp salt"]);
  assert.deepEqual(r.steps, ["Mix the yogurt and spices.", "Grill the chicken."]);
  assert.equal(r.image, "https://example.com/tikka.jpg");
  assert.equal(r.servings, "4");
  assert.equal(r.minutes, 75);
});

test("pages without a recipe, and step titles", () => {
  assert.equal(parseRecipe("<html><body>Just a blog</body></html>"), null);
  assert.equal(parseRecipe(page({ "@type": "Article", name: "x" })), null);
  assert.equal(isoMinutes("PT45M"), 45);
  assert.equal(stepTitle(0, "Preheat the oven"), "Step 1: Preheat the oven");
  assert.ok(isStepTitle("Step 12: Serve"));
  assert.ok(!isStepTitle("2 cups flour"));
});
