/**
 * Groceries sorted into store aisles, like Apple Reminders does: "2 lbs
 * chicken breast" → Meat & Seafood. The word lists live in scripts/aisles.py,
 * which writes the same data for the iPhone app.
 */
import { AISLE_DATA } from "./aisles-data";

export type Aisle = { key: string; name: string; icon: string };
export const OTHER_AISLE: Aisle = { key: "other", name: "Other", icon: "🛒" };
export const AISLES: Aisle[] = [...AISLE_DATA.map(({ key, name, icon }) => ({ key, name, icon })), OTHER_AISLE];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MATCHERS = AISLE_DATA.flatMap((a) =>
  a.terms.map((t) => ({ key: a.key, len: t.length, re: new RegExp(`(?:^|[^a-z])(${escape(t)}(?:e?s)?)(?![a-z])`) })),
);

/** The aisle for a grocery item. */
export function aisleOf(title: string): Aisle {
  const t = title
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/\b\d+(\.\d+)?\s*(x|lbs?|pounds?|oz|ounces?|kg|g|grams?|gal(lons?)?|l|liters?|ml|dozen|doz|packs?|bags?|boxes?|cans?|jars?|bottles?|cartons?)?\b/g, " ");
  if (/\bfrozen\b/.test(t)) return AISLES.find((a) => a.key === "frozen")!;
  let best: { key: string; end: number; len: number } | null = null;
  for (const m of MATCHERS) {
    const hit = m.re.exec(t);
    if (!hit) continue;
    const end = hit.index + hit[0].length;
    if (!best || end > best.end || (end === best.end && m.len > best.len)) best = { key: m.key, end, len: m.len };
  }
  return (best && AISLES.find((a) => a.key === best.key)) || OTHER_AISLE;
}

/**
 * Ingredient lines from a recipe's notes, ready for the grocery list:
 * bullets and numbering dropped, links and headings ("Ingredients:") skipped.
 */
export function ingredientLines(notes: string): string[] {
  const out: string[] = [];
  for (const raw of notes.split("\n")) {
    const l = raw
      .replace(/^\s*(?:[-*•·▢□☐]|\d+[.)])\s+/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!l || l.length > 80) continue;
    if (/https?:\/\//i.test(l)) continue;
    if (/:$/.test(l) || /^(ingredients|directions|instructions|method|steps|notes?)\b/i.test(l)) continue;
    if (!out.includes(l)) out.push(l);
  }
  return out;
}
