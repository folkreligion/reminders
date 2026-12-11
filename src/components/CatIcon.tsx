"use client";
import { useState } from "react";
import { COLORS, ICONS, ICON_NAMES } from "@/lib/icons";
import type { CategoryDTO } from "@/lib/types";

/** A category's symbol in its color, or a colored dot when it has none. */
export function CatIcon({ c, size = 12, faded = false }: { c: Pick<CategoryDTO, "icon" | "color">; size?: number; faded?: boolean }) {
  const Icon = c.icon ? ICONS[c.icon] : null;
  if (Icon) return <Icon size={size + 4} color={c.color} strokeWidth={2.25} className={`shrink-0 ${faded ? "opacity-70" : ""}`} aria-hidden />;
  return <span className={`shrink-0 rounded-full ${faded ? "opacity-70" : ""}`} style={{ background: c.color, width: size, height: size }} />;
}

/** Button showing the current symbol; opens a grid to choose another (or none). */
export function IconPicker({ c, onPick }: { c: CategoryDTO; onPick: (icon: string | null) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative">
      <button
        type="button"
        aria-label={`Symbol for ${c.name}`}
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 w-7 items-center justify-center rounded-lg border border-black/10 dark:border-white/15"
      >
        <CatIcon c={c} size={12} />
      </button>
      {open && (
        <div className="absolute left-0 top-8 z-20 grid max-h-80 w-72 grid-cols-8 gap-1 overflow-y-auto rounded-xl border border-black/10 bg-white p-2 shadow-lg dark:border-white/15 dark:bg-neutral-900">
          <button
            type="button"
            onClick={() => { onPick(null); setOpen(false); }}
            className="col-span-8 mb-1 rounded-md py-1 text-xs text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10"
          >
            No symbol (dot)
          </button>
          {ICON_NAMES.map((name) => {
            const Icon = ICONS[name];
            return (
              <button
                key={name}
                type="button"
                title={name}
                aria-label={name}
                onClick={() => { onPick(name); setOpen(false); }}
                className={`flex h-8 w-8 items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/10 ${c.icon === name ? "ring-2 ring-teal-500" : ""}`}
              >
                <Icon size={16} color={c.color} />
              </button>
            );
          })}
        </div>
      )}
    </span>
  );
}

/** A swatch that opens a grid of all the category colors. */
export function ColorPicker({ value, onPick, label }: { value: string; onPick: (color: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative">
      <button type="button" aria-label={label} onClick={() => setOpen((o) => !o)} className="block h-6 w-6 rounded-full ring-2 ring-white dark:ring-neutral-800" style={{ background: value }} />
      {open && (
        <>
          <span className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-8 z-20 grid w-64 grid-cols-7 gap-1.5 rounded-xl border border-black/10 bg-white p-2.5 shadow-lg dark:border-white/15 dark:bg-neutral-900">
            {COLORS.map((p) => (
              <button
                key={p}
                type="button"
                aria-label={p}
                onClick={() => { onPick(p); setOpen(false); }}
                className={`h-7 w-7 rounded-full ${value.toLowerCase() === p.toLowerCase() ? "ring-2 ring-offset-2 ring-teal-500 dark:ring-offset-neutral-900" : ""}`}
                style={{ background: p }}
              />
            ))}
          </div>
        </>
      )}
    </span>
  );
}
