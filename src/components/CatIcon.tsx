"use client";
import { useRef, useState } from "react";
import { Popover } from "./Popover";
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
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <span className="relative">
      <button
        ref={btn}
        type="button"
        aria-label={`Symbol for ${c.name}`}
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 w-7 items-center justify-center rounded-lg border border-black/10 dark:border-white/15"
      >
        <CatIcon c={c} size={12} />
      </button>
      {open && (
        <Popover anchor={btn.current} onClose={() => setOpen(false)} width={296} className="grid grid-cols-8 gap-1 p-2">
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
        </Popover>
      )}
    </span>
  );
}

/** A swatch that opens a grid of all the category colors. */
export function ColorPicker({ value, onPick, label }: { value: string; onPick: (color: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <span className="relative">
      <button ref={btn} type="button" aria-label={label} onClick={() => setOpen((o) => !o)} className="block h-6 w-6 rounded-full ring-2 ring-white dark:ring-neutral-800" style={{ background: value }} />
      {open && (
        <Popover anchor={btn.current} onClose={() => setOpen(false)} width={268} className="grid grid-cols-7 gap-1.5 p-2.5">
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
        </Popover>
      )}
    </span>
  );
}
