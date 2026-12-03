"use client";
import { useEffect, useRef, useState } from "react";
import type { CategoryDTO } from "@/lib/types";
import { InboxIcon, PlusIcon } from "./Icons";

/** Small menu for filing a reminder. Most-used categories first. */
export function CategoryPicker({
  categories,
  current,
  usage,
  onPick,
  onCreate,
  onClose,
}: {
  categories: CategoryDTO[];
  current: string | null;
  usage: Record<string, number>;
  onPick: (id: string | null) => void;
  onCreate: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [name, setName] = useState("");

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);

  const sorted = [...categories].sort((a, b) => (usage[b.id] ?? 0) - (usage[a.id] ?? 0) || a.position - b.position);

  return (
    <div
      ref={ref}
      role="menu"
      className="absolute right-2 top-full z-30 mt-1 w-56 overflow-hidden rounded-xl border border-black/10 bg-white py-1 shadow-xl dark:border-white/10 dark:bg-neutral-900"
    >
      <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Move to</p>
      {current !== null && (
        <Item onClick={() => onPick(null)}>
          <InboxIcon width={14} height={14} className="text-blue-600" /> Inbox
        </Item>
      )}
      {sorted
        .filter((c) => c.id !== current)
        .map((c) => (
          <Item key={c.id} onClick={() => onPick(c.id)}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.color }} /> {c.name}
          </Item>
        ))}
      <form
        className="flex items-center gap-1 border-t border-black/5 px-2 pt-1 dark:border-white/10"
        onSubmit={async (e) => {
          e.preventDefault();
          if (name.trim()) await onCreate(name.trim());
        }}
      >
        <PlusIcon width={14} height={14} className="text-neutral-400" />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New category"
          className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none"
        />
      </form>
    </div>
  );
}

function Item({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10"
    >
      {children}
    </button>
  );
}
