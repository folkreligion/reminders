import {
  type AnyPgColumn,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { Recurrence } from "@/lib/recurrence";
import type { CategoryKind, Place, Prefs, Spot } from "@/lib/types";

const ts = (name: string) => timestamp(name, { withTimezone: true });

export type { CategoryKind };

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  timezone: text("timezone").notNull().default("America/New_York"),
  // Secret used in the capture URL (Siri Shortcut) and inbound email address.
  inboxToken: text("inbox_token").notNull().unique(),
  // Whether new timers ring as alarms unless the reminder says otherwise.
  timerAlarm: boolean("timer_alarm").notNull().default(true),
  // When all-day reminders (a date with no time) go off, "HH:MM" local time.
  allDayTime: text("all_day_time").notNull().default("09:00"),
  // Settings that follow you to every device (sidebar groups, nudge defaults, alarm sound…).
  prefs: jsonb("prefs").$type<Prefs>().notNull().default({}),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull(),
    position: integer("position").notNull().default(0),
    // "normal": reminders with dates. "list": dates hidden (books, movies).
    // "kitchen": food with expiration dates, grouped by fridge/freezer/pantry.
    kind: text("kind").$type<CategoryKind>().notNull().default("normal"),
    // A section of another category (one level deep), e.g. House Work › Basement.
    // Deleting the parent makes its sections top-level categories.
    parentId: uuid("parent_id").references((): AnyPgColumn => categories.id, { onDelete: "set null" }),
    // A one-color symbol shown next to the name (see src/lib/icons.ts), e.g. "home".
    icon: text("icon"),
    // How its sections show on its page: stacked lists, or a row of tabs.
    subLayout: text("sub_layout").$type<"list" | "row">().notNull().default("list"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("categories_user_idx").on(t.userId)],
);

export const reminders = pgTable(
  "reminders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // null = Inbox
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    notes: text("notes").notNull().default(""),
    dueAt: ts("due_at"),
    allDay: boolean("all_day").notNull().default(false),
    recurrence: jsonb("recurrence").$type<Recurrence>(),
    nag: boolean("nag").notNull().default(false),
    nagMinutes: integer("nag_minutes").notNull().default(15),
    // Rings until stopped: loud in the open app, a notification every minute otherwise.
    alarm: boolean("alarm").notNull().default(false),
    notifiedAt: ts("notified_at"),
    // Extra alerts before the due time, in minutes (e.g. [1440, 60] = a day and an hour before).
    alerts: jsonb("alerts").$type<number[]>().notNull().default([]),
    // Times (ms) of early alerts already sent, and early alarms stopped in the app.
    alertsSent: jsonb("alerts_sent").$type<number[]>().notNull().default([]),
    alertsDone: jsonb("alerts_done").$type<number[]>().notNull().default([]),
    // A snoozed early alarm rings again at this time (before the due time).
    alertSnoozedUntil: ts("alert_snoozed_until"),
    completedAt: ts("completed_at"),
    // Set when a countdown timer was started; dueAt is when it ends.
    timerStartedAt: ts("timer_started_at"),
    // When snoozed: the time it was originally due, so repeats stay on schedule.
    snoozedFrom: ts("snoozed_from"),
    // For repeating reminders: the occurrence this one was created from.
    previousId: uuid("previous_id"),
    source: text("source").notNull().default("app"),
    // Kitchen items: the date it expires (no time) and where it's kept.
    expiresOn: date("expires_on", { mode: "string" }),
    storage: text("storage").$type<"fridge" | "freezer" | "pantry">(),
    // Location reminders (set on the iPhone): the phone reminds you on arriving or leaving.
    place: jsonb("place").$type<Place>(),
    // Starred as a focus task: collected in the Focus list.
    focused: boolean("focused").notNull().default(false),
    // Hand-arranged order (drag and drop) within its list.
    position: doublePrecision("position").notNull().default(0),
    // A step of another reminder (subtask).
    parentId: uuid("parent_id").references((): AnyPgColumn => reminders.id, { onDelete: "cascade" }),
    // Web page for it: a place's site, a product page, an article.
    url: text("url"),
    /** Where it is, for Places to Go (not a reminder trigger like `place`). */
    spot: jsonb("spot").$type<Spot>(),
    /** A book cover or movie poster (image URL). */
    cover: text("cover"),
    /** Places to Go: what kind of food, e.g. "Thai". */
    cuisine: text("cuisine"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("reminders_user_idx").on(t.userId, t.completedAt),
    index("reminders_due_idx").on(t.dueAt),
  ],
);

const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (v) => Buffer.from(v),
});

// Photos attached to reminders (e.g. screenshots of books and movies). Stored
// in Postgres, resized to ~1600px JPEG plus a small thumbnail.
export const photos = pgTable(
  "photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reminderId: uuid("reminder_id")
      .notNull()
      .references(() => reminders.id, { onDelete: "cascade" }),
    data: bytea("data").notNull(),
    thumb: bytea("thumb").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    // Text read from the image (on the phone or in the browser), if any.
    text: text("text").notNull().default(""),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("photos_reminder_idx").on(t.reminderId), index("photos_user_idx").on(t.userId)],
);

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Reminder = typeof reminders.$inferSelect;
export type Photo = typeof photos.$inferSelect;
