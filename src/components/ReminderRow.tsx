"use client";
import { useRef, useState } from "react";
import { addDays, addHours, startOfDay } from "date-fns";
import { describeRecurrence, type Freq } from "@/lib/recurrence";
import type { CategoryDTO, PhotoDTO, ReminderDTO } from "@/lib/types";
import type { Patch } from "./api";
import { CategoryPicker } from "./CategoryPicker";
import { dueLabel, fromInputs, isOverdue, toInputs } from "./format";
import { BellIcon, FolderIcon, MailIcon, RepeatIcon, SnoozeIcon, TimerIcon, TrashIcon } from "./Icons";
import { PhotoPanel, PhotoThumb } from "./Photos";
import { ExpiryBadge, KitchenFields } from "./Kitchen";
import { STORAGE_ICON, STORAGE_LABEL } from "@/lib/kitchen";
import { catLabel, treeOrder } from "@/lib/category-tree";
import { hasActiveTimer, SnoozeMenu, snoozeOptions, TIMER_PRESETS, TimerBadge } from "./snooze";
import { isBookCategory, joinMediaNotes, refreshSearchLinks, splitByAuthor, splitMediaNotes } from "@/lib/lookup";

type Props = {
  r: ReminderDTO;
  categories: CategoryDTO[];
  usage: Record<string, number>;
  showCategory: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  onPatch: (patch: Patch) => void;
  onDelete: () => void;
  onCreateCategory: (name: string) => Promise<CategoryDTO>;
  onPhotosChange: (photos: PhotoDTO[]) => void;
};

const SWIPE = 80;

export function ReminderRow(props: Props) {
  const { r, categories, showCategory, open, onOpen, onPatch } = props;
  const [picking, setPicking] = useState(false);
  const [snoozing, setSnoozing] = useState(false);
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; active: boolean } | null>(null);

  const done = !!r.completedAt;
  const cat = categories.find((c) => c.id === r.categoryId) ?? null;
  const overdue = !done && isOverdue(r.dueAt, r.allDay);
  // Offer snooze once something is due, about to be due, or counting down.
  const canSnooze =
    !done && !!r.dueAt && (overdue || hasActiveTimer(r) || (!r.allDay && +new Date(r.dueAt) - Date.now() < 60 * 60_000));

  // Swipe right = done, swipe left = move (touch only, so desktop clicks stay simple).
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "touch" || open) return;
    start.current = { x: e.clientX, y: e.clientY, active: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    if (!s.active) {
      if (Math.abs(my) > 10) return void (start.current = null);
      if (Math.abs(mx) > 12) s.active = true;
    }
    if (s.active) setDx(Math.max(-140, Math.min(140, mx)));
  };
  const onPointerUp = () => {
    if (start.current?.active) {
      if (dx > SWIPE) onPatch({ completed: !done });
      else if (dx < -SWIPE) setPicking(true);
    }
    start.current = null;
    setDx(0);
  };

  return (
    <li className="relative">
      {dx !== 0 && (
        <div className="absolute inset-0 flex items-center justify-between rounded-xl px-4 text-sm font-medium text-white">
          <span className={`absolute inset-0 rounded-xl ${dx > 0 ? "bg-green-600" : "bg-blue-600"}`} />
          <span className="relative">{dx > 0 ? (done ? "Not done" : "Done") : ""}</span>
          <span className="relative">{dx < 0 ? "Move" : ""}</span>
        </div>
      )}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, touchAction: "pan-y" }}
        className={`relative rounded-xl bg-white transition-shadow dark:bg-neutral-950 ${
          open ? "my-2 shadow-lg ring-1 ring-black/5 dark:ring-white/10" : ""
        } ${dx ? "" : "transition-transform"}`}
      >
        <div className="group flex items-start gap-3 px-2 py-2">
          <button
            onClick={() => onPatch({ completed: !done })}
            aria-label={done ? "Mark not done" : "Mark done"}
            className={`mt-0.5 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border-2 transition ${
              done ? "border-blue-600 bg-blue-600 text-white" : "border-neutral-300 hover:border-blue-500 dark:border-neutral-600"
            }`}
          >
            {done && (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            )}
          </button>
          <button className="min-w-0 flex-1 text-left" onClick={() => onOpen(!open)}>
            <div className={`text-[15px] leading-snug ${done ? "text-neutral-400 line-through" : ""}`}>{r.title}</div>
            <Meta r={r} cat={showCategory ? cat : null} catName={cat ? catLabel(cat, categories) : ""} overdue={overdue} />
          </button>
          {!!r.photos?.length && !open && (
            <button onClick={() => onOpen(true)} aria-label="Show photos">
              <PhotoThumb photo={r.photos[0]} count={r.photos.length} />
            </button>
          )}
          {canSnooze && (
            <div className="relative">
              <button
                onClick={() => setSnoozing((v) => !v)}
                aria-label="Snooze"
                title="Snooze"
                className="rounded-lg p-1.5 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950"
              >
                <SnoozeIcon width={16} height={16} />
              </button>
              {snoozing && (
                <SnoozeMenu
                  onClose={() => setSnoozing(false)}
                  onPick={(at) => {
                    setSnoozing(false);
                    onPatch({ snoozeUntil: at.toISOString() });
                  }}
                />
              )}
            </div>
          )}
          <div className="relative">
            <button
              onClick={() => setPicking((p) => !p)}
              aria-label="Move to category"
              title="Move to…"
              className={`rounded-lg p-1.5 text-neutral-400 hover:bg-black/5 hover:text-neutral-700 dark:hover:bg-white/10 ${
                r.categoryId ? "md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100" : ""
              }`}
            >
              <FolderIcon width={16} height={16} />
            </button>
            {picking && (
              <CategoryPicker
                categories={categories}
                current={r.categoryId}
                usage={props.usage}
                onClose={() => setPicking(false)}
                onPick={(id) => {
                  setPicking(false);
                  onPatch({ categoryId: id });
                }}
                onCreate={async (name) => {
                  const c = await props.onCreateCategory(name);
                  setPicking(false);
                  onPatch({ categoryId: c.id });
                }}
              />
            )}
          </div>
        </div>
        {open && <Editor {...props} />}
      </div>
    </li>
  );
}

