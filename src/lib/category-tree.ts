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
