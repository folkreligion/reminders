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
  kind: "normal" | "list" | "kitchen";
  /** Set for a section of another category. */
  parentId: string | null;
  /** One-color symbol name from src/lib/icons.ts, or null. */
  icon: string | null;
};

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
