"use client";
import { useState } from "react";
import { isCollection, type CategoryDTO } from "@/lib/types";
import { CatIcon } from "./CatIcon";
import { InboxIcon } from "./Icons";

const tops = (cats: CategoryDTO[]) => cats.filter((c) => !c.parentId).sort((a, b) => a.position - b.position);
const subs = (cats: CategoryDTO[], id: string) => cats.filter((c) => c.parentId === id).sort((a, b) => a.position - b.position);

/**
 * Main categories first; picking one shows its sections. With no section
 * picked, it goes in the main category.
 */
export function TwoLevelChips({ categories, value, onChange }: { categories: CategoryDTO[]; value: string | null; onChange: (id: string | null) => void }) {
  const current = categories.find((c) => c.id === value);
  const mainId = current ? (current.parentId ?? current.id) : null;
  const sections = mainId ? subs(categories, mainId) : [];
  const groups = [tops(categories).filter((c) => !isCollection(c.kind)), tops(categories).filter((c) => isCollection(c.kind))];
  return (
    <div className="space-y-2">
      {groups.map((g, i) => (
        <div key={i} className="flex flex-wrap gap-1.5">
          {i === 0 && <Chip on={value === null} onClick={() => onChange(null)}><InboxIcon width={12} height={12} /> Inbox</Chip>}
          {g.map((c) => (
            <Chip key={c.id} on={mainId === c.id} onClick={() => onChange(c.id)}>
              <CatIcon c={c} size={11} /> {c.name}
              {subs(categories, c.id).length > 0 && <span className="opacity-60">›</span>}
            </Chip>
          ))}
        </div>
      ))}
      {sections.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-black/[0.03] p-2 dark:bg-white/5">
          <span className="text-xs text-neutral-500">In {categories.find((c) => c.id === mainId)?.name}:</span>
          <Chip on={value === mainId} onClick={() => onChange(mainId)} small>(main)</Chip>
          {sections.map((s) => (
            <Chip key={s.id} on={value === s.id} onClick={() => onChange(s.id)} small>
              <CatIcon c={s} size={9} /> {s.name}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}

function Chip({ children, on, onClick, small }: { children: React.ReactNode; on: boolean; onClick: () => void; small?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex items-center gap-1.5 rounded-full ${small ? "px-2 py-0.5" : "px-2.5 py-1"} text-xs font-medium ${
        on ? "bg-teal-600 text-white" : "bg-black/5 hover:bg-black/10 dark:bg-white/10"
      }`}
    >
      {children}
    </button>
  );
}

/**
 * The list a new reminder goes to, as a small menu at the end of the add bar.
 * `familyOf` limits it to one category and its sections (on a category's page).
 */
export function ListMenu({ categories, value, onChange, familyOf }: { categories: CategoryDTO[]; value: string | null; onChange: (id: string | null) => void; familyOf?: string | null }) {
  const [open, setOpen] = useState(false);
  const [peek, setPeek] = useState<string | null>(null);
  const current = categories.find((c) => c.id === value) ?? null;
  const family = familyOf ? categories.find((c) => c.id === familyOf) : null;
  const pick = (id: string | null) => {
    onChange(id);
    setOpen(false);
    setPeek(null);
  };
  const row = "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10";
  return (
    <span className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Where it goes"
        title="Where it goes"
        className="flex max-w-[9rem] items-center gap-1.5 rounded-lg bg-black/5 px-2 py-1.5 text-xs font-semibold hover:bg-black/10 dark:bg-white/10"
      >
        {current ? <CatIcon c={current} size={11} /> : <InboxIcon width={13} height={13} className="text-teal-600" />}
        <span className="truncate">{current?.name ?? "Inbox"}</span>
        <span className="opacity-50">▾</span>
      </button>
      {open && (
        <>
          <span className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-1 max-h-80 w-60 overflow-y-auto rounded-2xl bg-white p-1.5 shadow-xl ring-1 ring-black/5 dark:bg-[#13233a] dark:ring-white/10">
            {family ? (
              [family, ...subs(categories, family.id)].map((c, i) => (
                <button key={c.id} type="button" onClick={() => pick(c.id)} className={`${row} ${i ? "pl-6" : "font-semibold"}`}>
                  <CatIcon c={c} size={i ? 9 : 12} /> <span className="flex-1 truncate">{c.name}</span>
                  {value === c.id && <span className="text-teal-600">✓</span>}
                </button>
              ))
            ) : (
              <>
                <button type="button" onClick={() => pick(null)} className={row}>
                  <InboxIcon width={13} height={13} className="text-teal-600" /> <span className="flex-1">Inbox</span>
                  {value === null && <span className="text-teal-600">✓</span>}
                </button>
                {tops(categories).map((c, i, all) => {
                  const ss = subs(categories, c.id);
                  const divider = i > 0 && isCollection(c.kind) && !isCollection(all[i - 1].kind);
                  return (
                    <div key={c.id} className={divider ? "mt-1 border-t border-black/5 pt-1 dark:border-white/10" : ""}>
                      <div className="flex items-center">
                        <button type="button" onClick={() => pick(c.id)} className={`${row} flex-1`}>
                          <CatIcon c={c} size={12} /> <span className="flex-1 truncate">{c.name}</span>
                          {value === c.id && <span className="text-teal-600">✓</span>}
                        </button>
                        {ss.length > 0 && (
                          <button type="button" onClick={() => setPeek(peek === c.id ? null : c.id)} aria-label={`Sections of ${c.name}`} className="rounded-lg px-2 py-1.5 text-neutral-400 hover:bg-black/5">
                            {peek === c.id ? "▾" : "›"}
                          </button>
                        )}
                      </div>
                      {peek === c.id &&
                        ss.map((s) => (
                          <button key={s.id} type="button" onClick={() => pick(s.id)} className={`${row} pl-8 font-semibold`}>
                            <CatIcon c={s} size={9} /> <span className="flex-1 truncate">{s.name}</span>
                            {value === s.id && <span className="text-teal-600">✓</span>}
                          </button>
                        ))}
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </>
      )}
    </span>
  );
}
