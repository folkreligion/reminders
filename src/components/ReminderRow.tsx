"use client";
import { useRef, useState } from "react";
import { Globe, Navigation } from "lucide-react";
import { isRestaurants } from "@/lib/restaurants";
import { describeRecurrence } from "@/lib/recurrence";
import type { CategoryDTO, PhotoDTO, ReminderDTO } from "@/lib/types";
import type { Patch } from "./api";
import { CategoryPicker } from "./CategoryPicker";
import { dueLabel, fromInputs, isOverdue } from "./format";
import { format } from "date-fns";
import { useAllDayTime } from "./prefs";
import { BellIcon, FolderIcon, MailIcon, RepeatIcon, SnoozeIcon, TrashIcon } from "./Icons";
import { PhotoPanel, PhotoThumb } from "./Photos";
import { nudgeLabel, WhenSection } from "./WhenSection";
import { CatIcon } from "./CatIcon";
import { Modal } from "./Modal";
import { AboutModal } from "./About";
import { ExpiryBadge, KitchenFields } from "./Kitchen";
import { directionsUrl, SpotField } from "./Places";
import { ingredientLines } from "@/lib/aisles";
import { isStepTitle } from "@/lib/recipe";
import { STORAGE_ICON, STORAGE_LABEL } from "@/lib/kitchen";
import { catLabel, treeOrder } from "@/lib/category-tree";
import { hasActiveTimer, SnoozeMenu, TimerBadge } from "./snooze";
import { CREATOR_LABEL, mediaKindOf, joinMediaNotes, notesPreview, rowLinks, refreshSearchLinks, splitByAuthor, splitMediaNotes, type Kind, type Suggestion } from "@/lib/lookup";
import { CoverPicker, CoverSlot, MediaSearch } from "./MediaPicker";
import { api, toPick } from "./api";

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
  /** Subtasks (steps) of this reminder. */
  steps?: ReminderDTO[];
  onAddStep?: (title: string) => void;
  onPatchStep?: (id: string, patch: Patch) => void;
  onDeleteStep?: (id: string) => void;
  /** Recipes: put ingredient lines on the grocery list. */
  onAddToGroceries?: (items: string[]) => Promise<void>;
  /** Recipes: read the recipe at its link into ingredient and step items. */
  onImportRecipe?: (url?: string) => Promise<void>;
  /** Drag handle, when the list is in "my order". */
  handle?: React.ReactNode;
  /** One-line row (Places to Go): name, then directions and website buttons. */
  compact?: boolean;
  /** Restaurants: the kind of food beside the name. */
  showCuisine?: boolean;
};

const SWIPE = 80;

