// Categories with sections (one level): House Work › Basement.
// Shared by the server and the app.
import { KITCHEN_TAGS } from "./kitchen";

export type TreeCat = { id: string; name: string; parentId: string | null; position: number; kind?: string };

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");

/** Parents in order, each followed by its sections. */
export function treeOrder<T extends TreeCat>(cats: T[]): { c: T; depth: 0 | 1 }[] {
  const byPos = (a: T, b: T) => a.position - b.position;
  const ids = new Set(cats.map((c) => c.id));
  // A section whose parent is gone shows as top-level.
  const top = cats.filter((c) => !c.parentId || !ids.has(c.parentId)).sort(byPos);
  const out: { c: T; depth: 0 | 1 }[] = [];
  for (const p of top) {
    out.push({ c: p, depth: 0 });
    for (const k of cats.filter((c) => c.parentId === p.id).sort(byPos)) out.push({ c: k, depth: 1 });
  }
  return out;
}

export function sectionsOf<T extends TreeCat>(cats: T[], id: string) {
  return cats.filter((c) => c.parentId === id).sort((a, b) => a.position - b.position);
}

/** "House Work › Basement", or just the name for a top-level category. */
export function catLabel(c: TreeCat, cats: TreeCat[]) {
  const p = c.parentId ? cats.find((x) => x.id === c.parentId) : null;
  return p ? `${p.name} › ${c.name}` : c.name;
}

/**
 * The category a #tag means, or null if none matches.
 *   #basement        exact name, then a name starting with it (#base)
 *   #house/kitchen   a section of a specific category
 * When adding from inside a category (`contextId`), its sections win, so in
 * House Work "#kitchen" means House Work › Kitchen, not the food Kitchen.
 */
/** For a path tag like "house/attic", the top-level category the new section would go under. */
export function pathParent<T extends TreeCat>(tag: string, cats: T[]): T | null {
  const [a, b] = tag.split("/").map(norm);
  if (b === undefined) return null;
  const top = cats.filter((c) => !c.parentId);
  return top.find((c) => norm(c.name) === a) ?? top.find((c) => norm(c.name).startsWith(a)) ?? null;
}

export function matchTag<T extends TreeCat>(tag: string, cats: T[], contextId?: string | null): T | null {
  const top = cats.filter((c) => !c.parentId);
  const subs = cats.filter((c) => c.parentId);
  const exact = (list: T[], t: string) => list.find((c) => norm(c.name) === t);
  const prefix = (list: T[], t: string) => list.find((c) => norm(c.name).startsWith(t));

  const [a, b] = tag.split("/").map(norm);
  if (b !== undefined) {
    const parent = exact(top, a) ?? prefix(top, a);
    if (!parent) return null;
    const kids = sectionsOf(cats, parent.id);
    return exact(kids, b) ?? prefix(kids, b) ?? null;
  }
  const ctx = contextId ? cats.find((c) => c.id === contextId) : null;
  const family = ctx ? sectionsOf(cats, ctx.parentId ?? ctx.id) : [];
  return (
    exact(family, a) ??
    exact(top, a) ??
    exact(subs, a) ??
    (KITCHEN_TAGS.includes(a) ? top.find((c) => c.kind === "kitchen") : undefined) ??
    prefix(family, a) ??
    prefix(top, a) ??
    prefix(subs, a) ??
    null
  );
}

const slug = (s: string) =>
  s.trim().toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "");

/** The #tag to type for a category: its name if that's unambiguous here, else "parent/section". */
export function tagFor<T extends TreeCat>(c: T, cats: T[], contextId?: string | null): string {
  const own = slug(c.name);
  if (own && matchTag(own, cats, contextId)?.id === c.id) return own;
  const p = c.parentId ? cats.find((x) => x.id === c.parentId) : null;
  if (p) {
    const path = `${slug(p.name)}/${own}`;
    if (matchTag(path, cats, contextId)?.id === c.id) return path;
  }
  return own;
}

/**
 * Categories to offer while a #tag is being typed: names starting with what's
 * typed, plus the sections of a matching category ("#hou" → House Work,
 * Basement, Kitchen). The current category's family comes first.
 */
export function suggestCategories<T extends TreeCat>(partial: string, cats: T[], contextId?: string | null, limit = 8): T[] {
  const tree = treeOrder(cats).map((x) => x.c);
  const ctx = contextId ? cats.find((c) => c.id === contextId) : null;
  const familyId = ctx ? (ctx.parentId ?? ctx.id) : null;
  const inFamily = (c: T) => !!familyId && (c.id === familyId || c.parentId === familyId);
  let out: T[];
  if (partial.includes("/")) {
    const [a, b] = partial.split("/").map(norm);
    const parents = tree.filter((c) => !c.parentId && norm(c.name).startsWith(a));
    out = tree.filter((c) => c.parentId && parents.some((p) => p.id === c.parentId) && norm(c.name).startsWith(b));
  } else {
    const q = norm(partial);
    const hit = new Set(tree.filter((c) => norm(c.name).startsWith(q)).map((c) => c.id));
    out = tree.filter((c) => hit.has(c.id) || (q && c.parentId && hit.has(c.parentId)));
  }
  out.sort((x, y) => Number(inFamily(y)) - Number(inFamily(x)));
  return out.slice(0, limit);
}
