"use client";
import { useEffect, useRef, useState } from "react";
import type { ReminderDTO } from "@/lib/types";
import { isOverdue } from "./format";

export type SortOrder = "manual" | "due" | "newest" | "oldest" | "title" | "category";
export type SortPrefs = { order: SortOrder; triggeredFirst: boolean; grouped: boolean };

const LABELS: Record<SortOrder, string> = {
  manual: "My order (drag)",
  due: "Due date",
  newest: "Newest added",
  oldest: "Oldest added",
  title: "Title",
  category: "Category",
};

/** Reminders whose time has come (and aren't done). */
export const isTriggered = (r: ReminderDTO) => !r.completedAt && !!r.dueAt && isOverdue(r.dueAt, r.allDay);

/** Sort choices for one list, remembered on this device. */
export function useSort(key: string, defaults: Partial<SortPrefs> = {}) {
  const base: SortPrefs = { order: "due", triggeredFirst: true, grouped: false, ...defaults };
  const [prefs, setPrefs] = useState<SortPrefs>(base);
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    loadedFor.current = key;
    try {
      const saved = JSON.parse(localStorage.getItem(`sort:${key}`) ?? "null");
      setPrefs({ ...base, ...(saved ?? {}) });
    } catch {
      setPrefs(base);
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const update = (p: Partial<SortPrefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    try {
      localStorage.setItem(`sort:${key}`, JSON.stringify(next));
    } catch {}
  };
  return [prefs, update] as const;
}

export function applySort(items: ReminderDTO[], p: SortPrefs, catRank: (id: string | null) => number) {
  const due = (r: ReminderDTO) => (r.dueAt ? +new Date(r.dueAt) : Infinity);
  const created = (r: ReminderDTO) => +new Date(r.createdAt);
  const cmp: Record<SortOrder, (a: ReminderDTO, b: ReminderDTO) => number> = {
    manual: (a, b) => a.position - b.position || created(a) - created(b),
    due: (a, b) => due(a) - due(b) || created(a) - created(b),
    newest: (a, b) => created(b) - created(a),
    oldest: (a, b) => created(a) - created(b),
    title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
    category: (a, b) => catRank(a.categoryId) - catRank(b.categoryId) || due(a) - due(b),
  };
  return [...items].sort(
    (a, b) => (p.triggeredFirst && p.order !== "manual" ? Number(isTriggered(b)) - Number(isTriggered(a)) : 0) || cmp[p.order](a, b),
  );
}

export function SortMenu({
  prefs,
  onChange,
  canGroup,
  groupLabel = "Show all categories",
}: {
  prefs: SortPrefs;
  onChange: (p: Partial<SortPrefs>) => void;
  canGroup?: boolean;
  groupLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-1 rounded-full bg-black/5 px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-black/10 dark:bg-white/10 dark:text-neutral-300"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M3 6h18M6 12h12M10 18h4" /></svg>
        {LABELS[prefs.order]}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-1 w-56 rounded-2xl bg-white p-1.5 text-sm shadow-xl ring-1 ring-black/5 dark:bg-[#13233a] dark:ring-white/10">
            <div className="px-2.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Sort by</div>
            {(Object.keys(LABELS) as SortOrder[]).map((o) => (
              <button
                key={o}
                onClick={() => onChange({ order: o })}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
              >
                {LABELS[o]}
                {prefs.order === o && <span className="text-teal-600">✓</span>}
              </button>
            ))}
            <div className="my-1 border-t border-black/5 dark:border-white/10" />
            <Toggle on={prefs.triggeredFirst} onClick={() => onChange({ triggeredFirst: !prefs.triggeredFirst })}>Due now at top</Toggle>
            {canGroup && <Toggle on={prefs.grouped} onClick={() => onChange({ grouped: !prefs.grouped })}>{groupLabel}</Toggle>}
          </div>
        </>
      )}
    </div>
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} role="switch" aria-checked={on} className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10">
      {children}
      <span className={`relative h-5 w-8 rounded-full transition ${on ? "bg-teal-600" : "bg-neutral-300 dark:bg-neutral-600"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-3.5" : "left-0.5"}`} />
      </span>
    </button>
  );
}

/** An on/off choice remembered on this device. */
export function useLocalFlag(key: string) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    try {
      setOn(localStorage.getItem(key) === "1");
    } catch {}
  }, [key]);
  const set = (v: boolean) => {
    setOn(v);
    try {
      localStorage.setItem(key, v ? "1" : "0");
    } catch {}
  };
  return [on, set] as const;
}
