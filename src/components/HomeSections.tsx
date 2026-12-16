"use client";
import { useState } from "react";
import { homeLayout, newGroupId } from "@/lib/home";
import { isCollection, type CategoryDTO, type HomeGroup } from "@/lib/types";
import { sectionsOf } from "@/lib/category-tree";
import { CatIcon } from "./CatIcon";
import { Modal } from "./Modal";
import { savePrefs, usePrefs } from "./prefs";

/** Which home card is being edited: Collections, one of yours, or a new one. */
export type HomeEdit = { kind: "collections" } | { kind: "group"; id: string } | { kind: "new"; from?: string };

/**
 * Choose what a home card shows. Collections: any category can be one. Your
 * own sections ("House"): a name, and the categories or sections in it.
 */
export function HomeSectionEditor({ edit, categories, onClose, onNewCategory }: {
  edit: HomeEdit;
  categories: CategoryDTO[];
  onClose: () => void;
  /** Makes a new category (for "+ New collection") and returns it. */
  onNewCategory?: (name: string) => Promise<CategoryDTO>;
}) {
  const prefs = usePrefs();
  const layout = homeLayout(categories, prefs);
  const groups = prefs.homeGroups ?? [];
  const existing = edit.kind === "group" ? groups.find((g) => g.id === edit.id) ?? null : null;
  const from = edit.kind === "new" && edit.from ? categories.find((c) => c.id === edit.from) : null;
  const startIds =
    edit.kind === "collections"
      ? layout.collections.map((c) => c.id)
      : existing
        ? existing.ids
        : from
          ? sectionsOf(categories, from.id).length ? sectionsOf(categories, from.id).map((c) => c.id) : [from.id]
          : [];
  const [name, setName] = useState(existing?.name ?? from?.name ?? "");
  const [ids, setIds] = useState<string[]>(startIds);
  const [newName, setNewName] = useState("");
  const isColl = edit.kind === "collections";
  const top = categories.filter((c) => !c.parentId).sort((a, b) => a.position - b.position);
  const toggle = (id: string) => setIds((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));

  async function save() {
    if (isColl) {
      await savePrefs({ homeCollections: ids });
    } else {
      if (!name.trim()) return;
      const g: HomeGroup = { id: existing?.id ?? newGroupId(), name: name.trim(), ids };
      const next = existing ? groups.map((x) => (x.id === g.id ? g : x)) : [...groups, g];
      await savePrefs({ homeGroups: next, ...(existing ? {} : { homeCards: [...(prefs.homeCards ?? ["collections", "media", "categories"]), `g:${g.id}`] }) });
    }
    onClose();
  }

  async function remove() {
    if (!existing) return;
    await savePrefs({ homeGroups: groups.filter((g) => g.id !== existing.id) });
    onClose();
  }

  async function addCollection() {
    if (!newName.trim() || !onNewCategory) return;
    const c = await onNewCategory(newName.trim());
    setIds((xs) => [...xs, c.id]);
    setNewName("");
  }

  const row = "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5";
  const field = "w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-[16px] md:text-sm dark:border-white/15 dark:bg-white/5";
  return (
    <Modal
      title={isColl ? "Collections on Home" : existing ? `Edit “${existing.name}”` : "New home section"}
      onClose={onClose}
      actions={
        <button onClick={save} disabled={!isColl && !name.trim()} className="rounded-full bg-teal-600 px-4 py-1 text-sm font-semibold text-white disabled:opacity-40">
          Save
        </button>
      }
    >
      <div className="space-y-3 p-4">
        {!isColl && (
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Name</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="House" className={field} />
          </label>
        )}
        <p className="text-sm text-neutral-500">
          {isColl
            ? "Tick what shows under Collections on the home page. Any category can be a collection."
            : "Tick the categories or sections to show in this part of the home page, like Media’s row of buttons."}
        </p>
        {isColl && onNewCategory && (
          <div className="flex gap-2">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCollection()} placeholder="New collection…" className={field} />
            <button onClick={addCollection} disabled={!newName.trim()} className="shrink-0 rounded-xl bg-teal-600 px-3 text-sm font-semibold text-white disabled:opacity-40">
              Add
            </button>
          </div>
        )}
        <div className="rounded-2xl bg-white p-1.5 ring-1 ring-black/5 dark:bg-white/5 dark:ring-white/10">
          {top.map((c) => {
            const secs = isColl ? [] : sectionsOf(categories, c.id);
            return (
              <div key={c.id}>
                <label className={row}>
                  <input type="checkbox" checked={ids.includes(c.id)} onChange={() => toggle(c.id)} />
                  <CatIcon c={c} size={12} />
                  <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                  {isCollection(c.kind) && !isColl && <span className="text-xs text-neutral-400">collection</span>}
                </label>
                {secs.map((s) => (
                  <label key={s.id} className={`${row} pl-8`}>
                    <input type="checkbox" checked={ids.includes(s.id)} onChange={() => toggle(s.id)} />
                    <CatIcon c={s} size={10} faded />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  </label>
                ))}
              </div>
            );
          })}
        </div>
        {existing && (
          <button onClick={remove} className="w-full rounded-xl py-2 text-sm font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40">
            Remove this home section
          </button>
        )}
        {!isColl && <p className="text-xs text-neutral-400">The categories themselves don’t change; this only arranges the home page.</p>}
      </div>
    </Modal>
  );
}

/** Settings: the home page's cards, each with Edit, and a way to add your own. */
export function HomeSectionsSettings({ categories, onEdit }: { categories: CategoryDTO[]; onEdit: (e: HomeEdit) => void }) {
  const prefs = usePrefs();
  const layout = homeLayout(categories, prefs);
  const top = categories.filter((c) => !c.parentId && !isCollection(c.kind));
  const [from, setFrom] = useState("");
  const btn = "rounded-full px-3 py-1 text-sm font-semibold text-teal-700 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950";
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 py-1">
        <span className="flex-1 text-sm"><b>Collections</b> <span className="text-neutral-500">· {layout.collections.length} shown</span></span>
        <button onClick={() => onEdit({ kind: "collections" })} className={btn}>Edit</button>
      </div>
      {layout.groups.map(({ group, items }) => (
        <div key={group.id} className="flex items-center gap-2 py-1">
          <span className="min-w-0 flex-1 truncate text-sm"><b>{group.name}</b> <span className="text-neutral-500">· {items.length} in it</span></span>
          <button onClick={() => onEdit({ kind: "group", id: group.id })} className={btn}>Edit</button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 pt-2">
        <button onClick={() => onEdit({ kind: "new", from: from || undefined })} className="rounded-xl bg-teal-600 px-3 py-1.5 text-sm font-semibold text-white">
          + New home section
        </button>
        <select value={from} onChange={(e) => setFrom(e.target.value)} className="min-w-0 rounded-xl border border-black/10 bg-white px-2 py-1.5 text-[16px] md:text-sm dark:border-white/15 dark:bg-white/5" aria-label="Start from a category">
          <option value="">Start empty</option>
          {top.map((c) => (
            <option key={c.id} value={c.id}>From “{c.name}” and its sections</option>
          ))}
        </select>
      </div>
    </div>
  );
}
