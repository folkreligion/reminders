// What the home page shows in each of its cards. Shared by the web app's tests;
// the iPhone app follows the same rules (Models.swift, HomeLayout).
import { isCollection, type CategoryKind, type HomeGroup } from "./types";

type Cat = { id: string; parentId: string | null; position: number; kind: CategoryKind };

export type HomeLayout<T extends Cat> = {
  collections: T[];
  groups: { group: HomeGroup; items: T[] }[];
  /** Categories not placed in Collections or a home section. */
  plain: T[];
};

/**
 * Collections: the ones chosen in Settings, or every collection by default.
 * A home section shows the categories (or sections) put in it, and a category
 * placed in Collections or a section, or with any of its sections there, no
 * longer shows under Categories.
 */
export function homeLayout<T extends Cat>(cats: T[], prefs: { homeCollections?: string[]; homeGroups?: HomeGroup[] }): HomeLayout<T> {
  const byId = new Map(cats.map((c) => [c.id, c]));
  const top = cats.filter((c) => !c.parentId).sort((a, b) => a.position - b.position);
  const pick = (ids: string[]) => ids.map((id) => byId.get(id)).filter((c): c is T => !!c);
  const collections = prefs.homeCollections ? pick(prefs.homeCollections) : top.filter((c) => isCollection(c.kind));
  const groups = (prefs.homeGroups ?? []).map((group) => ({ group, items: pick(group.ids) }));
  const placed = new Set<string>();
  for (const c of [...collections, ...groups.flatMap((g) => g.items)]) placed.add(c.parentId ?? c.id);
  // Collection kinds never show under Categories, chosen or not.
  const plain = top.filter((c) => !placed.has(c.id) && !isCollection(c.kind));
  return { collections, groups, plain };
}

/** A short id for a new home section. */
export const newGroupId = () => Math.random().toString(36).slice(2, 10);
