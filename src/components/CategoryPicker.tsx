"use client";
import { useEffect, useRef, useState } from "react";
import { treeOrder } from "@/lib/category-tree";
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

  // With sections, the tree reads best; otherwise most-used first.
  const nested = categories.some((c) => c.parentId);
  const sorted = nested
    ? treeOrder(categories)
    : [...categories].sort((a, b) => (usage[b.id] ?? 0) - (usage[a.id] ?? 0) || a.position - b.position).map((c) => ({ c, depth: 0 }));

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
      <div className="max-h-72 overflow-y-auto">
        {sorted
          .filter(({ c }) => c.id !== current)
          .map(({ c, depth }) => (
            <Item key={c.id} onClick={() => onPick(c.id)} indent={depth > 0}>
              <span className={`rounded-full ${depth ? "h-2 w-2 opacity-70" : "h-2.5 w-2.5"}`} style={{ background: c.color }} /> {c.name}
            </Item>
          ))}
      </div>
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

function Item({ children, onClick, indent = false }: { children: React.ReactNode; onClick: () => void; indent?: boolean }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2 py-2 pr-3 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10 ${indent ? "pl-7" : "pl-3"}`}
    >
      {children}
    </button>
  );
}
