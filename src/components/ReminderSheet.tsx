"use client";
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
            <button onClick={onDone} className="mt-5 w-full rounded-2xl bg-blue-600 py-3 text-base font-semibold text-white">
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