export function ReminderRow(props: Props) {
  const { r, categories, showCategory, open, onOpen, onPatch } = props;
  const [picking, setPicking] = useState(false);
  const [snoozing, setSnoozing] = useState(false);
  const [about, setAbout] = useState(false);
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; active: boolean } | null>(null);

  const done = !!r.completedAt;
  // In a drag-and-drop list the list item comes from the list itself.
  const Wrap = props.handle ? "div" : "li";
  const steps = props.steps ?? [];
  const stepsDone = steps.filter((s) => s.completedAt).length;
  const cat = categories.find((c) => c.id === r.categoryId) ?? null;
  const overdue = !done && isOverdue(r.dueAt, r.allDay);
  // Books, movies and shows: a cover and an About button.
  const mediaHead = splitMediaNotes(r.notes).head;
  const mediaKind: Kind | null = mediaHead?.kind ?? mediaKindOf(cat);
  const isMedia = !!mediaKind;
  // Offer snooze once something is due, about to be due, or counting down.
  const canSnooze =
    !done && !!r.dueAt && (overdue || hasActiveTimer(r) || (!r.allDay && +new Date(r.dueAt) - Date.now() < 60 * 60_000));

  // Swipe right = done, swipe left = delete (touch only, so desktop clicks stay simple).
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
      else if (dx < -SWIPE) props.onDelete();
    }
    start.current = null;
    setDx(0);
  };

  return (
    <Wrap className="relative">
      {dx !== 0 && (
        <div className="absolute inset-0 flex items-center justify-between rounded-xl px-4 text-sm font-medium text-white">
          <span className={`absolute inset-0 rounded-xl ${dx > 0 ? "bg-teal-600" : "bg-[#e4572e]"}`} />
          <span className="relative">{dx > 0 ? (done ? "Not done" : "✓ Done") : ""}</span>
          <span className="relative">{dx < 0 ? "Delete" : ""}</span>
        </div>
      )}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, touchAction: "pan-y" }}
        className={`relative rounded-xl bg-white dark:bg-[#13233a] ${dx ? "" : "transition-transform"}`}
      >
        {overdue && <span className="absolute inset-y-1.5 left-0 w-1 rounded-full bg-[#e4572e]" aria-hidden />}
        <div className={`group flex ${isMedia ? "items-center gap-3 px-2.5 py-2" : props.compact ? "items-center gap-2 px-2.5 py-1" : "items-start gap-3 px-2.5 py-2"}`}>
          {props.handle && <span className="-ml-2 -mr-2 mt-0.5">{props.handle}</span>}
          <button
            onClick={() => onPatch({ completed: !done })}
            aria-label={done ? "Mark not done" : "Mark done"}
            className={`mt-0.5 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-[7px] border-2 transition ${
              done ? "border-teal-600 bg-teal-600 text-white" : "border-neutral-300 hover:border-teal-500 dark:border-neutral-600"
            }`}
          >
            {done && (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            )}
          </button>
          {isMedia && (
            <MediaBody r={r} kind={mediaKind!} done={done} overdue={overdue} catName={showCategory && cat ? catLabel(cat, categories) : ""} onOpen={() => onOpen(!open)} onAbout={() => setAbout(true)} />
          )}
          {!isMedia && r.cover && (
            <button onClick={() => onOpen(!open)} aria-label={isMedia ? `About ${r.title}` : r.title} className="shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.cover} alt="" loading="lazy" className="h-12 w-8 rounded object-cover shadow-sm ring-1 ring-black/10 dark:ring-white/10" />
            </button>
          )}
          {!isMedia && props.compact && (
            <>
              <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => onOpen(!open)}>
                <span className={`min-w-0 truncate text-sm ${done ? "text-neutral-400 line-through" : "font-medium"}`}>{r.title}</span>
                {props.showCuisine && r.cuisine && (
                  <span className="shrink-0 rounded-full bg-amber-50 px-1.5 py-px text-[11px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-200">{r.cuisine}</span>
                )}
                {r.dueAt && !done && <span className={`shrink-0 text-[11px] ${overdue ? "font-medium text-red-600" : "text-neutral-500"}`}>{dueLabel(r.dueAt, r.allDay)}</span>}
              </button>
              {r.spot && (
                <a href={directionsUrl(r)} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${r.title}`} title={r.spot.address ?? "Directions"} className="shrink-0 rounded-lg p-1.5 text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-950">
                  <Navigation size={15} aria-hidden />
                </a>
              )}
              {r.url && (
                <a href={r.url} target="_blank" rel="noopener noreferrer" aria-label={`Website for ${r.title}`} title={r.url} className="shrink-0 rounded-lg p-1.5 text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-950">
                  <Globe size={15} aria-hidden />
                </a>
              )}
            </>
          )}
          {!isMedia && !props.compact && <button className="min-w-0 flex-1 text-left" onClick={() => onOpen(!open)}>
            <div className={`${props.compact ? "text-sm" : "text-[15px]"} leading-snug ${done ? "text-neutral-400 line-through" : ""}`}>
              {r.title}
              {overdue && <span className="ml-2 rounded-full bg-[#e4572e] px-1.5 py-px align-middle text-[10px] font-bold uppercase tracking-wide text-white">Due</span>}
            </div>
            <Meta r={r} kind={cat?.kind} cat={showCategory ? cat : null} rowCat={cat} catName={cat ? catLabel(cat, categories) : ""} overdue={overdue} />
            {steps.length > 0 && (
              <div className="mt-0.5 text-xs font-medium text-teal-700 dark:text-teal-400">
                ☑ {stepsDone}/{steps.length} steps
              </div>
            )}
          </button>}
          {about && <AboutModal r={r} onClose={() => setAbout(false)} onCover={(cover) => !r.cover && onPatch({ cover })} />}
          {!!r.photos?.length && !open && !r.cover && (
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
          <div className={`relative ${props.compact ? "hidden md:block" : ""}`}>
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
        {open && (
          <Modal
            title={r.title}
            onClose={() => onOpen(false)}
            actions={
              <button
                onClick={() => onPatch({ focused: !r.focused })}
                aria-pressed={r.focused}
                title={r.focused ? "Remove from Focus" : "Mark as focus"}
                className={`rounded-full px-2 py-1 text-lg leading-none ${r.focused ? "text-amber-500" : "text-neutral-400 hover:text-amber-500"}`}
              >
                {r.focused ? "★" : "☆"}
              </button>
            }
          >
            <Editor {...props} />
          </Modal>
        )}
      </div>
    </Wrap>
  );
}

/**
 * A book, movie, show or album: the same three lines every time (title; author
 * or year; About and its pages), beside its cover or the space kept for one.
 */
function MediaBody({ r, kind, done, overdue, catName, onOpen, onAbout }: {
  r: ReminderDTO;
  kind: Kind;
  done: boolean;
  overdue: boolean;
  catName: string;
  onOpen: () => void;
  onAbout: () => void;
}) {
  const head = splitMediaNotes(r.notes).head;
  // Books: the author and year. Movies and shows: the year and director. Music: artist and year.
  const by =
    kind === "book" ? [head?.creator ? `by ${head.creator}` : "", head?.year].filter(Boolean).join(" · ")
    : kind === "music" ? [head?.creator, head?.year].filter(Boolean).join(" · ")
    : [head?.year, head?.creator].filter(Boolean).join(" · ");
  // A movie not out yet: the day it comes out.
  const coming = r.dueAt && !done ? `${kind === "movie" ? "Out " : ""}${dueLabel(r.dueAt, r.allDay)}` : "";
  const line = [by, coming, catName].filter(Boolean).join(" · ");
  const links = rowLinks(r).slice(0, 3);
  const chip = "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-none";
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <button onClick={onAbout} aria-label={`About ${r.title}`} className="shrink-0">
        <CoverSlot src={r.cover} kind={kind} />
      </button>
      <div className="min-w-0 flex-1">
        <button className="block w-full text-left" onClick={onOpen}>
          <span className={`block truncate text-[15px] font-medium leading-snug ${done ? "text-neutral-400 line-through" : ""}`}>
            {r.title}
            {overdue && <span className="ml-2 rounded-full bg-[#e4572e] px-1.5 py-px align-middle text-[10px] font-bold uppercase tracking-wide text-white">Due</span>}
          </span>
          <span className="block h-4 truncate text-xs leading-4 text-neutral-500">{line || (kind === "book" ? "Author unknown" : "")}</span>
        </button>
        <div className="mt-1 flex h-[22px] flex-wrap items-center gap-1.5 overflow-hidden">
          <button onClick={onAbout} className={`${chip} bg-teal-600 py-1 text-white hover:bg-teal-700`}>About</button>
          {links.map((l) => (
            <a
              key={l.url}
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`${chip} bg-teal-50 py-1 text-teal-700 hover:bg-teal-100 dark:bg-teal-950 dark:text-teal-300`}
              title={l.url}
            >
              {l.label}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Books show their author, movies and shows their year; null when it isn't one. */
function mediaLine(notes: string): string | null {
  const head = splitMediaNotes(notes).head;
  if (!head) return null;
  return head.kind === "book" ? (head.creator ? `by ${head.creator}` : "") : head.year ? String(head.year) : "";
}

function Meta({ r, kind, cat, rowCat, catName, overdue }: { r: ReminderDTO; kind?: string; cat: CategoryDTO | null; rowCat?: CategoryDTO | null; catName: string; overdue: boolean }) {
  if (!r.dueAt && !r.expiresOn && !cat && !r.nag && !r.alarm && !r.place && !r.spot && !r.url && !r.cuisine && !r.focused && r.source !== "email" && !r.notes) return null;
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
      {r.focused && !r.completedAt && <span className="text-amber-500" title="Focus task">★ focus</span>}
      {r.place && (
        <span title={r.place.address}>📍 {r.place.on === "arrive" ? "Arriving at" : "Leaving"} {r.place.name}</span>
      )}
      {r.cuisine && isRestaurants(cat ?? rowCat) && <span className="font-medium text-neutral-600 dark:text-neutral-300">{r.cuisine}</span>}
      {r.spot && (
        <a href={directionsUrl(r)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="font-medium text-teal-700 hover:underline dark:text-teal-300" title={r.spot.address}>
          📍 Directions
        </a>
      )}
      {rowLinks(r, kind).map((l) => (
        <a
          key={l.url}
          href={l.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="rounded-full bg-teal-50 px-2 py-px font-medium text-teal-700 hover:underline dark:bg-teal-950 dark:text-teal-300"
          title={l.url}
        >
          {l.label === "Recipe" ? "🔗 " : l.label === "Website" ? "🌐 " : ""}{l.label}
        </a>
      ))}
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
        <span className="inline-flex items-center gap-0.5 text-amber-600" title={`Nudges every ${nudgeLabel(r.nagMinutes)}`}>
          <BellIcon /> nudge
        </span>
      )}
      {r.source === "email" && <MailIcon className="text-neutral-400" />}
      {cat && (
        <span className="inline-flex items-center gap-1">
          <CatIcon c={cat} size={6} />
          {catName}
        </span>
      )}
      {mediaLine(r.notes) !== null ? (
        mediaLine(r.notes) && <span className="font-medium text-neutral-600 dark:text-neutral-300">{mediaLine(r.notes)}</span>
      ) : (
        notesPreview(r.notes) && <span className="max-w-[16rem] truncate text-neutral-400">{notesPreview(r.notes)}</span>
      )}
    </div>
  );
}

/** The cover, and "Find the right match": search the title again and pick. */
function MatchBlock({ r, kind, creator, rest, onPatch }: { r: ReminderDTO; kind: Kind; creator: string; rest: string; onPatch: (p: Patch) => void }) {
  const allDayTime = useAllDayTime();
  const [searching, setSearching] = useState(false);
  const [title, setTitle] = useState(r.title);
  const [who, setWho] = useState(creator);
  const [picked, setPicked] = useState<Suggestion | null>(null);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const use = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      const done = await api.completeMedia(toPick(picked));
      onPatch({
        title: done.media.title,
        notes: rest.trim() ? `${done.notes}\n\n${rest.trim()}` : done.notes,
        cover: done.media.cover,
        url: done.media.links[0]?.url ?? null,
        // Not out yet: remind on the day it comes out (unless it has a date already).
        ...(done.media.release && !r.dueAt && done.media.release > format(new Date(), "yyyy-MM-dd")
          ? { dueAt: fromInputs(done.media.release, allDayTime), allDay: true }
          : {}),
      });
      setSearching(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <div className="flex items-end gap-3">
        <button type="button" onClick={() => setChoosing(true)} aria-label={kind === "book" ? "Choose a cover" : "Choose a poster"} className="shrink-0 rounded-md transition hover:opacity-90">
          <CoverSlot src={r.cover} kind={kind} size="lg" />
        </button>
        <div className="flex flex-col items-start gap-1.5">
          <button
            type="button"
            onClick={() => setChoosing(true)}
            className="rounded-full bg-black/5 px-3 py-1.5 text-sm font-medium hover:bg-black/10 dark:bg-white/10"
          >
            {r.cover ? "Change" : "Choose"} {kind === "book" ? "cover" : kind === "music" ? "album cover" : "poster"}
          </button>
          <button
            type="button"
            onClick={() => setSearching((v) => !v)}
            className="rounded-full bg-black/5 px-3 py-1.5 text-sm font-medium hover:bg-black/10 dark:bg-white/10"
          >
            {searching ? "Cancel" : "Find the right match"}
          </button>
        </div>
      </div>
      {choosing && (
        <CoverPicker title={r.title} creator={creator || null} kind={kind} current={r.cover} onPick={(cover) => onPatch({ cover })} onClose={() => setChoosing(false)} />
      )}
      {searching && (
        <div className="space-y-2 rounded-2xl bg-neutral-50 p-2 dark:bg-white/5">
          <MediaSearch kind={kind} title={title} creator={who} onTitle={setTitle} onCreator={setWho} picked={picked} onPick={setPicked} autoFocus />
          <button
            type="button"
            onClick={use}
            disabled={!picked || busy}
            className="w-full rounded-xl bg-teal-600 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {busy ? "Saving…" : "Use this match"}
          </button>
        </div>
      )}
    </div>
  );
}

/** "in 12 min" for timed reminders due within the hour. */
function soonLabel(r: ReminderDTO): string | null {
  if (!r.dueAt || r.allDay || r.completedAt) return null;
  const min = Math.ceil((+new Date(r.dueAt) - Date.now()) / 60_000);
  return min > 0 && min <= 60 ? `in ${min} min` : null;
}



function Editor(props: Props) {
  const { r, categories, onPatch, onDelete, onPhotosChange } = props;
  const category = categories.find((c) => c.id === r.categoryId);
  // Books, movies and shows: the details line and links at the top of the
  // notes get their own boxes (Author / Director); the notes box keeps the rest.
  const media = splitMediaNotes(r.notes);
  const mediaKind = media.head?.kind ?? mediaKindOf(category);
  const [title, setTitle] = useState(r.title);
  const [notes, setNotes] = useState(mediaKind ? media.rest : r.notes);
  const [creator, setCreator] = useState(media.head?.creator ?? "");
  const [year, setYear] = useState(media.head?.year ? String(media.head.year) : "");
  // Changed from elsewhere (a book match filled them in): show the new text.
  const [seen, setSeen] = useState({ title: r.title, notes: r.notes });
  if (seen.title !== r.title || seen.notes !== r.notes) {
    setSeen({ title: r.title, notes: r.notes });
    if (seen.title !== r.title) setTitle(r.title);
    if (seen.notes !== r.notes) {
      // Only replace what actually changed, so a save of one box (which
      // refreshes the links) doesn't wipe what's being typed in another.
      const was = splitMediaNotes(seen.notes);
      if (!mediaKind) setNotes(r.notes);
      else if (was.rest !== media.rest) setNotes(media.rest);
      if ((was.head?.creator ?? "") !== (media.head?.creator ?? "")) setCreator(media.head?.creator ?? "");
      if ((was.head?.year ?? null) !== (media.head?.year ?? null)) setYear(media.head?.year ? String(media.head.year) : "");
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
    onPatch({ notes: joinMediaNotes({ ...headFor(creator, r.title), year: Number(year) || null }, notes) });
  };
  const saveYear = () => {
    const y = Number(year) || null;
    if (y === (media.head?.year ?? null)) return;
    onPatch({ notes: joinMediaNotes({ ...headFor(creator, r.title), year: y }, notes) });
  };
  const saveNotes = () => {
    const full = mediaKind ? joinMediaNotes(media.head, notes) : notes;
    if (full !== r.notes) onPatch({ notes: full });
  };

  const field = "rounded-lg border border-black/10 bg-transparent px-2 py-1.5 text-sm dark:border-white/15";
  const kind = category?.kind ?? "normal";

  return (
    <div className="space-y-3 p-4">
      {mediaKind && <MatchBlock r={r} kind={mediaKind} creator={creator} rest={notes} onPatch={onPatch} />}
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
      {mediaKind && <span className="-mb-1.5 block px-1 text-xs font-medium text-neutral-500">{CREATOR_LABEL[mediaKind]}{mediaKind !== "music" ? " and year" : ""}</span>}
      {mediaKind && (
        <div className="flex gap-2">
          <input
            value={creator}
            onChange={(e) => setCreator(e.target.value)}
            onBlur={saveCreator}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            className={`${field} min-w-0 flex-1`}
            aria-label={CREATOR_LABEL[mediaKind]}
            placeholder={CREATOR_LABEL[mediaKind]}
          />
          {mediaKind !== "music" && (
            <input
              value={year}
              onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
              onBlur={saveYear}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              className={`${field} w-[4.75rem]`}
              aria-label="Year"
              placeholder="Year"
              inputMode="numeric"
            />
          )}
        </div>
      )}
      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={saveNotes}
        placeholder="Notes"
        rows={notes.includes("\n") ? 3 : 2}
        className={`${field} w-full resize-y`}
      />

      <Steps {...props} />

      <PhotoPanel r={r} onPatch={onPatch} onPhotosChange={onPhotosChange} findMatches={kind !== "kitchen"} />

      {kind === "kitchen" && <KitchenFields r={r} onPatch={onPatch} field={field} />}
      {kind === "recipes" && props.onAddToGroceries && (
        <RecipeGroceries
          // Ingredients typed in the notes, and ones read from the recipe's page (its items that aren't steps).
          lines={[...ingredientLines(notes), ...(props.steps ?? []).map((s) => s.title).filter((t) => !isStepTitle(t))]}
          onAdd={props.onAddToGroceries}
        />
      )}
      {(kind === "places" || r.spot) && <SpotField r={r} onPatch={onPatch} field={field} near={null} showCuisine={isRestaurants(category)} />}
      {kind !== "places" && !r.spot && (kind === "recipes" || r.url) && (
        <LinkField
          r={r}
          onPatch={onPatch}
          field={field}
          label={kind === "recipes" ? "Recipe link" : "Website"}
          onImport={kind === "recipes" ? props.onImportRecipe : undefined}
          imported={(props.steps ?? []).length > 0}
        />
      )}

      <WhenSection r={r} onPatch={onPatch} field={field} />

      {r.place ? (
        <div className="flex items-center gap-2 text-sm">
          <span>
            📍 {r.place.on === "arrive" ? "When I arrive at" : "When I leave"} <b>{r.place.name}</b>
            <span className="text-neutral-500"> · reminds you on your iPhone</span>
          </span>
          <button type="button" onClick={() => onPatch({ place: null })} className="text-xs text-red-600 underline">
            Remove
          </button>
        </div>
      ) : (
        <p className="text-xs text-neutral-500">📍 To be reminded at a place, open this reminder in the iPhone app.</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onPatch({ focused: !r.focused })}
          aria-pressed={r.focused}
          className={`${field} ${r.focused ? "border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-500/10" : ""}`}
        >
          {r.focused ? "★ Focus task" : "☆ Mark as focus"}
        </button>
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
      </div>
    </div>
  );
}


/** Subtasks: a checklist of steps inside the reminder. */
function Steps({ steps = [], onAddStep, onPatchStep, onDeleteStep }: Props) {
  const [text, setText] = useState("");
  if (!onAddStep) return null;
  return (
    <div className="rounded-xl border border-black/10 p-2 dark:border-white/15">
      <div className="px-1 pb-1 text-xs font-semibold uppercase tracking-wide text-neutral-400">Steps</div>
      {steps.map((s) => (
        <div key={s.id} className="group flex items-center gap-2 px-1 py-1">
          <input
            type="checkbox"
            checked={!!s.completedAt}
            onChange={() => onPatchStep?.(s.id, { completed: !s.completedAt })}
            aria-label={`Mark ${s.title} done`}
            className="h-4 w-4 accent-teal-600"
          />
          <span className={`flex-1 text-sm ${s.completedAt ? "text-neutral-400 line-through" : ""}`}>{s.title}</span>
          <button onClick={() => onDeleteStep?.(s.id)} aria-label={`Delete ${s.title}`} className="text-xs text-neutral-400 opacity-0 hover:text-red-600 group-hover:opacity-100">✕</button>
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) onAddStep(text.trim());
          setText("");
        }}
        className="flex items-center gap-2 px-1 pt-1"
      >
        <span className="text-teal-600">+</span>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a step"
          aria-label="Add a step"
          className="min-w-0 flex-1 bg-transparent text-[16px] focus:outline-none md:text-sm"
        />
      </form>
    </div>
  );
}

/** A reminder's own web link, e.g. where a recipe came from. */
function LinkField({
  r,
  onPatch,
  field,
  label,
  onImport,
  imported,
}: {
  r: ReminderDTO;
  onPatch: (p: Patch) => void;
  field: string;
  label: string;
  onImport?: (url?: string) => Promise<void>;
  imported?: boolean;
}) {
  const [url, setUrl] = useState(r.url ?? "");
  const [importing, setImporting] = useState(false);
  const runImport = async (link?: string) => {
    if (!onImport || importing) return;
    setImporting(true);
    await onImport(link).finally(() => setImporting(false));
  };
  const [seen, setSeen] = useState(r.url);
  if (seen !== r.url) {
    setSeen(r.url);
    setUrl(r.url ?? "");
  }
  const save = () => {
    const v = url.trim();
    const full = v && !/^https?:\/\//.test(v) ? `https://${v}` : v;
    if (full !== url) setUrl(full);
    if ((full || null) !== r.url) {
      onPatch({ url: full || null });
      // A recipe's new link: bring its ingredients and steps in.
      if (full && onImport && !imported) void runImport(full);
    }
  };
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs font-medium text-neutral-500">{label}</span>
      <div className="flex gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          placeholder="Paste a link from any website"
          inputMode="url"
          className={`${field} min-w-0 flex-1`}
        />
        {r.url && (
          <a href={r.url} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-teal-50 px-2.5 py-1.5 font-medium text-teal-700 dark:bg-teal-950 dark:text-teal-300">
            Open ↗
          </a>
        )}
      </div>
      {onImport && r.url && (
        <button
          type="button"
          onClick={() => runImport()}
          disabled={importing}
          className="mt-1.5 rounded-lg bg-black/5 px-2.5 py-1 text-xs font-semibold hover:bg-black/10 disabled:opacity-50 dark:bg-white/10"
        >
          {importing ? "Reading the recipe…" : imported ? "↻ Read the recipe again" : "⤓ Get ingredients & steps from the link"}
        </button>
      )}
    </label>
  );
}

