"use client";
import { useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { parseReminder } from "@/lib/parse";
import type { CategoryDTO } from "@/lib/types";
import { toPick, type MediaPick, type Patch } from "./api";
import { KIND_NOUN, MediaSearch } from "./MediaPicker";
import type { Kind, Suggestion } from "@/lib/lookup";
import { ListMenu } from "./CategoryChooser";
import { CameraIcon } from "./Icons";
import { mediaKindOf } from "@/lib/lookup";
import { fromInputs, TIME_PICKS } from "./format";
import { Modal } from "./Modal";
import { useAllDayTime, usePrefs } from "./prefs";
import { CUISINES, findSpots, type FoundSpot } from "./Places";
import { isRestaurants } from "@/lib/restaurants";
import type { Spot } from "@/lib/types";
import { NUDGE_CHOICES, nudgeLabel } from "./WhenSection";

/** Where a new reminder starts: its list, and anything that list implies. */
export type AddTarget = { categoryId: string | null; focused?: boolean; alarm?: boolean; day?: string; text?: string };
export type CreateFn = (
  text: string,
  categoryId: string | null,
  opts: { day?: string; patch?: Patch; creator?: string; year?: number; parentId?: string; media?: MediaPick; exact?: boolean },
) => Promise<unknown>;
/** A pasted web link: looked up and filed like something shared from another app. */
export type ShareFn = (url: string, categoryId: string | null) => Promise<unknown>;
const isLink = (t: string) => /^https?:\/\/\S+$/i.test(t.trim());

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export type AddPhotoFn = (file: File, text: string, categoryId: string | null, status: (s: string) => void) => Promise<void>;

/**
 * The + button's "new reminder" box: what to add, which list (dropdown), a
 * photo or screenshot, then date, time, alarm, nudge and focus.
 */
export function AddModal({
  target,
  categories,
  onClose,
  onCreate,
  onAddPhoto,
  onShare,
}: {
  target: AddTarget;
  categories: CategoryDTO[];
  onClose: () => void;
  onCreate: CreateFn;
  onAddPhoto: AddPhotoFn;
  onShare?: ShareFn;
}) {
  const allDayTime = useAllDayTime();
  const prefs = usePrefs();
  const [text, setText] = useState(target.text ?? "");
  // null = follow what's typed ("lunch friday 1pm"); set once the fields are changed by hand.
  const [manual, setManual] = useState<{ date: string; time: string; allDay: boolean } | null>(null);
  const [alarm, setAlarm] = useState<boolean | null>(target.alarm ?? null);
  // null = follow Settings ("nudge everything with a time"); set once switched by hand.
  const [nagPick, setNag] = useState<boolean | null>(null);
  const [nagMinutes, setNagMinutes] = useState(prefs.nudgeMinutes ?? 60);
  const [categoryId, setCategoryId] = useState(target.categoryId);
  const [focused, setFocused] = useState(!!target.focused);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [creator, setCreator] = useState("");
  const [year, setYear] = useState("");
  const [photoStatus, setPhotoStatus] = useState("");
  // Books, movies, TV: a box for the author or director.
  const mediaKind: Kind | null = mediaKindOf(categories.find((c) => c.id === categoryId));
  const creatorLabel = mediaKind ? "x" : null;
  // Media sections: search the title and pick the right match.
  const [picked, setPicked] = useState<Suggestion | null>(null);
  const [searched, setSearched] = useState(false);
  const cat = categories.find((c) => c.id === categoryId) ?? null;
  const catKind = cat?.kind;
  // Places to Go (or one of its sections): "Where would you like to go?"
  const placesRoot = cat ? (cat.kind === "places" ? cat : categories.find((c) => c.id === cat.parentId && c.kind === "places") ?? null) : null;
  const food = isRestaurants(cat);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [found, setFound] = useState<FoundSpot[] | null>(null);
  const [finding, setFinding] = useState(false);
  const [url, setUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [cuisine, setCuisine] = useState("");
  // Date and time stay folded away until asked for (or typed: "lunch friday 1pm").
  const [whenOpen, setWhenOpen] = useState(!!target.day || !!target.alarm);
  const familyOf = (() => {
    const c = categories.find((x) => x.id === target.categoryId);
    return c ? (c.parentId ?? c.id) : null;
  })();

  async function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length || busy) return;
    setBusy(true);
    try {
      // Typed text (e.g. "#movies") applies to every photo picked.
      for (const f of files) await onAddPhoto(f, text.trim(), categoryId, setPhotoStatus);
      onClose();
    } catch {
      setBusy(false);
      setPhotoStatus("");
    }
  }

  const parsed = useMemo(() => {
    try {
      return text.trim() ? parseReminder(text, { timezone: tz(), allDayTime }) : null;
    } catch {
      return null;
    }
  }, [text, allDayTime]);

  const detected = parsed?.dueAt
    ? { date: format(parsed.dueAt, "yyyy-MM-dd"), time: parsed.allDay ? "" : format(parsed.dueAt, "HH:mm"), allDay: parsed.allDay }
    : target.day
      ? { date: target.day, time: "", allDay: true }
      : { date: "", time: "", allDay: true };
  const when = manual ?? detected;
  const alarmOn = alarm ?? !!parsed?.alarm;
  const edit = (p: Partial<typeof when>) => setManual({ ...when, ...p });
  const nag = nagPick ?? (!!prefs.autoNudge && !!when.date);
  /** Quick time picks: "in 1 hour" moves the date too; a clock time is today, or tomorrow once it's passed. */
  const pickTime = (hhmm: string | "hour") => {
    const now = new Date();
    if (hhmm === "hour") {
      const t = new Date(now.getTime() + 3_600_000);
      return setManual({ date: format(t, "yyyy-MM-dd"), time: format(t, "HH:mm"), allDay: false });
    }
    const [h, m] = hhmm.split(":").map(Number);
    let date = when.date;
    if (!date) {
      const t = new Date(now);
      t.setHours(h, m, 0, 0);
      date = format(t <= now ? new Date(t.getTime() + 86_400_000) : t, "yyyy-MM-dd");
    }
    setManual({ date, time: hhmm, allDay: false });
  };

  const showWhen = whenOpen || !!parsed?.dueAt || !!manual?.date;

  async function findPlace() {
    const q = text.trim();
    if (!q || finding) return;
    setFinding(true);
    setFound(await findSpots(q).catch(() => []));
    setFinding(false);
  }
  function pickPlace(f: FoundSpot) {
    setSpot(f.spot);
    setText(f.spot.name);
    if (f.website && !url) setUrl(f.website);
    if (f.cuisine && !cuisine) setCuisine(f.cuisine);
    setFound(null);
  }

  const summary = when.date
    ? `${format(new Date(fromInputs(when.date, when.allDay ? allDayTime : when.time || allDayTime)!), "EEEE, MMMM d")}${when.allDay ? " · all day" : ` at ${format(new Date(fromInputs(when.date, when.time)!), "h:mm a")}`}`
    : "No date";

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setErr("");
    // A pasted link: read the page and file it (a book, a movie, a product, a website…).
    if (onShare && isLink(text) && catKind !== "recipes" && !placesRoot) {
      try {
        await onShare(text.trim(), categoryId);
        return onClose();
      } catch (e) {
        setErr((e as Error).message);
        return setBusy(false);
      }
    }
    if (mediaKind) {
      try {
        const y = Number(year) || undefined;
        await onCreate(picked?.title ?? text.trim(), categoryId, picked ? { media: toPick({ ...picked, year: y ?? picked.year }) } : { creator: creator.trim() || undefined, year: y, exact: searched });
        return onClose();
      } catch (e) {
        setErr((e as Error).message);
        return setBusy(false);
      }
    }
    const patch: Patch = {};
    if (manual) {
      patch.dueAt = manual.date ? fromInputs(manual.date, manual.allDay ? allDayTime : manual.time || allDayTime) : null;
      patch.allDay = manual.allDay || !manual.time;
    }
    if (alarm !== null && alarm !== !!parsed?.alarm) patch.alarm = alarm;
    if (nag) Object.assign(patch, { nag: true, nagMinutes });
    else if (nagPick === false) patch.nag = false;
    if (focused) patch.focused = true;
    if (placesRoot) {
      if (spot) patch.spot = spot;
      const u = url.trim();
      if (u) patch.url = /^https?:\/\//.test(u) ? u : `https://${u}`;
      if (food && cuisine.trim()) patch.cuisine = cuisine.trim();
      if (notes.trim()) patch.notes = notes.trim();
    }
    try {
      // A day list's date applies only when nothing else was typed or picked.
      const day = !manual && !parsed?.dueAt ? target.day : undefined;
      await onCreate(text.trim(), categoryId, { day, patch, ...(creatorLabel && creator.trim() ? { creator: creator.trim() } : {}) });
      onClose();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  const field = "rounded-xl border border-black/10 bg-white px-3 py-2 text-[16px] md:text-sm dark:border-white/15 dark:bg-white/5";
  const card = "space-y-2.5 rounded-2xl bg-white p-3 ring-1 ring-black/5 dark:bg-white/5 dark:ring-white/10";
  const label = "text-[11px] font-semibold uppercase tracking-wide text-neutral-400";

  const whenCard = (
    <>
          <div className={card}>
            <div className="flex items-center justify-between">
              <span className={label}>When</span>
              <span className="text-xs text-neutral-500">{summary}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input type="date" value={when.date} onChange={(e) => edit({ date: e.target.value })} className={field} aria-label="Date" />
              <input
                type="time"
                value={when.allDay ? "" : when.time}
                disabled={!when.date}
                onChange={(e) => edit({ time: e.target.value, allDay: !e.target.value })}
                className={`${field} disabled:opacity-40`}
                aria-label="Time"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <label className={`mr-1 flex items-center gap-1.5 text-sm ${when.date ? "" : "opacity-40"}`}>
                <input type="checkbox" checked={!!when.date && when.allDay} disabled={!when.date} onChange={(e) => edit({ allDay: e.target.checked })} />
                All day
              </label>
              {[
                ["Today", 0],
                ["Tomorrow", 1],
                ["Next week", 7],
              ].map(([l, n]) => (
                <Chip key={l as string} onClick={() => edit({ date: format(new Date(Date.now() + (n as number) * 86_400_000), "yyyy-MM-dd") })}>{l}</Chip>
              ))}
              {when.date && <Chip onClick={() => setManual({ date: "", time: "", allDay: true })}>Clear</Chip>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-0.5 text-xs text-neutral-500">Time:</span>
              {TIME_PICKS.map(([l, t]) => (
                <Chip key={l} on={!when.allDay && when.time === t} onClick={() => pickTime(t)}>{l}</Chip>
              ))}
            </div>
          </div>

          <div className={card}>
            <Switch on={alarmOn} onClick={() => setAlarm(!alarmOn)} title="Alarm" hint="Rings until you stop it (iPhone app, or this page while open)" />
            <Switch on={nag} onClick={() => setNag(!nag)} title="Nudge until done" hint="Keeps reminding you until it's checked off" />
            {nag && (
              <select value={nagMinutes} onChange={(e) => setNagMinutes(Number(e.target.value))} className={`${field} w-full`} aria-label="Nudge every">
                {NUDGE_CHOICES.map((m) => (
                  <option key={m} value={m}>Every {nudgeLabel(m)}</option>
                ))}
              </select>
            )}
            {!placesRoot && <p className="text-xs text-neutral-500">Location reminders (“when I arrive at…”) are set in the iPhone app.</p>}
          </div>
    </>
  );

  return (
    <Modal
      title={mediaKind ? `New ${KIND_NOUN[mediaKind]}` : placesRoot ? "New place" : "New reminder"}
      onClose={onClose}
      actions={
        <button
          onClick={() => submit()}
          disabled={!text.trim() || busy}
          className="rounded-full bg-teal-600 px-4 py-1 text-sm font-semibold text-white disabled:opacity-40"
        >
          {busy ? "Adding…" : mediaKind && picked ? "Add this one" : mediaKind && searched ? "Add as typed" : "Add"}
        </button>
      }
    >
      <form onSubmit={submit} className="space-y-3 p-4">
        {mediaKind && (
          <div className="flex items-center justify-between gap-2">
            <ListMenu categories={categories} value={categoryId} onChange={setCategoryId} familyOf={familyOf} />
            <PhotoButton busy={busy} onChange={pickPhoto} />
          </div>
        )}
        {mediaKind && (
          <MediaSearch
            kind={mediaKind}
            title={text}
            creator={creator}
            onTitle={(t) => {
              setText(t);
              setPicked(null);
            }}
            onCreator={setCreator}
            year={year}
            onYear={setYear}
            picked={picked}
            onPick={setPicked}
            onSearched={() => setSearched(true)}
            autoFocus
          />
        )}
        {mediaKind && photoStatus && <p className="px-1 text-xs text-neutral-500" role="status">{photoStatus}</p>}
        {mediaKind && err && <p className="text-sm text-red-600">{err}</p>}
        {!mediaKind && placesRoot && (<>
        <p className="px-1 text-lg font-bold">Where would you like to go?</p>
        <div className="flex items-center gap-1.5 rounded-2xl border border-black/10 bg-white py-1 pl-3 pr-1.5 shadow-sm focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500/20 dark:border-white/15 dark:bg-white/5">
          <input
            autoFocus
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setSpot(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !spot) {
                e.preventDefault();
                findPlace();
              }
            }}
            placeholder="A place, e.g. Blue Bottle Coffee Oakland"
            aria-label="Place"
            enterKeyHint="search"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent py-1.5 text-[17px] font-medium outline-none placeholder:font-normal placeholder:text-neutral-400 md:text-base"
          />
          <ListMenu categories={categories} value={categoryId} onChange={setCategoryId} familyOf={placesRoot.id} />
        </div>
        {spot ? (
          <div className="flex items-start gap-2 rounded-2xl bg-teal-50 px-3 py-2 text-sm dark:bg-teal-950/50">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{spot.name}</span>
              {spot.address && <span className="block text-xs text-neutral-500">{spot.address}</span>}
            </span>
            <button type="button" onClick={() => setSpot(null)} className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300">Change</button>
          </div>
        ) : (
          <button type="button" onClick={findPlace} disabled={!text.trim() || finding} className="w-full rounded-xl bg-teal-600 py-2 text-sm font-semibold text-white disabled:opacity-40">
            {finding ? "Searching the map…" : "Find it on the map"}
          </button>
        )}
        {found && !spot && (
          <ul className="divide-y divide-black/5 overflow-hidden rounded-2xl bg-white ring-1 ring-black/5 dark:divide-white/10 dark:bg-white/5 dark:ring-white/10">
            {found.length === 0 && <li className="px-3 py-2 text-xs text-neutral-500">Nothing found. Try adding the city, or just add it as typed.</li>}
            {found.map((f, i) => (
              <li key={i}>
                <button type="button" onClick={() => pickPlace(f)} className="w-full px-3 py-2 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5">
                  <span className="block font-medium">{f.spot.name}</span>
                  {f.spot.address && <span className="block truncate text-xs text-neutral-500">{f.spot.address}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className={card}>
          {food && (
            <label className="block">
              <span className={label}>Cuisine</span>
              <input value={cuisine} onChange={(e) => setCuisine(e.target.value)} list="add-cuisines" placeholder="e.g. Thai" className={`${field} mt-1 w-full`} />
              <datalist id="add-cuisines">{CUISINES.map((c) => <option key={c} value={c} />)}</datalist>
            </label>
          )}
          <label className="block">
            <span className={label}>Website</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" inputMode="url" className={`${field} mt-1 w-full`} />
          </label>
          <label className="block">
            <span className={label}>Notes</span>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="What to get, who recommended it…" className={`${field} mt-1 w-full resize-y`} />
          </label>
        </div>
        <Switch on={showWhen} onClick={() => { if (showWhen) setManual({ date: "", time: "", allDay: true }); setWhenOpen(!showWhen); }} title="Date and time" hint={showWhen ? summary : "Plan a day to go"} />
        {showWhen && whenCard}
        {err && <p className="text-sm text-red-600">{err}</p>}
        </>)}
        {!mediaKind && !placesRoot && (<>
        <div className="flex items-center gap-1.5 rounded-2xl border border-black/10 bg-white py-1 pl-3 pr-1.5 shadow-sm focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500/20 dark:border-white/15 dark:bg-white/5">
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={creatorLabel ? "Title" : "Call mom tomorrow 6pm"}
            aria-label="Reminder"
            enterKeyHint="done"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent py-1.5 text-[17px] font-medium outline-none placeholder:font-normal placeholder:text-neutral-400 md:text-base"
          />
          <ListMenu categories={categories} value={categoryId} onChange={setCategoryId} familyOf={familyOf} />
          <PhotoButton busy={busy} onChange={pickPhoto} />
        </div>
        {photoStatus && <p className="-mt-1 px-1 text-xs text-neutral-500" role="status">{photoStatus}</p>}
        {isLink(text) && catKind !== "recipes" && (
          <p className="-mt-1 px-1 text-xs font-medium text-teal-700 dark:text-teal-400">A link: it’ll be read and filed (book, movie, album, something to buy, or a website).</p>
        )}
        {parsed?.dueAt && !manual && (
          <p className="-mt-1 px-1 text-xs font-medium text-teal-700 dark:text-teal-400">
            ✓ Found a date: {format(parsed.dueAt, parsed.allDay ? "EEE, MMM d" : "EEE, MMM d 'at' h:mm a")}
            {parsed.title !== text.trim() && <> · saves as “{parsed.title}”</>}
          </p>
        )}

        <div className={card}>
          <Switch
            on={showWhen}
            onClick={() => {
              if (showWhen) {
                setManual({ date: "", time: "", allDay: true });
                setAlarm(false);
                setNag(false);
              }
              setWhenOpen(!showWhen);
            }}
            title="Date and time"
            hint={showWhen ? summary : "Remind me at a set time"}
          />
        </div>
        {showWhen && whenCard}

        <div className={card}>
          {parsed?.categoryTag && <p className="text-xs text-neutral-500">Goes to #{parsed.categoryTag}, as typed.</p>}
          <Switch on={focused} onClick={() => setFocused(!focused)} title="Focus task" hint="Shows in Focus on the home page" />
        </div>
        {err && <p className="text-sm text-red-600">{err}</p>}
        </>)}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

function PhotoButton({ busy, onChange }: { busy: boolean; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <label
      className={`shrink-0 cursor-pointer rounded-lg p-1.5 text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10 ${busy ? "pointer-events-none opacity-30" : ""}`}
      title="Add from a photo or screenshot"
    >
      <CameraIcon />
      <span className="sr-only">Add from a photo or screenshot</span>
      <input type="file" accept="image/*" multiple className="sr-only" onChange={onChange} disabled={busy} />
    </label>
  );
}

function Chip({ children, onClick, on }: { children: React.ReactNode; onClick: () => void; on?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`rounded-full px-2.5 py-1 text-xs font-medium ${on ? "bg-teal-600 text-white" : "bg-black/5 hover:bg-black/10 dark:bg-white/10"}`}
    >
      {children}
    </button>
  );
}

function Switch({ on, onClick, title, hint }: { on: boolean; onClick: () => void; title: string; hint: string }) {
  return (
    <button type="button" onClick={onClick} role="switch" aria-checked={on} className="flex w-full items-center gap-3 text-left">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-neutral-500">{hint}</span>
      </span>
      <span className={`relative h-6 w-10 shrink-0 rounded-full transition ${on ? "bg-teal-600" : "bg-neutral-300 dark:bg-neutral-600"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

/** "+ Add" row at the bottom of a list; the slider button opens the full form. */
export function InlineAdd({
  target,
  onCreate,
  onMore,
  placeholder = "Add a reminder",
  mediaKind,
}: {
  target: AddTarget;
  onCreate: CreateFn;
  onMore: (t: AddTarget) => void;
  placeholder?: string;
  /** A Books / Movies / Music section: its own add button, which searches the title. */
  mediaKind?: Kind | null;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const patch: Patch = {};
  if (target.focused) patch.focused = true;
  if (target.alarm) patch.alarm = true;
  if (mediaKind)
    return (
      <button
        type="button"
        onClick={() => onMore(target)}
        className="flex w-full items-center gap-2 px-2 py-1 text-left text-sm text-neutral-400 opacity-80 transition hover:text-teal-600 hover:opacity-100"
      >
        <span className="grid h-[20px] w-[20px] shrink-0 place-items-center rounded-md border border-dashed border-neutral-300 leading-none dark:border-neutral-600">+</span>
        Add a {KIND_NOUN[mediaKind]}…
      </button>
    );
  return (
    <form
      ref={form}
      className="group/add flex items-center gap-2 px-2 py-0.5 opacity-70 transition-opacity focus-within:opacity-100 hover:opacity-100"
      onSubmit={async (e) => {
        e.preventDefault();
        const t = text.trim();
        if (!t || busy) return;
        setBusy(true);
        try {
          await onCreate(t, target.categoryId, { day: target.day, patch });
          setText("");
        } catch {
          /* toast already shown */
        } finally {
          setBusy(false);
        }
      }}
    >
      <button
        type="button"
        onClick={() => (text.trim() ? form.current?.requestSubmit() : input.current?.focus())}
        aria-label={text.trim() ? "Add" : placeholder}
        className="grid h-[20px] w-[20px] shrink-0 place-items-center rounded-md border border-dashed border-neutral-300 text-sm leading-none text-neutral-400 hover:border-teal-500 hover:text-teal-600 dark:border-neutral-600"
      >
        +
      </button>
      <input
        ref={input}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="min-w-0 flex-1 bg-transparent py-1 text-[16px] placeholder:text-neutral-400/80 focus:outline-none md:text-sm"
      />
      <button
        type="button"
        onClick={() => {
          onMore({ ...target, text });
          setText("");
        }}
        aria-label="More options"
        title="Date, time, alarm…"
        className="rounded-lg p-1 text-neutral-300 opacity-0 hover:bg-black/5 hover:text-teal-600 group-focus-within/add:opacity-100 group-hover/add:opacity-100 dark:text-neutral-600 dark:hover:bg-white/10"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></svg>
      </button>
    </form>
  );
}
