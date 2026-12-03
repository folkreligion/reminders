import { TZDate } from "@date-fns/tz";
import { addDays, addMonths, addWeeks, addYears, isWeekend } from "date-fns";

export type Freq = "daily" | "weekdays" | "weekly" | "monthly" | "yearly";
export type Recurrence = { freq: Freq; interval: number };

const UNIT: Record<Freq, string> = {
  daily: "day",
  weekdays: "weekday",
  weekly: "week",
  monthly: "month",
  yearly: "year",
};

export function describeRecurrence(r: Recurrence): string {
  if (r.freq === "weekdays") return "Every weekday";
  if (r.interval === 1) return `Every ${UNIT[r.freq]}`;
  if (r.interval === 2) return `Every other ${UNIT[r.freq]}`;
  return `Every ${r.interval} ${UNIT[r.freq]}s`;
}

/**
 * The next occurrence after `from`, stepping in the user's time zone so that
 * "9am every day" stays at 9am across daylight-saving changes. Keeps stepping
 * until the result is in the future, so a long-overdue reminder doesn't
 * produce a stream of already-past occurrences.
 */
export function nextOccurrence(
  from: Date,
  r: Recurrence,
  tz: string,
  now: Date = new Date(),
): Date {
  const n = Math.max(1, Math.floor(r.interval || 1));
  let d = new TZDate(from.getTime(), tz);
  const step = () => {
    switch (r.freq) {
      case "daily":
        d = addDays(d, n);
        break;
      case "weekdays":
        do d = addDays(d, 1);
        while (isWeekend(d));
        break;
      case "weekly":
        d = addWeeks(d, n);
        break;
      case "monthly":
        d = addMonths(d, n);
        break;
      case "yearly":
        d = addYears(d, n);
        break;
    }
  };
  step();
  for (let i = 0; i < 5000 && d.getTime() <= now.getTime(); i++) step();
  return new Date(d.getTime());
}
