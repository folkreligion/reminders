import * as chrono from "chrono-node";
import { TZDate } from "@date-fns/tz";
import { findDuration } from "./duration";
import type { Freq, Recurrence } from "./recurrence";

export type ParsedReminder = {
  title: string;
  dueAt: Date | null;
  allDay: boolean;
  recurrence: Recurrence | null;
  nag: boolean;
  /** Category named with #tag, as typed (without the #). */
  categoryTag: string | null;
  /** True for "pasta timer 12 min": dueAt is now + the duration, shown as a countdown. */
  timer: boolean;
  /** Ring as an alarm: true ("!alarm", "pasta alarm 12 min"), false ("!quiet"), or null (use the default). */
  alarm: boolean | null;
};

/** Reminders with a date but no time fire at this hour. */
export const DEFAULT_HOUR = 9;

/** "18:30" → [18, 30]; anything else → 9:00. */
export function parseHHMM(t?: string | null): [number, number] {
  const m = t?.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return m ? [Number(m[1]), Number(m[2])] : [DEFAULT_HOUR, 0];
}

const DAYS = "(monday|tuesday|wednesday|thursday|friday|saturday|sunday)";

type Rule = {
  re: RegExp;
  rec: (m: RegExpMatchArray) => Recurrence;
  /** What to leave in the text for the date parser (e.g. the weekday). */
  keep?: (m: RegExpMatchArray) => string;
};

const unitFreq = (u: string): Freq =>
  (({ day: "daily", week: "weekly", month: "monthly", year: "yearly" }) as const)[
    u.toLowerCase() as "day" | "week" | "month" | "year"
  ];

const RULES: Rule[] = [
  { re: /\b(?:every\s+weekday|on\s+weekdays|weekdays)\b/i, rec: () => ({ freq: "weekdays", interval: 1 }) },
  {
    re: /\bevery\s+(\d+)\s+(day|week|month|year)s?\b/i,
    rec: (m) => ({ freq: unitFreq(m[2]), interval: Number(m[1]) }),
  },
  {
    re: /\bevery\s+other\s+(day|week|month|year)\b/i,
    rec: (m) => ({ freq: unitFreq(m[1]), interval: 2 }),
  },
  {
    re: new RegExp(`\\bevery\\s+${DAYS}\\b`, "i"),
    rec: () => ({ freq: "weekly", interval: 1 }),
    keep: (m) => m[1],
  },
  { re: /\b(?:every\s+day|everyday|each\s+day|daily)\b/i, rec: () => ({ freq: "daily", interval: 1 }) },
  {
    re: /\bevery\s+(morning|evening|night)\b/i,
    rec: () => ({ freq: "daily", interval: 1 }),
    keep: (m) => ({ morning: "at 9am", evening: "at 6pm", night: "at 8pm" })[m[1].toLowerCase() as "morning"],
  },
  { re: /\b(?:every\s+week|each\s+week|weekly)\b/i, rec: () => ({ freq: "weekly", interval: 1 }) },
  { re: /\b(?:every\s+month|each\s+month|monthly)\b/i, rec: () => ({ freq: "monthly", interval: 1 }) },
  { re: /\b(?:every\s+year|each\s+year|yearly|annually)\b/i, rec: () => ({ freq: "yearly", interval: 1 }) },
];

const PREFIX = /^\s*(?:please\s+)?(?:remind\s+me\s+(?:to\s+|that\s+|about\s+)?|reminder:?\s+|todo:?\s+|to\s+do:?\s+)/i;
const TAG = /(^|\s)#([\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)?)/u;
const NAG = /(^|\s)(?:!nag|!!|nag\s+me)(?=\s|$)/i;
const DANGLING = /(?:^|\s)(?:on|at|by|for|in|from|due|this|next|starting)\s*$/i;
const LEADING = /^\s*(?:on|at|by|due)\s+/i;

/** Minutes east of UTC for `tz` at `at` (what chrono-node expects). */
export function tzOffsetMinutes(tz: string, at: Date): number {
  return -new TZDate(at.getTime(), tz).getTimezoneOffset();
}