function Meta({ r, cat, catName, overdue }: { r: ReminderDTO; cat: CategoryDTO | null; catName: string; overdue: boolean }) {
  if (!r.dueAt && !r.expiresOn && !cat && !r.nag && !r.alarm && r.source !== "email" && !r.notes) return null;
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500">
      {r.expiresOn && !r.completedAt ? (
        <ExpiryBadge expiresOn={r.expiresOn} />
      ) : r.expiresOn ? null : r.dueAt && hasActiveTimer(r) ? (
        <TimerBadge r={r} />
      ) : r.dueAt ? (
        <span className={overdue ? "font-medium text-red-600" : ""}>
          {r.snoozedFrom && !r.completedAt ? "Snoozed · " : ""}
          {soonLabel(r) ?? dueLabel(r.dueAt, r.allDay)}
        </span>
      ) : null}
      {r.storage && cat && (
        <span>{STORAGE_ICON[r.storage]} {STORAGE_LABEL[r.storage]}</span>
      )}
      {r.recurrence && (
        <span className="inline-flex items-center gap-0.5" title={describeRecurrence(r.recurrence)}>
          <RepeatIcon />
        </span>
      )}
      {r.alarm && !r.completedAt && (
        <span className="text-red-600" title="Rings as an alarm until you stop it">⏰ alarm</span>
      )}
      {r.nag && (
        <span className="inline-flex items-center gap-0.5 text-amber-600" title={`Nags every ${r.nagMinutes} min`}>
          <BellIcon /> nag
        </span>
      )}
      {r.source === "email" && <MailIcon className="text-neutral-400" />}
      {cat && (
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: cat.color }} />
          {catName}
        </span>
      )}
      {r.notes && <span className="max-w-[16rem] truncate text-neutral-400">{r.notes.split("\n")[0]}</span>}
    </div>
  );
}

/** "in 12 min" for timed reminders due within the hour. */
function soonLabel(r: ReminderDTO): string | null {
  if (!r.dueAt || r.allDay || r.completedAt) return null;
  const min = Math.ceil((+new Date(r.dueAt) - Date.now()) / 60_000);
  return min > 0 && min <= 60 ? `in ${min} min` : null;
}

const CREATOR_LABEL = { book: "Author", movie: "Director", show: "Created by" } as const;

const REPEAT_OPTIONS: { label: string; value: string }[] = [
  { label: "Doesn't repeat", value: "" },
  { label: "Every day", value: "daily:1" },
  { label: "Every weekday", value: "weekdays:1" },
  { label: "Every week", value: "weekly:1" },
  { label: "Every 2 weeks", value: "weekly:2" },
  { label: "Every month", value: "monthly:1" },
  { label: "Every year", value: "yearly:1" },
];

