// Kitchen: leftovers, fridge and pantry items with expiration dates.
//
//   "leftover chili"          → Fridge, expires in 4 days
//   "milk exp 12/20"          → Fridge, expires Dec 20
//   "rice best by march #pantry" → Pantry, expires Mar 1
//   "frozen soup"             → Freezer, expires in 3 months
//
// You get a notification at 9 AM the morning it expires (a week before
// for the freezer and pantry). Leftovers keep 4 days unless you change that
// in Settings. Runs on the server and in the browser.
import { TZDate } from "@date-fns/tz";
import { parseHHMM } from "./parse";

export type Storage = "fridge" | "freezer" | "pantry";
export const STORAGES: Storage[] = ["fridge", "freezer", "pantry"];
export const STORAGE_LABEL: Record<Storage, string> = { fridge: "Fridge", freezer: "Freezer", pantry: "Pantry" };
export const STORAGE_ICON: Record<Storage, string> = { fridge: "🧊", freezer: "❄️", pantry: "🥫" };

/** #tags that mean "put this in the Kitchen". */
export const KITCHEN_TAGS = ["kitchen", "leftovers", "leftover", "fridge", "freezer", "pantry", "food", "groceries"];

/** Days ahead of expiry to remind you. */
export const LEAD_DAYS: Record<Storage, number> = { fridge: 0, freezer: 7, pantry: 7 };

/** YYYY-MM-DD for a moment, in a time zone. */
export function localDate(at: Date, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export function addDaysToDate(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

export function storageFrom(text: string, tag: string | null): Storage | null {
  const t = (tag ?? "").toLowerCase();
  if (t === "freezer") return "freezer";
  if (t === "pantry") return "pantry";
  if (t === "fridge" || t.startsWith("leftover")) return "fridge";
  if (/\b(frozen|freezer)\b/i.test(text)) return "freezer";
  if (/\bpantry\b/i.test(text)) return "pantry";
  if (/\bleftovers?\b/i.test(text)) return "fridge";
  return null;
}

export const LEFTOVER_DAYS = 4;

/** How long something keeps when no date was given (leftovers: 4 days, or your setting). */
export function defaultDays(text: string, storage: Storage, leftoverDays = LEFTOVER_DAYS, allLeftovers = false): number | null {
  if (allLeftovers || /\bleftovers?\b|\bcooked\b/i.test(text)) return storage === "freezer" ? 90 : leftoverDays;
  if (storage === "freezer") return 90;
  return null;
}

/** "Milk expires" → "Milk"; drops the words around a date. */
export function cleanKitchenTitle(title: string) {
  const t = title
    .replace(/\s*\b(expires?|expiring|exp\.?|use by|use-by|best by|best before|sell by|best|use|sell|good (?:until|till|thru|through)|until|by|on)\s*$/i, "")
    .replace(/\s*\b(in the )?(fridge|freezer|pantry)\s*$/i, "")
    .trim();
  return t ? t[0].toUpperCase() + t.slice(1) : title;
}

/** Kitchen fields for a new item, from the parsed text. */
export function kitchenDetails(
  text: string,
  parsed: { title: string; dueAt: Date | null; categoryTag: string | null },
  opts: { timezone: string; now?: Date; leftoverDays?: number; leftovers?: boolean; storage?: Storage },
) {
  const now = opts.now ?? new Date();
  // Typed words win ("frozen peas"); otherwise where the list keeps things (Pantry), else the fridge.
  const storage = storageFrom(text, parsed.categoryTag) ?? opts.storage ?? "fridge";
  let expiresOn: string | null = parsed.dueAt ? localDate(parsed.dueAt, opts.timezone) : null;
  if (!expiresOn) {
    const days = defaultDays(text, storage, opts.leftoverDays, opts.leftovers);
    if (days !== null) expiresOn = addDaysToDate(localDate(now, opts.timezone), days);
  }
  return { title: cleanKitchenTitle(parsed.title), storage, expiresOn };
}

/** When to notify: at the all-day time (9 AM by default) the day it expires (a week before for freezer and pantry); never in the past. */
export function kitchenReminderAt(
  expiresOn: string | null,
  storage: Storage | null,
  tz: string,
  now = new Date(),
  allDayTime = "09:00",
): Date | null {
  if (!expiresOn) return null;
  const [h, min] = parseHHMM(allDayTime);
  const at9 = (date: string) => {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(new TZDate(y, m - 1, d, h, min, 0, tz).getTime());
  };
  const lead = LEAD_DAYS[storage ?? "fridge"];
  for (const days of [lead, 1, 0]) {
    const at = at9(addDaysToDate(expiresOn, -days));
    if (at > now) return at;
  }
  return null;
}

/** "Expires tomorrow", "Expired 2 days ago"… and how urgent it is. */
export function expiryLabel(expiresOn: string, today: string): { text: string; tone: "expired" | "soon" | "ok" } {
  const n = daysBetween(today, expiresOn);
  if (n < 0) return { text: n === -1 ? "Expired yesterday" : `Expired ${-n} days ago`, tone: "expired" };
  if (n === 0) return { text: "Expires today", tone: "soon" };
  if (n === 1) return { text: "Expires tomorrow", tone: "soon" };
  if (n <= 3) return { text: `Expires in ${n} days`, tone: "soon" };
  if (n < 14) return { text: `Expires in ${n} days`, tone: "ok" };
  const d = new Date(`${expiresOn}T12:00:00Z`);
  const sameYear = expiresOn.slice(0, 4) === today.slice(0, 4);
  return {
    text: `Expires ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" })}`,
    tone: "ok",
  };
}
