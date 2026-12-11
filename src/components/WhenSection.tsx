"use client";
import { useState } from "react";
import { addDays, addHours, addMinutes, format, nextMonday, startOfDay } from "date-fns";
import { describeRecurrence, type Freq } from "@/lib/recurrence";
import { ALERT_PRESETS, ALL_DAY_PRESETS, clockLabel, describeAlert, MAX_ALERTS, normalizeAlerts } from "@/lib/alerts";
import { useAllDayTime } from "./prefs";
import type { ReminderDTO } from "@/lib/types";
import type { Patch } from "./api";
import { fromInputs, toInputs } from "./format";
import { TIME_PICKS } from "./format";
import { BellIcon, CalendarIcon, RepeatIcon, SnoozeIcon } from "./Icons";
import { snoozeOptions } from "./snooze";

const REPEAT_OPTIONS: { label: string; value: string }[] = [
  { label: "Doesn't repeat", value: "" },
  { label: "Every day", value: "daily:1" },
  { label: "Every weekday", value: "weekdays:1" },
  { label: "Every week", value: "weekly:1" },
  { label: "Every 2 weeks", value: "weekly:2" },
  { label: "Every month", value: "monthly:1" },
  { label: "Every year", value: "yearly:1" },
];

/** That day at the all-day time. */
const atTime = (d: Date, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return addMinutes(addHours(startOfDay(d), h), m);
};

/** The date, time, repeat, alerts and snooze controls of a reminder, in labeled groups. */
export function WhenSection({ r, onPatch, field }: { r: ReminderDTO; onPatch: (p: Patch) => void; field: string }) {
  const allDayTime = useAllDayTime();
  const at9 = (d: Date) => atTime(d, allDayTime);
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
        {due && r.allDay && (
          <p className="-mt-1 text-xs text-neutral-500">
            All-day reminders go off at {clockLabel(allDayTime)}.{" "}
            <a href="/settings#all-day" className="font-medium text-teal-600">Change</a>
          </p>
        )}
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
          <label htmlFor={`date-${r.id}`} className="text-xs font-medium text-neutral-500">Date</label>
          <input
            id={`date-${r.id}`}
            type="date"
            value={date}
            onChange={(e) => onPatch({ dueAt: fromInputs(e.target.value, r.allDay ? allDayTime : time), allDay: r.allDay || !time })}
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
              onChange={(e) => onPatch({ dueAt: fromInputs(date, e.target.value || allDayTime), allDay: !e.target.value })}
              className={`${field} min-w-0 flex-1 disabled:opacity-40`}
              aria-label="Time"
            />
            <label className={`flex shrink-0 items-center gap-1.5 text-sm ${date ? "" : "opacity-40"}`}>
              <input
                type="checkbox"
                checked={!!date && r.allDay}
                disabled={!date}
                onChange={(e) => onPatch({ dueAt: fromInputs(date, e.target.checked ? allDayTime : time), allDay: e.target.checked })}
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
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-neutral-500">Time:</span>
          {TIME_PICKS.filter(([, t]) => t !== "hour").map(([l, t]) => (
            <QuickBtn
              key={l}
              onClick={() => {
                const [h, m] = t.split(":").map(Number);
                const now = new Date();
                const d = due ? new Date(due) : new Date(now);
                d.setHours(h, m, 0, 0);
                if (!due && d <= now) d.setDate(d.getDate() + 1);
                setDue(d, false);
              }}
            >
              {l}
            </QuickBtn>
          ))}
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
  const allDayTime = useAllDayTime();
  // All-day: alerts are whole days before, at the all-day time.
  const dayTime = r.allDay ? allDayTime : null;
  const presets = r.allDay ? ALL_DAY_PRESETS : ALERT_PRESETS;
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
              <span>{describeAlert(m, dayTime)} <span className="text-xs text-neutral-500">· {kind}</span></span>
              <button
                onClick={() => onPatch({ alerts: alerts.filter((x) => x !== m) })}
                className="rounded-md px-2 py-0.5 text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10"
                aria-label={`Remove alert ${describeAlert(m, dayTime)}`}
              >
                ✕
              </button>
            </li>
          ))}
          <li className="flex items-center justify-between py-1.5">
            <span>
              {dayTime ? `On the day at ${clockLabel(dayTime)}` : "At the time"} <span className="text-xs text-neutral-500">· {kind}</span>
            </span>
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
            <select name="unit" defaultValue={dayTime ? "1440" : "60"} className={field} aria-label="Unit">
              {!dayTime && <option value="1">minutes</option>}
              {!dayTime && <option value="60">hours</option>}
              <option value="1440">days</option>
              <option value="10080">weeks</option>
            </select>
            <span className="text-sm text-neutral-500">before{dayTime ? ` at ${clockLabel(dayTime)}` : ""}</span>
            <QuickBtn submit>Add</QuickBtn>
            <QuickBtn onClick={() => setCustom(false)}>Cancel</QuickBtn>
          </form>
        ) : (
          <select
            value=""
            onChange={(e) => (e.target.value === "custom" ? setCustom(true) : e.target.value && add(Number(e.target.value)))}
            className={`${field} text-teal-600`}
            aria-label="Add an alert"
          >
            <option value="">+ Add an alert before…</option>
            {presets.filter((m) => !alerts.includes(m)).map((m) => (
              <option key={m} value={m}>{describeAlert(m, dayTime)}</option>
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
          Nudge until done
        </label>
        {r.nag && (
          <select value={r.nagMinutes} onChange={(e) => onPatch({ nagMinutes: Number(e.target.value) })} className={field} aria-label="Nudge interval">
            {[...new Set([...NUDGE_CHOICES, r.nagMinutes])].sort((a, b) => a - b).map((m) => (
              <option key={m} value={m}>every {nudgeLabel(m)}</option>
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

/** How often "Nudge until done" repeats, in minutes: from 15 minutes up to once a day. */
export const NUDGE_CHOICES = [15, 30, 60, 120, 180, 240, 360, 480, 720, 1440];

export function nudgeLabel(m: number) {
  if (m === 1440) return "day";
  if (m >= 60 && m % 60 === 0) return m === 60 ? "hour" : `${m / 60} hours`;
  return `${m} min`;
}
