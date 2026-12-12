// Reads a recipe from a web page: most recipe sites describe it in a
// schema.org "Recipe" block (JSON-LD), with its ingredients and steps.

export type Recipe = {
  name: string | null;
  ingredients: string[];
  steps: string[];
  image: string | null;
  servings: string | null;
  minutes: number | null;
};

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&frac12;/g, "½")
    .replace(/&frac14;/g, "¼")
    .replace(/&frac34;/g, "¾")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();

/** "PT1H15M" → 75 */
export function isoMinutes(d: unknown): number | null {
  if (typeof d !== "string") return null;
  const m = d.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/);
  if (!m) return null;
  const total = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return total || null;
}

function findRecipe(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findRecipe(n);
      if (r) return r;
    }
    return null;
  }
  const o = node as Record<string, unknown>;
  const type = o["@type"];
  if (type === "Recipe" || (Array.isArray(type) && type.includes("Recipe"))) return o;
  return findRecipe(o["@graph"]) ?? findRecipe(o.mainEntity) ?? null;
}

function stepsOf(x: unknown): string[] {
  if (!x) return [];
  if (typeof x === "string") return x.split(/\n+|(?<=\.)\s+(?=\d+\.\s)/).map(decode).filter(Boolean);
  if (Array.isArray(x)) return x.flatMap(stepsOf);
  if (typeof x === "object") {
    const o = x as Record<string, unknown>;
    // A section ("For the sauce") holds its own steps.
    if (o.itemListElement) return stepsOf(o.itemListElement);
    if (typeof o.text === "string") return [decode(o.text)].filter(Boolean);
    if (typeof o.name === "string") return [decode(o.name)].filter(Boolean);
  }
  return [];
}

function imageOf(x: unknown): string | null {
  if (!x) return null;
  if (typeof x === "string") return /^https?:\/\//.test(x) ? x : null;
  if (Array.isArray(x)) return imageOf(x[0]);
  if (typeof x === "object") return imageOf((x as Record<string, unknown>).url);
  return null;
}

/** The recipe on a page, or null when the page doesn't describe one. */
export function parseRecipe(html: string): Recipe | null {
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const r = findRecipe(data);
    if (!r) continue;
    const ingredients = (Array.isArray(r.recipeIngredient) ? r.recipeIngredient : Array.isArray(r.ingredients) ? r.ingredients : [])
      .filter((x): x is string => typeof x === "string")
      .map(decode)
      .filter(Boolean);
    const steps = stepsOf(r.recipeInstructions).map((s) => s.replace(/^\d+[.)]\s*/, ""));
    if (!ingredients.length && !steps.length) continue;
    const y = Array.isArray(r.recipeYield) ? r.recipeYield[0] : r.recipeYield;
    return {
      name: typeof r.name === "string" ? decode(r.name) : null,
      ingredients: ingredients.slice(0, 60),
      steps: steps.slice(0, 40),
      image: imageOf(r.image),
      servings: y != null && String(y).trim() ? decode(String(y)) : null,
      minutes: isoMinutes(r.totalTime) ?? isoMinutes(r.cookTime),
    };
  }
  return null;
}

/** A step's title, so steps and ingredients can be told apart. */
export const stepTitle = (i: number, text: string) => `Step ${i + 1}: ${text}`.slice(0, 500);
export const isStepTitle = (t: string) => /^Step \d+: /.test(t);
