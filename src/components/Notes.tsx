"use client";
import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { Plus, Search, Trash2 } from "lucide-react";
import type { CategoryDTO, ReminderDTO } from "@/lib/types";
import type { Patch } from "./api";
import { Modal } from "./Modal";

/**
 * Notes: free writing with no dates or checkboxes. A card for each (its title
 * and the start of what's written), newest first; tap one to write in it.
 */
export function NotesView({
  items,
  sections,
  onCreate,
  onPatch,
  onDelete,
}: {
  items: ReminderDTO[];
  /** The Notes page's sections, each with its own notes. */
  sections: { c: CategoryDTO | null; items: ReminderDTO[] }[];
  onCreate: (title: string, body: string, categoryId: string | null) => Promise<ReminderDTO | null>;
  onPatch: (id: string, p: Patch) => void;
  onDelete: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<{ id: string | null; categoryId: string | null } | null>(null);
  const match = (r: ReminderDTO) => !q.trim() || `${r.title}\n${r.notes}`.toLowerCase().includes(q.trim().toLowerCase());
  const newest = (a: ReminderDTO, b: ReminderDTO) => +new Date(b.createdAt) - +new Date(a.createdAt);
  const current = open?.id ? items.find((r) => r.id === open.id) ?? null : null;
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl bg-white px-3 py-2 ring-1 ring-black/5 dark:bg-[#13233a] dark:ring-white/10">
          <Search size={15} className="shrink-0 text-neutral-400" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" aria-label="Search notes" className="min-w-0 flex-1 bg-transparent text-[16px] outline-none md:text-sm" />
        </label>
        <button onClick={() => setOpen({ id: null, categoryId: sections[0]?.c?.id ?? null })} className="flex shrink-0 items-center gap-1 rounded-2xl bg-teal-600 px-3 text-sm font-semibold text-white">
          <Plus size={16} aria-hidden /> New note
        </button>
      </div>
      {sections.map(({ c, items: list }, i) => {
        const shown = list.filter(match).sort(newest);
        return (
          <div key={c?.id ?? i}>
            {sections.length > 1 && (
              <div className="flex items-center justify-between px-1 pb-1 pt-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-neutral-400">{c?.name}</span>
                <button onClick={() => setOpen({ id: null, categoryId: c?.id ?? null })} className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400">+ Note</button>
              </div>
            )}
            {shown.length ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {shown.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => setOpen({ id: r.id, categoryId: r.categoryId })}
                    className="min-w-0 rounded-2xl bg-white p-3 text-left ring-1 ring-black/5 transition hover:shadow-md dark:bg-[#13233a] dark:ring-white/10"
                  >
                    <span className="block truncate font-semibold">{r.title}</span>
                    {r.notes.trim() && <span className="mt-0.5 line-clamp-3 whitespace-pre-line break-words text-sm text-neutral-600 dark:text-neutral-400">{r.notes}</span>}
                    <span className="mt-1 block text-[11px] text-neutral-400">{format(new Date(r.createdAt), "MMM d, yyyy")}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="px-1 py-4 text-sm text-neutral-400">{q.trim() ? "No notes match." : "No notes yet."}</p>
            )}
          </div>
        );
      })}
      {open && (
        <NoteEditor
          r={current}
          onClose={() => setOpen(null)}
          onSave={async (title, body) => {
            if (current) {
              const p: Patch = {};
              if (title !== current.title) p.title = title;
              if (body !== current.notes) p.notes = body;
              if (Object.keys(p).length) onPatch(current.id, p);
            } else if (title || body) {
              const made = await onCreate(title, body, open.categoryId);
              if (made) setOpen({ id: made.id, categoryId: made.categoryId });
            }
          }}
          onDelete={current ? () => { onDelete(current.id); setOpen(null); } : undefined}
        />
      )}
    </div>
  );
}

/** Writing a note: a title and as much as you like. Saves as you go. */
function NoteEditor({ r, onClose, onSave, onDelete }: {
  r: ReminderDTO | null;
  onClose: () => void;
  onSave: (title: string, body: string) => Promise<void>;
  onDelete?: () => void;
}) {
  const [title, setTitle] = useState(r?.title ?? "");
  const [body, setBody] = useState(r?.notes ?? "");
  const saved = useRef({ title: r?.title ?? "", body: r?.notes ?? "" });
  const saving = useRef<Promise<void> | null>(null);
  // A note with no title is named after its first line.
  const titled = () => title.trim() || body.trim().split("\n")[0].slice(0, 80) || "";
  const save = async () => {
    const t = titled();
    if (t === saved.current.title && body === saved.current.body) return;
    if (!t) return;
    saved.current = { title: t, body };
    await (saving.current ??= onSave(t, body).finally(() => (saving.current = null)));
  };
  useEffect(() => {
    const id = setTimeout(save, 800);
    return () => clearTimeout(id);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const close = async () => {
    await save();
    onClose();
  };
  return (
    <Modal
      title={r ? "Note" : "New note"}
      onClose={close}
      actions={
        onDelete && (
          <button onClick={() => confirm("Delete this note?") && onDelete()} aria-label="Delete note" title="Delete" className="rounded-full p-1.5 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40">
            <Trash2 size={16} aria-hidden />
          </button>
        )
      }
    >
      <div className="flex min-h-[60dvh] flex-col gap-2 p-4">
        <input
          autoFocus={!r}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title"
          aria-label="Title"
          className="w-full bg-transparent text-xl font-bold outline-none placeholder:text-neutral-300"
        />
        <textarea
          autoFocus={!!r}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write anything…"
          aria-label="Note"
          className="min-h-[50dvh] w-full flex-1 resize-none bg-transparent text-[16px] leading-relaxed outline-none placeholder:text-neutral-300 md:text-[15px]"
        />
      </div>
    </Modal>
  );
}
