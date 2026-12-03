import "server-only";
import { and, asc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Category, Reminder, User } from "@/db/schema";
import { parseReminder } from "./parse";
import { nextOccurrence, type Recurrence } from "./recurrence";
import type { CategoryDTO, PhotoDTO, ReminderDTO } from "./types";

const { reminders, categories } = schema;

export const PALETTE = ["#2563eb", "#16a34a", "#db2777", "#ea580c", "#7c3aed", "#0891b2", "#ca8a04", "#dc2626"];

export function toDTO(r: Reminder, photos?: PhotoDTO[]): ReminderDTO {
  return {
    ...(photos ? { photos } : {}),
    id: r.id,
    categoryId: r.categoryId,
    title: r.title,
    notes: r.notes,
    dueAt: r.dueAt?.toISOString() ?? null,
    allDay: r.allDay,
    recurrence: r.recurrence ?? null,
    nag: r.nag,
    nagMinutes: r.nagMinutes,
    alarm: r.alarm,
    completedAt: r.completedAt?.toISOString() ?? null,
    source: r.source,
    timerStartedAt: r.timerStartedAt?.toISOString() ?? null,
    snoozedFrom: r.snoozedFrom?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

export function categoryDTO(c: Category): CategoryDTO {
  return { id: c.id, name: c.name, color: c.color, position: c.position };
}

export async function listCategories(userId: string) {
  const db = await getDb();
  return db
    .select()
    .from(categories)
    .where(eq(categories.userId, userId))
    .orderBy(asc(categories.position), asc(categories.createdAt));
}

export async function createCategory(userId: string, name: string) {
  const db = await getDb();
  const existing = await listCategories(userId);
  const [c] = await db
    .insert(categories)
    .values({
      userId,
      name: name.trim().slice(0, 60),
      color: PALETTE[existing.length % PALETTE.length],
      position: existing.length,
    })
    .returning();
  return c;
}

/**
 * Match a #tag to a category: exact name first, then a name starting with the
 * tag (#groc → Groceries), ignoring case, spaces and dashes. Unknown tags
 * create a new category.
 */
export async function resolveCategoryTag(userId: string, tag: string) {
  const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");
  const t = norm(tag);
  const all = await listCategories(userId);
  const hit = all.find((c) => norm(c.name) === t) ?? all.find((c) => norm(c.name).startsWith(t));
  if (hit) return hit;
  const pretty = tag.replace(/[_-]+/g, " ").replace(/^./, (ch) => ch.toUpperCase());
  return createCategory(userId, pretty);
}

export async function createFromText(
  user: User,
  text: string,
  opts: { source?: string; categoryId?: string | null; notes?: string; title?: string } = {},
) {
  const parsed = parseReminder(text, { timezone: user.timezone });
  // A suggested title (e.g. from a photo) is used unless the text has its own,
  // so "#movies" plus a screenshot becomes the movie's name.
  const ownTitle = /[\p{L}\p{N}]/u.test(text.replace(/(^|\s)[#!][\p{L}\p{N}_-]+/gu, " ")) ? parsed.title : "";
  const title = (ownTitle || opts.title?.trim() || parsed.title).slice(0, 500);
  if (!title) throw new Error("Nothing to add");
  let categoryId = opts.categoryId ?? null;
  if (parsed.categoryTag) categoryId = (await resolveCategoryTag(user.id, parsed.categoryTag)).id;
  if (categoryId) await assertCategory(user.id, categoryId);
  const db = await getDb();
  const [r] = await db
    .insert(reminders)
    .values({
      userId: user.id,
      categoryId,
      title,
      notes: (opts.notes ?? "").slice(0, 5000),
      dueAt: parsed.dueAt,
      allDay: parsed.allDay,
      recurrence: parsed.recurrence,
      nag: parsed.nag,
      timerStartedAt: parsed.timer ? new Date() : null,
      alarm: parsed.alarm ?? (parsed.timer ? user.timerAlarm : false),
      source: opts.source ?? "app",
    })
    .returning();
  return r;
}

async function assertCategory(userId: string, categoryId: string) {
  const db = await getDb();
  const [c] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)));
  if (!c) throw new Error("Unknown category");
}

/** Open reminders plus anything completed in the last 30 days. */
export async function listReminders(userId: string) {
  const db = await getDb();
  const since = new Date(Date.now() - 30 * 86400_000);
  return db
    .select()
    .from(reminders)
    .where(and(eq(reminders.userId, userId), or(isNull(reminders.completedAt), gte(reminders.completedAt, since))))
    .orderBy(sql`${reminders.dueAt} asc nulls last`, asc(reminders.createdAt));
}

export async function getReminder(userId: string, id: string) {
  const db = await getDb();
  const [r] = await db
    .select()
    .from(reminders)
    .where(and(eq(reminders.id, id), eq(reminders.userId, userId)));
  return r ?? null;
}

export type ReminderPatch = Partial<{
  title: string;
  notes: string;
  dueAt: string | null;
  allDay: boolean;
  recurrence: Recurrence | null;
  nag: boolean;
  nagMinutes: number;
  categoryId: string | null;
  completed: boolean;
  /** Push the due time to this moment without moving the repeat schedule. */
  snoozeUntil: string;
  /** Start a countdown of this many seconds from now, or null to cancel it. */
  timerSeconds: number | null;
  /** Ring as an alarm until stopped. */
  alarm: boolean;
}>;

export async function updateReminder(user: User, id: string, patch: ReminderPatch) {
  const db = await getDb();
  const current = await getReminder(user.id, id);
  if (!current) return null;
  if (patch.categoryId) await assertCategory(user.id, patch.categoryId);

  const set: Partial<typeof reminders.$inferInsert> = { updatedAt: new Date() };
  if (patch.title !== undefined) set.title = patch.title.trim().slice(0, 500) || current.title;
  if (patch.notes !== undefined) set.notes = patch.notes.slice(0, 5000);
  if (patch.allDay !== undefined) set.allDay = patch.allDay;
  if (patch.recurrence !== undefined) set.recurrence = patch.recurrence;
  if (patch.nag !== undefined) set.nag = patch.nag;
  if (patch.alarm !== undefined) set.alarm = patch.alarm;
  if (patch.nagMinutes !== undefined) set.nagMinutes = Math.min(24 * 60, Math.max(1, Math.round(patch.nagMinutes)));
  if (patch.categoryId !== undefined) set.categoryId = patch.categoryId;
  if (patch.dueAt !== undefined) {
    // Choosing a new time by hand replaces any timer or snooze.
    set.dueAt = patch.dueAt ? new Date(patch.dueAt) : null;
    set.notifiedAt = null; // new time → notify again
    set.timerStartedAt = null;
    set.snoozedFrom = null;
  }
  if (patch.timerSeconds !== undefined) {
    const now = new Date();
    if (patch.timerSeconds === null) {
      set.timerStartedAt = null;
    } else {
      set.timerStartedAt = now;
      set.dueAt = new Date(now.getTime() + Math.round(patch.timerSeconds) * 1000);
      // First timer on this reminder: follow the "timers ring as alarms" setting.
      if (patch.alarm === undefined && !current.timerStartedAt && !current.alarm) set.alarm = user.timerAlarm;
      set.allDay = false;
      set.notifiedAt = null;
      set.snoozedFrom = null;
    }
  }
  if (patch.snoozeUntil !== undefined) {
    const until = new Date(patch.snoozeUntil);
    // Remember the original time once, so repeats stay on schedule.
    set.snoozedFrom = current.snoozedFrom ?? current.dueAt ?? null;
    set.dueAt = until;
    set.allDay = false;
    set.notifiedAt = null;
    // A snoozed timer counts down again to the new time.
    if (current.timerStartedAt) set.timerStartedAt = new Date();
  }

  let spawned: Reminder | null = null;
  const updated = await db.transaction(async (tx) => {
    if (patch.completed === true && !current.completedAt) {
      set.completedAt = new Date();
      const rec = set.recurrence !== undefined ? set.recurrence : current.recurrence;
      // A snoozed repeat continues from when it was originally due.
      const snoozedFrom = set.snoozedFrom !== undefined ? set.snoozedFrom : current.snoozedFrom;
      const due = snoozedFrom ?? (set.dueAt !== undefined ? set.dueAt : current.dueAt);
      if (rec && due) {
        [spawned] = await tx
          .insert(reminders)
          .values({
            userId: user.id,
            categoryId: set.categoryId !== undefined ? set.categoryId : current.categoryId,
            title: set.title ?? current.title,
            notes: set.notes ?? current.notes,
            dueAt: nextOccurrence(due, rec, user.timezone),
            allDay: set.allDay ?? current.allDay,
            recurrence: rec,
            nag: set.nag ?? current.nag,
            nagMinutes: set.nagMinutes ?? current.nagMinutes,
            alarm: set.alarm ?? current.alarm,
            previousId: current.id,
            source: current.source,
          })
          .returning();
      }
    } else if (patch.completed === false && current.completedAt) {
      set.completedAt = null;
      // Undo: remove the next occurrence this completion created, if untouched.
      await tx
        .delete(reminders)
        .where(
          and(eq(reminders.userId, user.id), eq(reminders.previousId, current.id), isNull(reminders.completedAt)),
        );
    }
    const [u] = await tx.update(reminders).set(set).where(eq(reminders.id, id)).returning();
    return u;
  });
  return { reminder: updated, spawned: spawned as Reminder | null };
}

export async function deleteReminder(userId: string, id: string) {
  const db = await getDb();
  const res = await db
    .delete(reminders)
    .where(and(eq(reminders.id, id), eq(reminders.userId, userId)))
    .returning({ id: reminders.id });
  return res.length > 0;
}
