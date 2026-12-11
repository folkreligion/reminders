"use client";
import { useEffect, useRef, useState } from "react";
import { addDays, addMinutes, format, setHours, startOfDay } from "date-fns";
import { formatCountdown } from "@/lib/duration";
import type { ReminderDTO } from "@/lib/types";

export type SnoozeOption = { label: string; detail: string; at: Date };

/** Snooze choices that make sense right now. */
export function snoozeOptions(now = new Date()): SnoozeOption[] {
  const t = (d: Date) => format(d, "h:mm a");
  const opts: SnoozeOption[] = [10, 30, 60, 180].map((m) => {
    const at = addMinutes(now, m);
    return { label: m < 60 ? `${m} min` : `${m / 60} hour${m > 60 ? "s" : ""}`, detail: t(at), at };
  });
  const evening = setHours(startOfDay(now), 18);
  if (evening.getTime() - now.getTime() > 60 * 60_000) opts.push({ label: "This evening", detail: t(evening), at: evening });
  const tomorrow = setHours(startOfDay(addDays(now, 1)), 9);
  opts.push({ label: "Tomorrow", detail: format(tomorrow, "EEE h a"), at: tomorrow });
  return opts;
}

export const TIMER_PRESETS = [5, 10, 15, 30, 60];

/** Re-renders every `ms` while `active`, returning the current time. */
export function useNow(active: boolean, ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [active, ms]);
  return now;
}

export function hasActiveTimer(r: ReminderDTO) {
  return !!(r.timerStartedAt && r.dueAt && !r.completedAt);
}

/** Countdown text and progress bar for a running timer. */
export function TimerBadge({ r }: { r: ReminderDTO }) {
  const now = useNow(true);
  const start = +new Date(r.timerStartedAt!);
  const end = +new Date(r.dueAt!);
  const left = end - now;
  const pct = Math.min(100, Math.max(0, ((now - start) / Math.max(1, end - start)) * 100));
  return (
    <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
      {left > 0 ? (
        <>
          <span className="text-teal-600 dark:text-teal-400">⏱ {formatCountdown(left)}</span>
          <span className="h-1 w-14 overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
            <span className="block h-full rounded-full bg-teal-600" style={{ width: `${pct}%` }} />
          </span>
        </>
      ) : (
        <span className="text-red-600">⏱ Time&apos;s up</span>
      )}
    </span>
  );
}

/** Popover listing snooze times. */
export function SnoozeMenu({ onPick, onClose }: { onPick: (at: Date) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="menu"
      className="absolute right-2 top-full z-30 mt-1 w-56 overflow-hidden rounded-xl border border-black/10 bg-white py-1 shadow-xl dark:border-white/10 dark:bg-neutral-900"
    >
      <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Snooze until</p>
      {snoozeOptions().map((o) => (
        <button
          key={o.label}
          role="menuitem"
          onClick={() => onPick(o.at)}
          className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10"
        >
          <span>{o.label}</span>
          <span className="text-xs text-neutral-400">{o.detail}</span>
        </button>
      ))}
    </div>
  );
}
