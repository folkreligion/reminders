"use client";
import { useMemo, useRef, useState } from "react";
import { parseReminder } from "@/lib/parse";
import { describeDuration } from "@/lib/duration";
import { describeRecurrence } from "@/lib/recurrence";
import type { CategoryDTO } from "@/lib/types";
import { dueLabel } from "./format";
import { BellIcon, CalendarIcon, InboxIcon, RepeatIcon } from "./Icons";

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function matchCategory(tag: string, cats: CategoryDTO[]) {
  const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");
  const t = norm(tag);
  return cats.find((c) => norm(c.name) === t) ?? cats.find((c) => norm(c.name).startsWith(t)) ?? null;
}

export function QuickAdd({
  categories,
  defaultCategory,
  onAdd,
}: {
  categories: CategoryDTO[];
  defaultCategory: CategoryDTO | null;
  onAdd: (text: string, categoryId: string | null) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const preview = useMemo(() => {
    if (!text.trim()) return null;
    try {
      return parseReminder(text, { timezone: tz() });
    } catch {
      return null;
    }
  }, [text]);

  const target = preview?.categoryTag
    ? matchCategory(preview.categoryTag, categories) ?? { name: `${preview.categoryTag} (new)`, color: "#64748b" }
    : defaultCategory;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      await onAdd(t, defaultCategory?.id ?? null);
      setText("");
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  return (
    <form onSubmit={submit} className="w-full">
      <div className="flex items-center gap-2 rounded-2xl border border-black/10 bg-white px-3 py-2 shadow-sm focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 dark:border-white/10 dark:bg-neutral-900">
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a reminder…  e.g. call mom sunday 6pm #family"
          aria-label="New reminder"
          enterKeyHint="done"
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent py-1.5 text-[16px] outline-none placeholder:text-neutral-400"
        />
        <button
          type="submit"
          disabled={!text.trim() || busy}
          className="rounded-xl bg-blue-600 px-3.5 py-1.5 text-sm font-medium text-white transition disabled:opacity-30"
        >
          Add
        </button>
      </div>
      {preview && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 px-1 text-xs text-neutral-600 dark:text-neutral-400" aria-live="polite">
          <span className="font-medium text-neutral-800 dark:text-neutral-200">{preview.title}</span>
          {preview.timer && preview.dueAt ? (
            <Chip className="text-blue-700 dark:text-blue-400">⏱ {describeDuration(preview.dueAt.getTime() - Date.now())} timer</Chip>
          ) : preview.dueAt ? (
            <Chip><CalendarIcon width={12} height={12} />{dueLabel(preview.dueAt.toISOString(), preview.allDay)}</Chip>
          ) : null}
          {preview.recurrence && <Chip><RepeatIcon />{describeRecurrence(preview.recurrence)}</Chip>}
          {preview.alarm === true && <Chip className="text-red-700 dark:text-red-400">⏰ Alarm</Chip>}
          {preview.alarm === false && <Chip>🔕 No alarm</Chip>}
          {preview.nag && <Chip className="text-amber-700 dark:text-amber-400"><BellIcon />Nag until done</Chip>}
          {target ? (
            <Chip>
              <span className="h-2 w-2 rounded-full" style={{ background: target.color }} />
              {target.name}
            </Chip>
          ) : (
            <Chip><InboxIcon width={12} height={12} />Inbox</Chip>
          )}
        </div>
      )}
    </form>
  );
}

function Chip({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-black/5 px-2 py-0.5 dark:bg-white/10 ${className}`}>
      {children}
    </span>
  );
}