function Editor({ r, categories, onPatch, onDelete, onOpen, onPhotosChange }: Props) {
  const category = categories.find((c) => c.id === r.categoryId);
  // Books, movies and shows: the details line and links at the top of the
  // notes get their own boxes (Author / Director); the notes box keeps the rest.
  const media = splitMediaNotes(r.notes);
  const mediaKind = media.head?.kind ?? (isBookCategory(category) ? "book" : null);
  const [title, setTitle] = useState(r.title);
  const [notes, setNotes] = useState(mediaKind ? media.rest : r.notes);
  const [creator, setCreator] = useState(media.head?.creator ?? "");
  // Changed from elsewhere (a book match filled them in): show the new text.
  const [seen, setSeen] = useState({ title: r.title, notes: r.notes });
  if (seen.title !== r.title || seen.notes !== r.notes) {
    setSeen({ title: r.title, notes: r.notes });
    if (seen.title !== r.title) setTitle(r.title);
    if (seen.notes !== r.notes) {
      setNotes(mediaKind ? media.rest : r.notes);
      setCreator(media.head?.creator ?? "");
    }
  }
  const headFor = (who: string, forTitle: string) =>
    refreshSearchLinks(
      { ...(media.head ?? { kind: mediaKind ?? "book", year: null, links: [] }), creator: who.trim() || null },
      forTitle,
    );
  const saveTitle = () => {
    const t = title.trim();
    if (!t || t === r.title) return;
    if (!mediaKind) return onPatch({ title: t });
    // "The Strangers by Naomi Alderman" typed into a book's title: split it.
    const split = mediaKind === "book" && !creator.trim() ? splitByAuthor(t) : null;
    if (split?.creator) {
      setTitle(split.title);
      setCreator(split.creator);
      return onPatch({ title: split.title, notes: joinMediaNotes(headFor(split.creator, split.title), notes) });
    }
    onPatch({ title: t, notes: media.head ? joinMediaNotes(headFor(creator, t), notes) : r.notes });
  };
  const saveCreator = () => {
    if (creator.trim() === (media.head?.creator ?? "")) return;
    onPatch({ notes: joinMediaNotes(headFor(creator, r.title), notes) });
  };
  const saveNotes = () => {
    const full = mediaKind ? joinMediaNotes(media.head, notes) : notes;
    if (full !== r.notes) onPatch({ notes: full });
  };
  const { date, time } = toInputs(r.dueAt);
  const repeatValue = r.recurrence ? `${r.recurrence.freq}:${r.recurrence.interval}` : "";
  const repeatOptions = REPEAT_OPTIONS.some((o) => o.value === repeatValue)
    ? REPEAT_OPTIONS
    : [...REPEAT_OPTIONS, { label: describeRecurrence(r.recurrence!), value: repeatValue }];

  const setDue = (d: Date | null, allDay = r.allDay) => onPatch({ dueAt: d ? d.toISOString() : null, allDay });
  const at9 = (d: Date) => addHours(startOfDay(d), 9);

  const field = "rounded-lg border border-black/10 bg-transparent px-2 py-1.5 text-sm dark:border-white/15";
  // Lists (books, movies) and the Kitchen keep the date, timer and repeat
  // controls behind a toggle.
  const kind = category?.kind ?? "normal";
  const [more, setMore] = useState(kind === "list" && !!r.dueAt);
  const showSchedule = kind === "normal" || more;

  return (
    <div className="space-y-3 border-t border-black/5 px-3 pb-3 pt-3 dark:border-white/10">
      {mediaKind && <span className="-mb-1.5 block px-1 text-xs font-medium text-neutral-500">Title</span>}
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={saveTitle}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className={`${field} w-full text-[15px]`}
        aria-label="Title"
        placeholder={mediaKind ? "Title" : undefined}
      />
      {mediaKind && <span className="-mb-1.5 block px-1 text-xs font-medium text-neutral-500">{CREATOR_LABEL[mediaKind]}</span>}
      {mediaKind && (
        <input
          value={creator}
          onChange={(e) => setCreator(e.target.value)}
          onBlur={saveCreator}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className={`${field} w-full`}
          aria-label={CREATOR_LABEL[mediaKind]}
          placeholder={CREATOR_LABEL[mediaKind]}
        />
      )}
      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={saveNotes}
        placeholder="Notes"
        rows={notes.includes("\n") ? 3 : 2}
        className={`${field} w-full resize-y`}
      />

      <PhotoPanel r={r} onPatch={onPatch} onPhotosChange={onPhotosChange} findMatches={kind !== "kitchen"} />

      {kind === "kitchen" && <KitchenFields r={r} onPatch={onPatch} field={field} />}

      {kind !== "normal" && (
        <button
          onClick={() => setMore((m) => !m)}
          aria-expanded={more}
          className="inline-flex items-center gap-1 text-sm font-medium text-blue-600"
        >
          <span className={`inline-block transition-transform ${more ? "rotate-90" : ""}`}>›</span>
          {kind === "kitchen" ? "More options" : r.dueAt ? "Date & time" : "Add a date or time"}
        </button>
      )}

      {showSchedule && (<>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          value={date}
          onChange={(e) => onPatch({ dueAt: fromInputs(e.target.value, r.allDay ? "09:00" : time), allDay: r.allDay || !time })}
          className={field}
          aria-label="Date"
        />
        {date && (
          <input
            type="time"
            value={r.allDay ? "" : time}
            onChange={(e) => onPatch({ dueAt: fromInputs(date, e.target.value || "09:00"), allDay: !e.target.value })}
            className={field}
            aria-label="Time"
          />
        )}
        <QuickBtn onClick={() => setDue(at9(new Date()), true)}>Today</QuickBtn>
        <QuickBtn onClick={() => setDue(at9(addDays(new Date(), 1)), true)}>Tomorrow</QuickBtn>
        {r.dueAt && <QuickBtn onClick={() => setDue(addHours(new Date(), 1), false)}>In 1 hr</QuickBtn>}
        {r.dueAt && <QuickBtn onClick={() => setDue(null)}>No date</QuickBtn>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500">
          <TimerIcon width={14} height={14} /> Timer
        </span>
        {TIMER_PRESETS.map((m) => (
          <QuickBtn key={m} onClick={() => onPatch({ timerSeconds: m * 60 })}>{m < 60 ? `${m}m` : `${m / 60}h`}</QuickBtn>
        ))}
        <form
          className="inline-flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const min = Number(new FormData(e.currentTarget).get("min"));
            if (min > 0) onPatch({ timerSeconds: Math.round(min * 60) });
            e.currentTarget.reset();
          }}
        >
          <input name="min" type="number" min="1" step="any" inputMode="decimal" placeholder="min" aria-label="Timer minutes" className={`${field} w-16`} />
          <QuickBtn onClick={() => {}} submit>Start</QuickBtn>
        </form>
        {hasActiveTimer(r) && <QuickBtn onClick={() => onPatch({ timerSeconds: null })}>Cancel timer</QuickBtn>}
      </div>

      {r.dueAt && !r.completedAt && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500">
            <SnoozeIcon width={14} height={14} /> Snooze
          </span>
          {snoozeOptions().map((o) => (
            <QuickBtn key={o.label} onClick={() => onPatch({ snoozeUntil: o.at.toISOString() })}>{o.label}</QuickBtn>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={repeatValue}
          onChange={(e) => {
            const [freq, n] = e.target.value.split(":");
            onPatch({
              recurrence: freq ? { freq: freq as Freq, interval: Number(n) } : null,
              ...(freq && !r.dueAt ? { dueAt: at9(addDays(new Date(), 1)).toISOString(), allDay: true } : {}),
            });
          }}
          className={field}
          aria-label="Repeat"
        >
          {repeatOptions.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>

        <label className={`${field} flex cursor-pointer items-center gap-2`}>
          <input type="checkbox" checked={r.alarm} onChange={(e) => onPatch({ alarm: e.target.checked })} />
          ⏰ Alarm
        </label>

        <label className={`${field} flex cursor-pointer items-center gap-2`}>
          <input type="checkbox" checked={r.nag} onChange={(e) => onPatch({ nag: e.target.checked })} />
          Nag until done
        </label>
        {r.nag && (
          <select
            value={r.nagMinutes}
            onChange={(e) => onPatch({ nagMinutes: Number(e.target.value) })}
            className={field}
            aria-label="Nag interval"
          >
            {[5, 10, 15, 30, 60, 120].map((m) => (
              <option key={m} value={m}>every {m < 60 ? `${m} min` : `${m / 60} hr`}</option>
            ))}
          </select>
        )}

      </div>
      </>)}

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={r.categoryId ?? ""}
          onChange={(e) => onPatch({ categoryId: e.target.value || null })}
          className={field}
          aria-label="Category"
        >
          <option value="">Inbox</option>
          {treeOrder(categories).map(({ c, depth }) => (
            <option key={c.id} value={c.id}>{depth ? `\u00a0\u00a0\u00a0${c.name}` : c.name}</option>
          ))}
        </select>
      </div>

      <div className="flex items-center justify-between pt-1">
        <button
          onClick={() => confirm("Delete this reminder?") && onDelete()}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
        >
          <TrashIcon width={14} height={14} /> Delete
        </button>
        <button onClick={() => onOpen(false)} className="rounded-lg px-3 py-1 text-sm font-medium text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950">
          Close
        </button>
      </div>
    </div>
  );
}

function QuickBtn({ children, onClick, submit }: { children: React.ReactNode; onClick: () => void; submit?: boolean }) {
  return (
    <button type={submit ? "submit" : "button"} onClick={onClick} className="rounded-lg bg-black/5 px-2.5 py-1.5 text-xs font-medium hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15">
      {children}
    </button>
  );
}