/** Recipes: tick the ingredients you need and add them to Groceries. */
function RecipeGroceries({ lines: all, onAdd }: { lines: string[]; onAdd: (items: string[]) => Promise<void> }) {
  const lines = [...new Set(all)];
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  if (!lines.length)
    return <p className="rounded-lg bg-black/5 px-3 py-2 text-xs text-neutral-500 dark:bg-white/5">Paste the recipe’s link below to bring in its ingredients and steps, or put the ingredients in the notes, one per line.</p>;
  const picked = lines.filter((l) => !off.has(l));
  return (
    <div className="rounded-xl bg-black/[0.03] p-3 text-sm dark:bg-white/5">
      <div className="mb-1.5 text-xs font-bold uppercase tracking-wide text-neutral-500">Ingredients</div>
      <ul className="space-y-1">
        {lines.map((l) => (
          <li key={l}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="h-4 w-4 accent-teal-600"
                checked={!off.has(l)}
                onChange={() => setOff((s) => { const n = new Set(s); if (n.has(l)) n.delete(l); else n.add(l); return n; })}
              />
              {l}
            </label>
          </li>
        ))}
      </ul>
      <button
        disabled={!picked.length || busy}
        onClick={async () => {
          setBusy(true);
          await onAdd(picked).finally(() => setBusy(false));
        }}
        className="mt-2 rounded-lg bg-teal-600 px-3 py-1.5 font-medium text-white disabled:opacity-50"
      >
        {busy ? "Adding…" : `Add ${picked.length} to Groceries`}
      </button>
    </div>
  );
}
