import type { Recurrence } from "./recurrence";

export type ReminderDTO = {
  id: string;
  categoryId: string | null;
  title: string;
  notes: string;
  dueAt: string | null;
  allDay: boolean;
  recurrence: Recurrence | null;
  nag: boolean;
  nagMinutes: number;
  alarm: boolean;
  /** Extra alerts, in minutes before dueAt. */
  alerts: number[];
  /** Times (ms) of early alarms already stopped. */
  alertsDone: number[];
  /** A snoozed early alarm rings again then (ISO). */
  alertSnoozedUntil: string | null;
  completedAt: string | null;
  source: string;
  timerStartedAt: string | null;
  snoozedFrom: string | null;
  /** Kitchen items: YYYY-MM-DD it expires, and where it's kept. */
  expiresOn: string | null;
  storage: "fridge" | "freezer" | "pantry" | null;
  /** Remind on arriving at or leaving a place (the iPhone app watches for it). */
  place: Place | null;
  /** Starred as a focus task. */
  focused: boolean;
  /** Hand-arranged order within its list (lower first). */
  position: number;
  /** Set for a subtask: the reminder it belongs to. */
  parentId: string | null;
  /** A web page for it (a place's website, a product, an article). */
  url: string | null;
  /** Where it is on the map (Places to Go). */
  spot: Spot | null;
  /** A book cover or movie poster. */
  cover: string | null;
  /** Restaurants: the kind of food. */
  cuisine: string | null;
  createdAt: string;
  /** Only present when the server loaded them (the list does; most updates don't). */
  photos?: PhotoDTO[];
};

export type PhotoDTO = {
  id: string;
  width: number;
  height: number;
  /** Text read from the image, if any. */
  text: string;
};

export type CategoryDTO = {
  id: string;
  name: string;
  color: string;
  position: number;
  /** normal: dated reminders · list: dates hidden (books, movies) · kitchen: expiration dates */
  kind: CategoryKind;
  /** Sections shown stacked ("list") or as a row of tabs ("row"). */
  subLayout: "list" | "row";
  /** Set for a section of another category. */
  parentId: string | null;
  /** One-color symbol name from src/lib/icons.ts, or null. */
  icon: string | null;
};

/** A location on the map, without any reminder attached. */
export type Spot = { name: string; address?: string; lat: number; lng: number };

export type Place = {
  name: string;
  /** Street address or other detail shown under the name. */
  address?: string;
  lat: number;
  lng: number;
  /** Meters. */
  radius: number;
  on: "arrive" | "leave";
};

/** normal: dated reminders · list: dates hidden · kitchen: leftovers and food that expires ·
 * the rest are collections with their own page: long-term goals, recipes, places to go,
 * media (screenshots of books, shows, things to buy…), groceries (sorted by aisle), daily. */
export type CategoryKind = "normal" | "list" | "kitchen" | "longterm" | "recipes" | "places" | "media" | "groceries" | "daily" | "notes";
export const COLLECTION_KINDS: CategoryKind[] = ["longterm", "daily", "media", "places", "recipes", "groceries", "kitchen", "notes"];
export const isCollection = (k: CategoryKind) => COLLECTION_KINDS.includes(k);

/** Settings kept on the account, so every device and browser shares them. */
export type Prefs = {
  /** Sidebar / home groups that are folded up: "lists", "categories", "collections", or a category id. */
  collapsed?: string[];
  /** Turn on "nudge until done" for every new reminder that has a time. */
  autoNudge?: boolean;
  /** Default nudge interval, minutes. */
  nudgeMinutes?: number;
  /** Version of the built-in collections already created (so deleted ones stay deleted). */
  seeded?: number;
  /** Alarm sound name (see ALARM_SOUNDS). */
  alarmSound?: string;
  /** Morning summary notification. */
  morning?: { on: boolean; time: string; lat?: number; lng?: number; place?: string };
  /** Day (YYYY-MM-DD) the morning summary last went out. */
  morningSent?: string;
  /** Days a new leftover keeps, before the reminder (default 4). */
  leftoverDays?: number;
  /** Home page order, arranged by dragging: the list tiles, and the cards. */
  homeTiles?: string[];
  homeCards?: string[];
  /** Your own home sections ("House"), each showing the categories put in it. */
  homeGroups?: HomeGroup[];
  /** What the Collections card shows (default: every collection). */
  homeCollections?: string[];
  /** Sort choices for each list or category page ("c/<id>", "today"…). */
  sorts?: Record<string, { order: string; triggeredFirst: boolean; grouped: boolean }>;
};

/** A home page card of your own, like Media: its name and the categories in it. */
export type HomeGroup = { id: string; name: string; ids: string[] };
