"use client";
import { useState } from "react";
import { addDays, addHours, format, nextMonday, startOfDay } from "date-fns";
import { describeRecurrence, type Freq } from "@/lib/recurrence";
import { ALERT_PRESETS, describeAlert, MAX_ALERTS, normalizeAlerts } from "@/lib/alerts";
import type { ReminderDTO } from "@/lib/types";
import type { Patch } from "./api";
import { fromInputs, toInputs } from "./format";
import { BellIcon, CalendarIcon, RepeatIcon, SnoozeIcon, TimerIcon } from "./Icons";
import { hasActiveTimer, snoozeOptions, TIMER_PRESETS } from "./snooze";

const REPEAT_OPTIONS: { label: string; value: string }[] = [
  { label: "Doesn't repeat", value: "" },
  { label: "Every day", value: "daily:1" },
  { label: "Every weekday", value: "weekdays:1" },
  { label: "Every week", value: "weekly:1" },
  { label: "Every 2 weeks", value: "weekly:2" },
  { label: "Every month", value: "monthly:1" },
  { label: "Every year", value: "yearly:1" },
];

const at9 = (d: Date) => addHours(startOfDay(d), 9);

/** The date, time, repeat, alerts, timer and snooze controls of a reminder, in labeled groups. */
export function WhenSection({ r, onPatch, field }: { r: ReminderDTO; onPatch: (p: Patch) => void; field: string }) {
  const { date, time } = toInputs(r.dueAt);
  const setDue = (d: Date | null, allDay = r.allDay) => onPatch({ dueAt: d ? d.toISOString() : null, allDay });
  const repeatValue = r.recurrence ? `${r.recurrence.freq}:${r.recurrence.interval}` : "";
  const repeatOptions = REPEAT_OPTIONS.some((o) => o.value === repeatValue)
    ? REPEAT_OPTIONS
    : [...REPEAT_OPTIONS, { label: describeRecurrence(r.recurrence!), value: repeatValue }];

  const due = r.dueAt ? new Date(r.dueAt) : null;
  const summary = due
    ? r.allDay
      ? `${format(due, "EEEE, MMMM d")} · all day`
      : `${format(due, "EEEE, MMMM d")} at ${format(due, "h:mm a")}`
    : "No date set";

  return (
    <div className="space-y-3">
      <Group icon={<CalendarIcon width={14} height={14} />} title="Date & time">
        <p className={`text-sm font-medium ${due ? "" : "text-neutral-400"}`} aria-live="polite">{summary}</p>
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
          <label htmlFor={`date-${r.id}`} className="text-xs font-medium text-neutral-500">Date</label>
          <input
            id={`date-${r.id}`}
            type="date"
            value={date}
            onChange={(e) => onPatch({ dueAt: fromInputs(e.target.value, r.allDay ? "09:00" : time), allDay: r.allDay || !time })}
            className={`${field} w-full`}
            aria-label="Date"
          />
          <label htmlFor={`time-${r.id}`} className="text-xs font-medium text-neutral-500">Time</label>
          <div className="flex items-center gap-2">
            <input
              id={`time-${r.id}`}
              type="time"
              value={r.allDay ? "" : time}
              disabled={!date}
              onChange={(e) => onPatch({ dueAt: fromInputs(date, e.target.value || "09:00"), allDay: !e.target.value })}
              className={`${field} min-w-0 flex-1 disabled:opacity-40`}
              aria-label="Time"
            />
            <label className={`flex shrink-0 items-center gap-1.5 text-sm ${date ? "" : "opacity-40"}`}>
              <input
                type="checkbox"
                checked={!!date && r.allDay}
                disabled={!date}
                onChange={(e) => onPatch({ dueAt: fromInputs(date, "09:00"), allDay: e.target.checked })}
              />
              All day
            </label>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <QuickBtn onClick={() => setDue(at9(new Date()), true)}>Today</QuickBtn>
          <QuickBtn onClick={() => setDue(at9(addDays(new Date(), 1)), true)}>Tomorrow</QuickBtn>
          <QuickBtn onClick={() => setDue(at9(nextMonday(new Date())), true)}>Next week</QuickBtn>
          <QuickBtn onClick={() => setDue(addHours(new Date(), 1), false)}>In 1 hour</QuickBtn>
          {r.dueAt && <QuickBtn onClick={() => setDue(null)}>Clear</QuickBtn>}
        </div>
        <div className="flex items-center gap-2">
          <RepeatIcon />
          <select
            value={repeatValue}
            onChange={(e) => {
              const [freq, n] = e.target.value.split(":");
              onPatch({
                recurrence: freq ? { freq: freq as Freq, interval: Number(n) } : null,
                ...(freq && !r.dueAt ? { dueAt: at9(addDays(new Date(), 1)).toISOString(), allDay: true } : {}),
              });
            }}
            className={`${field} flex-1`}
            aria-label="Repeat"
          >
            {repeatOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
      </Group>

      <Alerts r={r} onPatch={onPatch} field={field} />

      <Group icon={<TimerIcon width={14} height={14} />} title="Timer">
        <div className="flex flex-wrap items-center gap-1.5">
          {TIMER_PRESETS.map((m) => (
            <QuickBtn key={m} onClick={() => onPatch({ timerSeconds: m * 60 })}>{m < 60 ? `${m} min` : `${m / 60} hr`}</QuickBtn>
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
            <QuickBtn submit>Start</QuickBtn>
          </form>
          {hasActiveTimer(r) && <QuickBtn onClick={() => onPatch({ timerSeconds: null })}>Cancel timer</QuickBtn>}
        </div>
      </Group>

      {r.dueAt && !r.completedAt && (
        <Group icon={<SnoozeIcon width={14} height={14} />} title="Snooze">
          <div className="flex flex-wrap gap-1.5">
            {snoozeOptions().map((o) => (
              <QuickBtn key={o.label} onClick={() => onPatch({ snoozeUntil: o.at.toISOString() })}>{o.label}</QuickBtn>
            ))}
          </div>
        </Group>
      )}
    </div>
  );
}

/** "At the time" plus any number of earlier alerts; each rings if Alarm is on. */
function Alerts({ r, onPatch, field }: { r: ReminderDTO; onPatch: (p: Patch) => void; field: string }) {
  const [custom, setCustom] = useState(false);
  const alerts = r.alerts ?? [];
  const add = (min: number) => onPatch({ alerts: normalizeAlerts([...alerts, min]) });
  const kind = r.alarm ? "Alarm" : "Notification";

  return (
    <Group icon={<BellIcon />} title="Alerts">
      {!r.dueAt ? (
        <p className="text-sm text-neutral-400">Set a date or time to get alerts.</p>
      ) : (
        <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
          {alerts.map((m) => (
            <li key={m} className="flex items-center justify-between py-1.5">
              <span>{describeAlert(m)} <span className="text-xs text-neutral-500">· {kind}</span></span>
              <button
                onClick={() => onPatch({ alerts: alerts.filter((x) => x !== m) })}
                className="rounded-md px-2 py-0.5 text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10"
                aria-label={`Remove alert ${describeAlert(m)}`}
              >
                ✕
              </button>
            </li>
          ))}
          <li className="flex items-center justify-between py-1.5">
            <span>At the time <span className="text-xs text-neutral-500">· {kind}</span></span>
          </li>
        </ul>
      )}

      {r.dueAt && alerts.length < MAX_ALERTS && (
        custom ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const n = Number(f.get("n"));
              if (n > 0) add(n * Number(f.get("unit")));
              setCustom(false);
            }}
          >
            <input name="n" type="number" min="1" step="1" inputMode="numeric" autoFocus aria-label="How long before" className={`${field} w-16`} />
            <select name="unit" defaultValue="60" className={field} aria-label="Unit">
              <option value="1">minutes</option>
              <option value="60">hours</option>
              <option value="1440">days</option>
              <option value="10080">weeks</option>
            </select>
            <span className="text-sm text-neutral-500">before</span>
            <QuickBtn submit>Add</QuickBtn>
            <QuickBtn onClick={() => setCustom(false)}>Cancel</QuickBtn>
          </form>
        ) : (
          <select
            value=""
            onChange={(e) => (e.target.value === "custom" ? setCustom(true) : e.target.value && add(Number(e.target.value)))}
            className={`${field} text-blue-600`}
            aria-label="Add an alert"
          >
            <option value="">+ Add an alert before…</option>
            {ALERT_PRESETS.filter((m) => !alerts.includes(m)).map((m) => (
              <option key={m} value={m}>{describeAlert(m)}</option>
            ))}
            <option value="custom">Custom…</option>
          </select>
        )
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <label className={`${field} flex cursor-pointer items-center gap-2`}>
          <input type="checkbox" checked={r.alarm} onChange={(e) => onPatch({ alarm: e.target.checked })} />
          ⏰ Ring as alarm
        </label>
        <label className={`${field} flex cursor-pointer items-center gap-2`}>
          <input type="checkbox" checked={r.nag} onChange={(e) => onPatch({ nag: e.target.checked })} />
          Nag until done
        </label>
        {r.nag && (
          <select value={r.nagMinutes} onChange={(e) => onPatch({ nagMinutes: Number(e.target.value) })} className={field} aria-label="Nag interval">
            {[5, 10, 15, 30, 60, 120].map((m) => (
              <option key={m} value={m}>every {m < 60 ? `${m} min` : `${m / 60} hr`}</option>
            ))}
          </select>
        )}
      </div>
    </Group>
  );
}

function Group({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 rounded-xl border border-black/10 p-3 dark:border-white/15">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

function QuickBtn({ children, onClick, submit }: { children: React.ReactNode; onClick?: () => void; submit?: boolean }) {
  return (
    <button
      type={submit ? "submit" : "button"}
      onClick={onClick}
      className="rounded-lg bg-black/5 px-2.5 py-1.5 text-xs font-medium hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15"
    >
      {children}
    </button>
  );
}
