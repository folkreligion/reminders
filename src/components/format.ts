import {
  differenceInCalendarDays,
  endOfDay,
  format,
  isSameYear,
  startOfDay,
} from "date-fns";

export function dayLabel(d: Date, now = new Date()): string {
  const diff = differenceInCalendarDays(d, now);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff > 1 && diff < 7) return format(d, "EEEE");
  return format(d, isSameYear(d, now) ? "EEE, MMM d" : "MMM d, yyyy");
}

export function dueLabel(iso: string, allDay: boolean, now = new Date()): string {
  const d = new Date(iso);
  const day = dayLabel(d, now);
  return allDay ? day : `${day} ${format(d, "h:mm a").replace(":00", "")}`;
}

export function isOverdue(iso: string | null, allDay: boolean, now = new Date()) {
  if (!iso) return false;
  const d = new Date(iso);
  return allDay ? d < startOfDay(now) : d < now;
}

export const endOfToday = () => endOfDay(new Date());

/** yyyy-MM-dd and HH:mm for <input type=date|time> in local time. */
export function toInputs(iso: string | null) {
  if (!iso) return { date: "", time: "" };
  const d = new Date(iso);
  return { date: format(d, "yyyy-MM-dd"), time: format(d, "HH:mm") };
}

export function fromInputs(date: string, time: string): string | null {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = (time || "09:00").split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm).toISOString();
}
