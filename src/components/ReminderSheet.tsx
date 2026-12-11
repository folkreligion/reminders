"use client";
import { useEffect, useState } from "react";
import type { ReminderDTO } from "@/lib/types";
import { dueLabel } from "./format";
import { hasActiveTimer, snoozeOptions, TimerBadge } from "./snooze";

/**
 * Full-width card for one reminder: opened from a notification (iPhone shows
 * no buttons on web notifications) or when a timer ends while the app is open.
 */
export function ReminderSheet({
  r,
  heading,
  onDone,
  onSnooze,
  onClose,
}: {
  r: ReminderDTO;
  heading?: string;
  onDone: () => void;
  onSnooze: (at: Date) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center" role="dialog" aria-modal="true" aria-label={r.title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl md:rounded-3xl dark:bg-neutral-900">
        {heading && <p className="text-xs font-semibold uppercase tracking-wide text-amber-600">{heading}</p>}
        <h2 className="mt-1 text-xl font-bold leading-snug">{r.title}</h2>
        <p className="mt-1 text-sm text-neutral-500">
          {hasActiveTimer(r) ? <TimerBadge r={r} /> : r.dueAt ? dueLabel(r.dueAt, r.allDay) : "No date"}
        </p>
        {r.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-600 dark:text-neutral-400">{r.notes}</p>}

        {!r.completedAt && (
          <>
            <button onClick={onDone} className="mt-5 w-full rounded-2xl bg-teal-600 py-3 text-base font-semibold text-white">
              Mark done
            </button>
            <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-neutral-400">Snooze</p>
            <div className="grid grid-cols-3 gap-2">
              {snoozeOptions().map((o) => (
                <button
                  key={o.label}
                  onClick={() => onSnooze(o.at)}
                  className="rounded-xl bg-black/5 px-2 py-2.5 text-sm font-medium hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15"
                >
                  {o.label}
                  <span className="block text-[11px] font-normal text-neutral-500">{o.detail}</span>
                </button>
              ))}
            </div>
          </>
        )}
        <button onClick={onClose} className="mt-4 w-full rounded-2xl py-2.5 text-sm font-medium text-neutral-500">
          Close
        </button>
      </div>
    </div>
  );
}

/** Reminders due within a minute of `r` (it included) that are still open: shown together. */
export function sameTime(r: ReminderDTO, all: ReminderDTO[], now = Date.now()) {
  if (!r.dueAt) return [r];
  const t = +new Date(r.dueAt);
  const group = all.filter(
    (x) => !x.completedAt && !x.parentId && x.dueAt && Math.abs(+new Date(x.dueAt) - t) < 60_000 && +new Date(x.dueAt) <= Math.max(now, t),
  );
  return group.some((x) => x.id === r.id) ? group : [r, ...group];
}

/**
 * Several reminders went off at the same time: one bigger window listing
 * them all, each with Done and Snooze, plus all-at-once buttons.
 */
export function GroupSheet({
  items,
  onDone,
  onSnooze,
  onClose,
}: {
  items: ReminderDTO[];
  onDone: (r: ReminderDTO) => void;
  onSnooze: (r: ReminderDTO, at: Date) => void;
  onClose: () => void;
}) {
  const [handled, setHandled] = useState<Set<string>>(new Set());
  const [snoozing, setSnoozing] = useState<string | null>(null);
  const left = items.filter((r) => !handled.has(r.id) && !r.completedAt);
  useEffect(() => {
    if (items.length && !left.length) onClose();
  }, [items.length, left.length, onClose]);
  const mark = (r: ReminderDTO) => setHandled((h) => new Set(h).add(r.id));
  const opts = snoozeOptions();
  const when = items[0]?.dueAt ? dueLabel(items[0].dueAt, items[0].allDay) : "";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center" role="dialog" aria-modal="true" aria-label={`${items.length} reminders`}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-3xl bg-white shadow-2xl md:rounded-3xl dark:bg-neutral-900">
        <div className="border-b border-black/5 px-5 pb-3 pt-5 dark:border-white/10">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-600">{when}</p>
          <h2 className="mt-1 text-xl font-bold">{left.length} reminders at once</h2>
        </div>
        <ul className="flex-1 divide-y divide-black/5 overflow-y-auto dark:divide-white/10">
          {left.map((r) => (
            <li key={r.id} className="px-5 py-3">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{r.alarm ? "⏰ " : ""}{r.title}</div>
                  {r.notes && <div className="truncate text-xs text-neutral-500">{r.notes.split("\n")[0]}</div>}
                </div>
                <button
                  onClick={() => setSnoozing(snoozing === r.id ? null : r.id)}
                  className="rounded-xl bg-black/5 px-3 py-2 text-sm font-medium hover:bg-black/10 dark:bg-white/10"
                  aria-expanded={snoozing === r.id}
                >
                  Snooze
                </button>
                <button
                  onClick={() => {
                    mark(r);
                    onDone(r);
                  }}
                  className="rounded-xl bg-teal-600 px-3 py-2 text-sm font-semibold text-white"
                >
                  Done
                </button>
              </div>
              {snoozing === r.id && (
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {opts.map((o) => (
                    <button
                      key={o.label}
                      onClick={() => {
                        mark(r);
                        setSnoozing(null);
                        onSnooze(r, o.at);
                      }}
                      className="rounded-lg bg-black/5 px-2 py-2 text-xs font-medium hover:bg-black/10 dark:bg-white/10"
                    >
                      {o.label}
                      <span className="block text-[10px] font-normal text-neutral-500">{o.detail}</span>
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-3 gap-2 border-t border-black/5 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-white/10">
          <button
            onClick={() => left.forEach((r) => (mark(r), onDone(r)))}
            className="rounded-2xl bg-teal-600 py-3 text-sm font-semibold text-white"
          >
            All done
          </button>
          <button
            onClick={() => {
              const at = opts[0].at;
              left.forEach((r) => (mark(r), onSnooze(r, at)));
            }}
            className="rounded-2xl bg-black/5 py-3 text-sm font-semibold dark:bg-white/10"
          >
            Snooze all {opts[0].label}
          </button>
          <button onClick={onClose} className="rounded-2xl py-3 text-sm font-medium text-neutral-500">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
