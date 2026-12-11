"use client";
import { useMemo, useState } from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { nextOccurrence } from "@/lib/recurrence";
import type { CategoryDTO, ReminderDTO } from "@/lib/types";
import { ChevronLeft, ChevronRight } from "./Icons";

type Entry = { r: ReminderDTO; at: Date; projected: boolean };

export function CalendarView({
  reminders,
  categories,
  renderList,
  onPickDay,
  compact = false,
}: {
  reminders: ReminderDTO[];
  categories: CategoryDTO[];
  renderList?: (items: ReminderDTO[], projected: Entry[], day: Date) => React.ReactNode;
  /** Tapping a day calls this instead of showing its list below. */
  onPickDay?: (d: Date) => void;
  /** Dots only (the home page). */
  compact?: boolean;
}) {
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState(() => new Date());
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const gridStart = startOfWeek(startOfMonth(month));
  const gridEnd = endOfWeek(endOfMonth(month));
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });

  // Real reminders plus faded future repeats, so a weekly reminder shows every week.
  const entries = useMemo(() => {
    const out: Entry[] = [];
    for (const r of reminders) {
      if (!r.dueAt) continue;
      const at = new Date(r.dueAt);
      out.push({ r, at, projected: false });
      if (r.recurrence && !r.completedAt) {
        let next = at;
        for (let i = 0; i < 62; i++) {
          next = nextOccurrence(next, r.recurrence, tz, next);
          if (next > gridEnd) break;
          if (next >= gridStart) out.push({ r, at: next, projected: true });
        }
      }
    }
    return out;
  }, [reminders, tz, gridStart.getTime(), gridEnd.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps

  const color = (r: ReminderDTO) => categories.find((c) => c.id === r.categoryId)?.color ?? "#94a3b8";
  const onDay = (d: Date) => entries.filter((e) => isSameDay(e.at, d)).sort((a, b) => +a.at - +b.at);
  const sel = onDay(selected);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h2 className={compact ? "text-base font-bold" : "text-lg font-semibold"}>{format(month, "MMMM yyyy")}</h2>
        <div className="flex items-center gap-1">
          <button aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))} className="rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10"><ChevronLeft /></button>
          <button
            onClick={() => {
              setMonth(startOfMonth(new Date()));
              setSelected(new Date());
            }}
            className="rounded-lg px-2 py-1 text-sm hover:bg-black/5 dark:hover:bg-white/10"
          >
            Today
          </button>
          <button aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))} className="rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10"><ChevronRight /></button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[11px] font-medium uppercase text-neutral-400">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="pb-1">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 overflow-hidden rounded-xl border border-black/10 dark:border-white/10">
        {days.map((d) => {
          const items = onDay(d);
          const isSel = isSameDay(d, selected);
          return (
            <button
              key={d.toISOString()}
              onClick={() => (onPickDay ? onPickDay(d) : setSelected(d))}
              className={`flex flex-col items-stretch border-b border-r border-black/5 p-1 text-left align-top dark:border-white/5 ${compact ? "min-h-11" : "min-h-14 md:min-h-24"} ${
                isSameMonth(d, month) ? "" : "bg-black/[0.02] text-neutral-400 dark:bg-white/[0.02]"
              } ${isSel && !onPickDay ? "bg-teal-50 dark:bg-teal-950/40" : ""}`}
            >
              <span
                className={`mx-auto grid h-6 w-6 place-items-center rounded-full text-xs md:mx-0 ${
                  isToday(d) ? "bg-teal-600 font-semibold text-white" : ""
                }`}
              >
                {format(d, "d")}
              </span>
              {/* phone: dots, desktop: titles */}
              <span className={`mt-1 flex flex-wrap justify-center gap-0.5 ${compact ? "" : "md:hidden"}`}>
                {items.slice(0, 4).map((e, i) => (
                  <span key={i} className={`h-1.5 w-1.5 rounded-full ${e.projected || e.r.completedAt ? "opacity-40" : ""}`} style={{ background: color(e.r) }} />
                ))}
              </span>
              <span className={`mt-1 hidden space-y-0.5 ${compact ? "" : "md:block"}`}>
                {items.slice(0, 3).map((e, i) => (
                  <span
                    key={i}
                    className={`block truncate rounded px-1 text-[11px] leading-4 ${e.projected || e.r.completedAt ? "opacity-50" : ""} ${e.r.completedAt ? "line-through" : ""}`}
                    style={{ background: color(e.r) + "22", color: "inherit" }}
                  >
                    {e.r.title}
                  </span>
                ))}
                {items.length > 3 && <span className="block px-1 text-[11px] text-neutral-400">+{items.length - 3} more</span>}
              </span>
            </button>
          );
        })}
      </div>
      {renderList && (
        <>
          <h3 className="mb-1 mt-5 text-sm font-semibold text-neutral-500">{format(selected, "EEEE, MMMM d")}</h3>
          {renderList(
            sel.filter((e) => !e.projected).map((e) => e.r),
            sel.filter((e) => e.projected),
            selected,
          )}
        </>
      )}
    </div>
  );
}