function tidy(s: string): string {
  let out = s.replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) out = out.replace(DANGLING, "").replace(LEADING, "").trim();
  out = out.replace(/^[,;:\-–—\s]+|[,;:\-–—\s]+$/g, "");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function parseReminder(
  input: string,
  opts: { timezone: string; now?: Date; /** "HH:MM" all-day reminders go off at; default 9:00 */ allDayTime?: string },
): ParsedReminder {
  const now = opts.now ?? new Date();
  const tz = opts.timezone;
  const [DAY_H, DAY_M] = parseHHMM(opts.allDayTime);
  let text = input.replace(/\s+/g, " ").trim().replace(PREFIX, "");

  let categoryTag: string | null = null;
  const tag = text.match(TAG);
  if (tag) {
    categoryTag = tag[2];
    text = text.replace(TAG, " ");
  }

  let alarm: boolean | null = null;
  const ALARM_ON = /(^|\s)!alarm(?=\s|$)/i;
  const ALARM_OFF = /(^|\s)!(?:quiet|silent)(?=\s|$)/i;
  if (ALARM_OFF.test(text)) {
    alarm = false;
    text = text.replace(ALARM_OFF, " ");
  } else if (ALARM_ON.test(text)) {
    alarm = true;
    text = text.replace(ALARM_ON, " ");
  } else if (/\balarm\b/i.test(text)) {
    alarm = true; // "pasta alarm 12 min", "wake up alarm 6am"
  }

  let nag = false;
  if (NAG.test(text)) {
    nag = true;
    text = text.replace(NAG, " ");
  }

  // "timer 20m pasta", "pasta timer 12 min", "20 minute timer for laundry"
  const TIMER = /\b(?:timer|alarm)\b/i;
  if (TIMER.test(text)) {
    const d = findDuration(text);
    if (d) {
      const rest = (text.slice(0, d.index) + " " + text.slice(d.index + d.length)).replace(TIMER, " ").replace(/\s+for\s+/i, " ");
      let title = tidy(rest);
      if (!title) title = "Timer";
      return { title, dueAt: new Date(now.getTime() + d.ms), allDay: false, recurrence: null, nag, categoryTag, timer: true, alarm };
    }
  }

  let recurrence: Recurrence | null = null;
  for (const rule of RULES) {
    const m = text.match(rule.re);
    if (!m) continue;
    recurrence = rule.rec(m);
    text = text.replace(rule.re, rule.keep ? rule.keep(m) : " ");
    break;
  }

  // chrono doesn't read a bare "the 15th"; turn it into "December 15" (the next one).
  text = text.replace(/\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b(?!\s+of\b)/i, (whole, d) => {
    const day = Number(d);
    if (day < 1 || day > 31) return whole;
    const t = new TZDate(now.getTime(), tz);
    let y = t.getFullYear();
    let m = t.getMonth();
    if (day < t.getDate()) m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
    const name = new Date(Date.UTC(2000, m, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
    return ` on ${name} ${day} ${y} `;
  });

  let dueAt: Date | null = null;
  let allDay = false;
  const results = chrono.parse(
    text,
    { instant: now, timezone: tzOffsetMinutes(tz, now) },
    { forwardDate: true },
  );
  const r = results[0];
  // "tonight", "this afternoon": chrono knows the day but not a usable hour.
  const PART_OF_DAY: [RegExp, number][] = [
    [/\btonight\b/i, 20],
    [/\b(?:this\s+)?evening\b/i, 18],
    [/\b(?:this\s+)?afternoon\b/i, 15],
    [/\bthis\s+morning\b/i, 9],
  ];
  const partHour = r && !r.start.isCertain("hour") ? PART_OF_DAY.find(([re]) => re.test(r.text))?.[1] : undefined;
  if (r) {
    if (r.start.isCertain("hour")) {
      dueAt = sensibleTime(r, now, tz);
    } else if (partHour !== undefined) {
      dueAt = new Date(
        new TZDate(r.start.get("year")!, r.start.get("month")! - 1, r.start.get("day")!, partHour, 0, tz).getTime(),
      );
    } else {
      dueAt = new Date(
        new TZDate(r.start.get("year")!, r.start.get("month")! - 1, r.start.get("day")!, DAY_H, DAY_M, tz).getTime(),
      );
      allDay = true;
    }
    text = text.slice(0, r.index) + " " + text.slice(r.index + r.text.length);
  } else if (recurrence) {
    // "water plants every week" with no date: start today at the default hour,
    // or tomorrow if that's already passed.
    const today = new TZDate(now.getTime(), tz);
    let start = new TZDate(today.getFullYear(), today.getMonth(), today.getDate(), DAY_H, DAY_M, tz);
    if (start.getTime() <= now.getTime()) {
      start = new TZDate(today.getFullYear(), today.getMonth(), today.getDate() + 1, DAY_H, DAY_M, tz);
    }
    dueAt = new Date(start.getTime());
    allDay = true;
  }

  let title = tidy(text);
  if (!title) title = tidy(input.replace(PREFIX, "")) || input.trim();

  return { title, dueAt, allDay, recurrence, nag, categoryTag, timer: false, alarm };
}

/**
 * A typed time as people mean it: "at 4" in the morning means 4 PM, "at 9"
 * after 9 AM means 9 PM tonight, and "friday 9am" said on a Friday after 9
 * means next Friday.
 */
function sensibleTime(r: chrono.ParsedResult, now: Date, tz: string): Date {
  let due = r.start.date();
  const hasDay = r.start.isCertain("day") || r.start.isCertain("weekday");
  if (!r.start.isCertain("meridiem")) {
    const h = r.start.get("hour")!;
    const min = r.start.get("minute") ?? 0;
    if (h >= 1 && h <= 11) {
      const day = hasDay ? new TZDate(due.getTime(), tz) : new TZDate(now.getTime(), tz);
      const at = (hour: number, plusDays = 0) =>
        new Date(new TZDate(day.getFullYear(), day.getMonth(), day.getDate() + plusDays, hour, min, tz).getTime());
      if (hasDay) {
        // A named day: 1–7 o'clock almost always means afternoon/evening.
        due = at(h <= 7 ? h + 12 : h);
      } else {
        // No day: the next of h AM / h PM, preferring PM for 1–7.
        const options = h <= 7 ? [at(h + 12), at(h + 12, 1)] : [at(h), at(h + 12), at(h, 1)];
        due = options.find((d) => d.getTime() > now.getTime()) ?? options[options.length - 1];
      }
    }
  }
  // "friday 9am" on a Friday after 9: next week, not an hour ago.
  if (r.start.isCertain("weekday") && !r.start.isCertain("day") && due.getTime() <= now.getTime()) {
    due = new Date(due.getTime() + 7 * 86_400_000);
  }
  return due;
}
