// Restaurants (a Places to Go section, or a category named like one) show and
// sort by cuisine; other places (parks, museums, shops) don't.
type Cat = { id: string; name: string; parentId: string | null };

const RE = /restaurant|dining|\beat(s|ing)?\b|\bfood|brunch|lunch|dinner|caf[eé]s?\b|coffee|bars?\b|pubs?\b|bistro|takeout|take-out/i;

export function isRestaurants(c: Cat | null | undefined): boolean {
  return !!c && RE.test(c.name);
}
