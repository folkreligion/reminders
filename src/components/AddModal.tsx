"use client";
import { useMemo, useState } from "react";
import { format } from "date-fns";
import { parseReminder } from "@/lib/parse";
import type { CategoryDTO } from "@/lib/types";
import type { Patch } from "./api";
import { TwoLevelChips } from "./CategoryChooser";
import { fromInputs, TIME_PICKS } from "./format";
import { Modal } from "./Modal";
import { useAllDayTime, usePrefs } from "./prefs";
import { NUDGE_CHOICES, nudgeLabel } from "./WhenSection";

/** Where a new reminder starts: its list, and anything that list implies. */
export type AddTarget = { categoryId: string | null; focused?: boolean; alarm?: boolean; day?: string; text?: string };
export type CreateFn = (text: string, categoryId: string | null, opts: { day?: string; patch?: Patch; creator?: string; parentId?: string }) => Promise<unknown>;

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The full "new reminder" form: date, time, alarm, nudge, list and focus up front. */
export function AddModal({ target, categories, onClose, onCreate }: { target: AddTarget; categories: CategoryDTO[]; onClose: () => void; onCreate: CreateFn }) {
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

  const summary = when.date
    ? `${format(new Date(fromInputs(when.date, when.allDay ? allDayTime : when.time || allDayTime)!), "EEEE, MMMM d")}${when.allDay ? " · all day" : ` at ${format(new Date(fromInputs(when.date, when.time)!), "h:mm a")}`}`
    : "No date";

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setErr("");
    const patch: Patch = {};
    if (manual) {
      patch.dueAt = manual.date ? fromInputs(manual.date, manual.allDay ? allDayTime : manual.time || allDayTime) : null;
      patch.allDay = manual.allDay || !manual.time;
    }
    if (alarm !== null && alarm !== !!parsed?.alarm) patch.alarm = alarm;
    if (nag) Object.assign(patch, { nag: true, nagMinutes });
    else if (nagPick === false) patch.nag = false;
    if (focused) patch.focused = true;
    try {
      // A day list's date applies only when nothing else was typed or picked.
      const day = !manual && !parsed?.dueAt ? target.day : undefined;
      await onCreate(text.trim(), categoryId, { day, patch });
      onClose();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  const field = "rounded-xl border border-black/10 bg-white px-3 py-2 text-[16px] md:text-sm dark:border-white/15 dark:bg-white/5";
  const card = "space-y-2.5 rounded-2xl bg-white p-3 ring-1 ring-black/5 dark:bg-white/5 dark:ring-white/10";
  const label = "text-[11px] font-semibold uppercase tracking-wide text-neutral-400";

  return (
    <Modal
      title="New reminder"
      onClose={onClose}
      actions={
        <button
          onClick={() => submit()}
          disabled={!text.trim() || busy}
          className="rounded-full bg-teal-600 px-4 py-1 text-sm font-semibold text-white disabled:opacity-40"
        >
          {busy ? "Adding…" : "Add"}
        </button>
      }
    >
      <form onSubmit={submit} className="space-y-3 p-4">
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Call mom tomorrow 6pm"
          aria-label="Reminder"
          className={`${field} w-full text-[17px] font-medium md:text-base`}
        />
        {parsed?.dueAt && !manual && (
          <p className="-mt-1 px-1 text-xs font-medium text-teal-700 dark:text-teal-400">
            ✓ Found a date: {format(parsed.dueAt, parsed.allDay ? "EEE, MMM d" : "EEE, MMM d 'at' h:mm a")}
            {parsed.title !== text.trim() && <> · saves as “{parsed.title}”</>}
          </p>
        )}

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
          <Switch on={alarmOn} onClick={() => setAlarm(!alarmOn)} title="⏰ Alarm" hint="Rings until you stop it (iPhone app, or this page while open)" />
          <Switch on={nag} onClick={() => setNag(!nag)} title="🔔 Nudge until done" hint="Keeps reminding you until it's checked off" />
          {nag && (
            <select value={nagMinutes} onChange={(e) => setNagMinutes(Number(e.target.value))} className={`${field} w-full`} aria-label="Nudge every">
              {NUDGE_CHOICES.map((m) => (
                <option key={m} value={m}>Every {nudgeLabel(m)}</option>
              ))}
            </select>
          )}
          <div className="flex items-start gap-2 text-sm">
            <span>📍</span>
            <span className="text-neutral-500">Location reminders (“when I arrive at…”) are set in the iPhone app.</span>
          </div>
        </div>

        <div className={card}>
          <span className={label}>List</span>
          <TwoLevelChips categories={categories} value={categoryId} onChange={setCategoryId} />
          {parsed?.categoryTag && <p className="text-xs text-neutral-500">Goes to #{parsed.categoryTag}, as typed.</p>}
          <Switch on={focused} onClick={() => setFocused(!focused)} title="★ Focus task" hint="Shows in Focus on the home page" />
        </div>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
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
export function InlineAdd({ target, onCreate, onMore, placeholder = "Add a reminder" }: { target: AddTarget; onCreate: CreateFn; onMore: (t: AddTarget) => void; placeholder?: string }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const patch: Patch = {};
  if (target.focused) patch.focused = true;
  if (target.alarm) patch.alarm = true;
  return (
    <form
      className="flex items-center gap-2 px-2 py-1.5"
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
      <span className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-md border-2 border-dashed border-teal-500/60 text-sm font-bold leading-none text-teal-600">+</span>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="min-w-0 flex-1 bg-transparent py-1 text-[16px] placeholder:text-neutral-400 focus:outline-none md:text-[15px]"
      />
      <button
        type="button"
        onClick={() => {
          onMore({ ...target, text });
          setText("");
        }}
        aria-label="More options"
        title="Date, time, alarm…"
        className="rounded-lg p-1.5 text-neutral-400 hover:bg-black/5 hover:text-teal-600 dark:hover:bg-white/10"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></svg>
      </button>
    </form>
  );
}
