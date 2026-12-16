import "server-only";
import { and, asc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Category, CategoryKind, Reminder, User } from "@/db/schema";
import { matchTag, pathParent } from "./category-tree";
import { lookupTitle, matchNotes, mediaFromTyped, mediaKindOf, similarity, splitMediaNotes } from "./lookup";
import { KITCHEN_TAGS, kitchenDetails, kitchenReminderAt, type Storage } from "./kitchen";
import { parseHHMM, parseReminder } from "./parse";
import { TZDate } from "@date-fns/tz";
import { nextOccurrence, type Recurrence } from "./recurrence";
import { normalizeAlerts, pruneTimes } from "./alerts";
import { upcomingDay } from "./release";
import type { CategoryDTO, PhotoDTO, Place, ReminderDTO, Spot } from "./types";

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
    alerts: r.alerts ?? [],
    alertsDone: r.alertsDone ?? [],
    alertSnoozedUntil: r.alertSnoozedUntil?.toISOString() ?? null,
    completedAt: r.completedAt?.toISOString() ?? null,
    source: r.source,
    timerStartedAt: r.timerStartedAt?.toISOString() ?? null,
    snoozedFrom: r.snoozedFrom?.toISOString() ?? null,
    expiresOn: r.expiresOn ?? null,
    storage: r.storage ?? null,
    place: r.place ?? null,
    focused: r.focused ?? false,
    position: r.position ?? 0,
    parentId: r.parentId ?? null,
    url: r.url ?? null,
    spot: r.spot ?? null,
    cover: r.cover ?? null,
    cuisine: r.cuisine ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

export function categoryDTO(c: Category): CategoryDTO {
  return {
    id: c.id,
    name: c.name,
    color: c.color,
    position: c.position,
    kind: c.kind,
    parentId: c.parentId,
    icon: c.icon ?? null,
    subLayout: c.subLayout ?? "list",
  };
}

async function parentName(c: Category) {
  if (!c.parentId) return null;
  const db = await getDb();
  const [p] = await db.select({ name: categories.name }).from(categories).where(eq(categories.id, c.parentId));
  return p?.name ?? null;
}

async function isLeftoversParent(c: Category) {
  return /leftover/i.test((await parentName(c)) ?? "");
}

/** Built-in collections, created once per account (deleting one keeps it gone). */
const COLLECTIONS: { kind: CategoryKind; name: string; icon: string; color: string; sections?: [string, string][] }[] = [
  { kind: "longterm", name: "Long-term", icon: "hourglass", color: "#4f46e5" },
  { kind: "daily", name: "Daily", icon: "sunrise", color: "#f59e0b" },
  {
    kind: "media",
    name: "Media",
    icon: "photos",
    color: "#c026d3",
    sections: [["Books to read", "book"], ["Movies to watch", "film"], ["Shows to watch", "tv"], ["Music to hear", "music"], ["Things to buy", "cart"], ["Websites", "website"]],
  },
  { kind: "places", name: "Places to Go", icon: "map", color: "#16a34a" },
  { kind: "recipes", name: "Recipes", icon: "chef", color: "#ea580c" },
  { kind: "groceries", name: "Groceries", icon: "basket", color: "#0f8b8d" },
  { kind: "kitchen", name: "Leftovers", icon: "kitchen", color: "#e4572e" },
  { kind: "notes", name: "Notes", icon: "notebook", color: "#ca8a04" },
];
// Version 4: Notes.
const SEED_VERSION = 4;

export async function ensureCollections(user: User) {
  if ((user.prefs?.seeded ?? 0) >= SEED_VERSION) return false;
  const db = await getDb();
  // Claim the upgrade in one step, so two pages opening at once don't both add the lists.
  const claimed = await db
    .update(schema.users)
    .set({ prefs: sql`${schema.users.prefs} || ${JSON.stringify({ seeded: SEED_VERSION })}::jsonb` })
    .where(and(eq(schema.users.id, user.id), sql`coalesce((${schema.users.prefs}->>'seeded')::int, 0) < ${SEED_VERSION}`))
    .returning({ id: schema.users.id });
  if (!claimed.length) return false;
  const all = await listCategories(user.id);
  let position = all.filter((c) => !c.parentId).reduce((m, c) => Math.max(m, c.position + 1), 0);
  // An older Kitchen list: give it a Leftovers section (items there remind after a few days).
  const kitchenTop = all.find((c) => c.kind === "kitchen" && !c.parentId);
  if (kitchenTop && !all.some((c) => /leftover/i.test(c.name)))
    await db.insert(categories).values({
      userId: user.id, name: "Leftovers", color: kitchenTop.color, icon: "pot", kind: "kitchen", parentId: kitchenTop.id,
      position: all.filter((c) => c.parentId === kitchenTop.id).length,
    });
  // Version 3: Music under Media, and a Pantry for food with expiry dates.
  const mediaTop = all.find((c) => c.kind === "media" && !c.parentId);
  if (mediaTop && !all.some((c) => c.parentId === mediaTop.id && /music|album|song/i.test(c.name)))
    await db.insert(categories).values({
      userId: user.id, name: "Music to hear", color: mediaTop.color, icon: "music", kind: "media", parentId: mediaTop.id,
      position: all.filter((c) => c.parentId === mediaTop.id).length,
    });
  if (!all.some((c) => /pantry/i.test(c.name)))
    await db.insert(categories).values({ userId: user.id, name: "Pantry", color: "#b45309", icon: "box", kind: "kitchen", position: position++ });
  for (const col of COLLECTIONS) {
    if (all.some((c) => c.kind === col.kind && !c.parentId)) continue;
    const [parent] = await db
      .insert(categories)
      .values({ userId: user.id, name: col.name, color: col.color, icon: col.icon, kind: col.kind, position: position++ })
      .returning();
    for (const [i, [name, icon]] of (col.sections ?? []).entries())
      await db.insert(categories).values({ userId: user.id, name, color: col.color, icon, kind: col.kind, parentId: parent.id, position: i });
  }
  return true;
}

/** Puts the given reminders (or categories) in this order. */
export async function reorder(userId: string, table: "reminders" | "categories", ids: string[]) {
  const db = await getDb();
  const t = table === "reminders" ? reminders : categories;
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries())
      await tx.update(t).set({ position: i }).where(and(eq(t.id, id), eq(t.userId, userId)));
  });
}

export async function listCategories(userId: string) {
  const db = await getDb();
  return db
    .select()
    .from(categories)
    .where(eq(categories.userId, userId))
    .orderBy(asc(categories.position), asc(categories.createdAt));
}

/** A sensible type for a new category from its name. */
export function kindForName(name: string): CategoryKind {
  if (/^(kitchen|pantry|fridge|freezer|food|leftovers?)$/i.test(name.trim())) return "kitchen";
  if (/\b(movies?|books?|films?|reading|to read|watch ?list|shows?|tv)\b/i.test(name)) return "list";
  return "normal";
}

export class CategoryError extends Error {}

/** Checks that `parentId` can hold sections: yours, and not itself a section. */
export async function assertSectionParent(userId: string, parentId: string, childId?: string) {
  const all = await listCategories(userId);
  const parent = all.find((c) => c.id === parentId);
  if (!parent) throw new CategoryError("Unknown category");
  if (parent.parentId) throw new CategoryError("Sections can't have sections of their own");
  if (childId && parentId === childId) throw new CategoryError("A category can't be a section of itself");
  if (childId && all.some((c) => c.parentId === childId)) throw new CategoryError("This category has sections, so it can't become one");
  return { parent, all };
}

/** A new category, or with `parentId`, a section of one (it takes the parent's color and type). */
export async function createCategory(userId: string, name: string, kind?: CategoryKind, parentId?: string | null) {
  const db = await getDb();
  const existing = await listCategories(userId);
  const parent = parentId ? (await assertSectionParent(userId, parentId)).parent : null;
  const siblings = existing.filter((c) => (c.parentId ?? null) === (parent?.id ?? null));
  const [c] = await db
    .insert(categories)
    .values({
      userId,
      name: name.trim().slice(0, 60),
      color: parent?.color ?? PALETTE[existing.length % PALETTE.length],
      position: siblings.length ? Math.max(...siblings.map((s) => s.position)) + 1 : 0,
      kind: kind ?? (parent ? parent.kind : kindForName(name)),
      parentId: parent?.id ?? null,
    })
    .returning();
  return c;
}

/**
 * Match a #tag to a category: exact name first, then a name starting with the
 * tag (#groc → Groceries), ignoring case, spaces and dashes. Unknown tags
 * create a new category.
 */
export async function resolveCategoryTag(userId: string, tag: string, contextId?: string | null) {
  const all = await listCategories(userId);
  const hit = matchTag(tag, all, contextId);
  if (hit) return hit;
  const pretty = (s: string) => s.replace(/[_-]+/g, " ").replace(/^./, (ch) => ch.toUpperCase());
  const [first, section] = tag.split("/");
  if (section !== undefined) {
    // #house/attic: a new section of House Work (or a new category if "house" isn't one).
    const parent = pathParent(tag, all);
    if (parent) return createCategory(userId, pretty(section), undefined, parent.id);
    const p = await createCategory(userId, pretty(first));
    return createCategory(userId, pretty(section), undefined, p.id);
  }
  // #leftovers, #fridge, #pantry… go to the Kitchen (made if missing).
  if (KITCHEN_TAGS.includes(first.toLowerCase())) return createCategory(userId, "Kitchen", "kitchen");
  return createCategory(userId, pretty(first));
}

export async function createFromText(
  user: User,
  text: string,
  opts: { source?: string; categoryId?: string | null; notes?: string; title?: string; creator?: string; day?: string; parentId?: string | null; cover?: string | null; url?: string | null; exact?: boolean; release?: string | null; year?: number | null } = {},
) {
  const parsed = parseReminder(text, { timezone: user.timezone, allDayTime: user.allDayTime });
  // No date typed, but added from a day's list: that day, as an all-day reminder.
  if (!parsed.dueAt && opts.day) {
    const [y, m, d] = opts.day.split("-").map(Number);
    const [h, min] = parseHHMM(user.allDayTime);
    parsed.dueAt = new Date(new TZDate(y, m - 1, d, h, min, user.timezone).getTime());
    parsed.allDay = true;
  }
  // A suggested title (e.g. from a photo) is used unless the text has its own,
  // so "#movies" plus a screenshot becomes the movie's name.
  const ownTitle = /[\p{L}\p{N}]/u.test(text.replace(/(^|\s)[#!][\p{L}\p{N}_-]+/gu, " ")) ? parsed.title : "";
  if (!ownTitle && !opts.title?.trim() && !parsed.title) throw new Error("Nothing to add");
  let category: Category | null = null;
  // From inside a category, #tags look at its sections first.
  if (parsed.categoryTag) category = await resolveCategoryTag(user.id, parsed.categoryTag, opts.categoryId);
  else if (opts.categoryId) category = await assertCategory(user.id, opts.categoryId);
  const categoryId = category?.id ?? null;
  // Kitchen: the date is when it expires; you're reminded a bit before.
  const kitchen =
    category?.kind === "kitchen"
      ? kitchenDetails(text, parsed, {
          timezone: user.timezone,
          leftoverDays: user.prefs?.leftoverDays,
          leftovers: /leftover/i.test(category.name) || (await isLeftoversParent(category)),
          // The Pantry list: things kept in the cupboard.
          storage: /pantry/i.test(category.name) || /pantry/i.test((await parentName(category)) ?? "") ? "pantry" : undefined,
        })
      : null;
  // A note: its words as typed ("call about the lease Friday" is a note, not a reminder).
  if (category?.kind === "notes") {
    parsed.dueAt = null;
    parsed.recurrence = null;
    parsed.nag = false;
    parsed.alarm = false;
    parsed.title = text.replace(/(^|\s)#[\p{L}\p{N}_/-]+/gu, " ").replace(/\s{2,}/g, " ").trim() || parsed.title;
  }
  let title = ((kitchen && ownTitle ? kitchen.title : category?.kind === "notes" ? parsed.title : ownTitle) || opts.title?.trim() || parsed.title).slice(0, 500);
  // "Chicken tikka https://…": the link is kept as the reminder's link, not in its name.
  const typedUrl = findUrl(text);
  if (typedUrl && title.includes(typedUrl) && title.replace(typedUrl, "").trim()) title = title.replace(typedUrl, "").replace(/\s{2,}/g, " ").trim();
  let notes = opts.notes ?? "";
  // Books, movies, TV: "The Strangers by Naomi Alderman", or the author typed
  // in its own box, keeps title and author apart.
  const media = mediaKindOf(category);
  let cover: string | null = opts.cover ?? null;
  let release: string | null = opts.release ?? null;
  if (ownTitle && !notes && (media || opts.creator?.trim())) {
    const m = mediaFromTyped(title, media ?? "book", opts.creator, opts.year);
    if (m) ({ title, notes } = m);
    // Look it up: its real pages (Google Books, Wikipedia, IMDb) and cover.
    // A slow source doesn't hold up adding it.
    const creator = m ? splitMediaNotes(m.notes).head?.creator ?? null : null;
    const found = opts.exact ? null : await Promise.race([
      lookupTitle(title, media ?? "book", creator).catch(() => null),
      new Promise<null>((ok) => setTimeout(() => ok(null), 4500)),
    ]);
    if (found) {
      if (similarity(found.title, title) >= 0.9) title = found.title;
      notes = matchNotes({ ...found, creator: creator ?? found.creator, year: opts.year ?? found.year });
      cover = found.cover;
      release ??= found.release ?? null;
    }
  }
  // A movie that isn't out yet: an all-day reminder on the day it comes out
  // (unless a date was typed).
  if (release && !parsed.dueAt && !kitchen) {
    const day = upcomingDay(release, user);
    if (day) {
      parsed.dueAt = day;
      parsed.allDay = true;
    }
  }
  // Daily: shows up every day until you take it off the list.
  if (category?.kind === "daily" && !kitchen) {
    parsed.recurrence ??= { freq: "daily", interval: 1 };
    if (!parsed.dueAt) {
      const now = new TZDate(Date.now(), user.timezone);
      const [h, min] = parseHHMM(user.allDayTime);
      parsed.dueAt = new Date(new TZDate(now.getFullYear(), now.getMonth(), now.getDate(), h, min, user.timezone).getTime());
      parsed.allDay = true;
    }
  }
  const db = await getDb();
  // A step of another reminder goes in the same list.
  const parentId = opts.parentId ? (await getReminder(user.id, opts.parentId))?.id : null;
  if (opts.parentId && !parentId) throw new Error("Unknown reminder");
  const [r] = await db
    .insert(reminders)
    .values({
      userId: user.id,
      categoryId,
      title,
      notes: notes.slice(0, 5000),
      dueAt: kitchen ? kitchenReminderAt(kitchen.expiresOn, kitchen.storage, user.timezone, new Date(), user.allDayTime) : parsed.dueAt,
      allDay: kitchen ? false : parsed.allDay,
      recurrence: kitchen ? null : parsed.recurrence,
      nag: parsed.nag,
      timerStartedAt: null,
      expiresOn: kitchen?.expiresOn ?? null,
      storage: kitchen?.storage ?? null,
      alarm: parsed.alarm ?? false,
      // "Nudge until done" for everything with a time, if that's turned on in Settings.
      ...(user.prefs?.autoNudge && parsed.dueAt && !kitchen ? { nag: true } : {}),
      nagMinutes: user.prefs?.nudgeMinutes ?? 60,
      position: Date.now() / 1000, // after anything arranged by hand
      parentId: parentId ?? null,
      url: opts.url ?? findUrl(text) ?? findUrl(notes),
      cover,
      source: opts.source ?? "app",
    })
    .returning();
  return r;
}

async function assertCategory(userId: string, categoryId: string) {
  const db = await getDb();
  const [c] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)));
  if (!c) throw new Error("Unknown category");
  return c;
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
  /** Extra alerts, minutes before the due time. */
  alerts: number[];
  /** Stop an early alarm that's ringing (the time, in ms, it went off). */
  dismissAlert: number;
  /** Snooze a ringing early alarm until this time (ISO), or null. */
  alertSnoozeUntil: string | null;
  /** Kitchen: YYYY-MM-DD it expires (the reminder moves to match), or null. */
  expiresOn: string | null;
  storage: Storage | null;
  place: Place | null;
  spot: Spot | null;
  focused: boolean;
  position: number;
  parentId: string | null;
  url: string | null;
  cover: string | null;
  cuisine: string | null;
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
  if (patch.alerts !== undefined) set.alerts = normalizeAlerts(patch.alerts);
  if (patch.dismissAlert !== undefined)
    set.alertsDone = pruneTimes([...(current.alertsDone ?? []), patch.dismissAlert], Date.now());
  if (patch.alertSnoozeUntil !== undefined) set.alertSnoozedUntil = patch.alertSnoozeUntil ? new Date(patch.alertSnoozeUntil) : null;
  if (patch.nagMinutes !== undefined) set.nagMinutes = Math.min(24 * 60, Math.max(1, Math.round(patch.nagMinutes)));
  if (patch.categoryId !== undefined) set.categoryId = patch.categoryId;
  if (patch.storage !== undefined) set.storage = patch.storage;
  if (patch.place !== undefined) set.place = patch.place;
  if (patch.spot !== undefined) set.spot = patch.spot;
  if (patch.focused !== undefined) set.focused = patch.focused;
  if (patch.position !== undefined) set.position = patch.position;
  if (patch.url !== undefined) set.url = patch.url?.trim() || null;
  if (patch.cover !== undefined) set.cover = patch.cover?.trim() || null;
  if (patch.cuisine !== undefined) set.cuisine = patch.cuisine?.trim().slice(0, 60) || null;
  if (patch.parentId !== undefined) {
    if (patch.parentId === id) throw new Error("Unknown reminder");
    if (patch.parentId && !(await getReminder(user.id, patch.parentId))) throw new Error("Unknown reminder");
    set.parentId = patch.parentId;
  }
  if ((patch.expiresOn !== undefined || patch.storage !== undefined) && patch.dueAt === undefined) {
    const expiresOn = patch.expiresOn !== undefined ? patch.expiresOn : current.expiresOn;
    if (patch.expiresOn !== undefined) set.expiresOn = patch.expiresOn;
    set.dueAt = kitchenReminderAt(expiresOn, set.storage ?? current.storage ?? "fridge", user.timezone, new Date(), user.allDayTime);
    set.allDay = false;
    set.notifiedAt = null;
    set.timerStartedAt = null;
    set.snoozedFrom = null;
  }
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
            alerts: set.alerts ?? current.alerts,
            place: set.place !== undefined ? set.place : current.place,
            focused: set.focused ?? current.focused,
            position: current.position,
            parentId: current.parentId,
            url: set.url !== undefined ? set.url : current.url,
            spot: set.spot !== undefined ? set.spot : current.spot,
            cover: set.cover !== undefined ? set.cover : current.cover,
            cuisine: set.cuisine !== undefined ? set.cuisine : current.cuisine,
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

/**
 * The all-day time changed: move open all-day reminders (same date, new
 * time) and kitchen reminders to it. Returns how many moved.
 */
export async function moveAllDayReminders(user: User, allDayTime: string) {
  const [h, m] = parseHHMM(allDayTime);
  const db = await getDb();
  const open = await db
    .select()
    .from(reminders)
    .where(and(eq(reminders.userId, user.id), isNull(reminders.completedAt)));
  const now = new Date();
  let moved = 0;
  for (const r of open) {
    let dueAt: Date | null = null;
    if (r.expiresOn) {
      dueAt = kitchenReminderAt(r.expiresOn, r.storage ?? "fridge", user.timezone, now, allDayTime);
    } else if (r.allDay && r.dueAt && !r.snoozedFrom) {
      const d = new TZDate(r.dueAt.getTime(), user.timezone);
      dueAt = new Date(new TZDate(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, user.timezone).getTime());
    } else continue;
    if (!dueAt || dueAt.getTime() === r.dueAt?.getTime()) continue;
    await db
      .update(reminders)
      .set({ dueAt, updatedAt: now, ...(dueAt > now ? { notifiedAt: null } : {}) })
      .where(eq(reminders.id, r.id));
    moved++;
  }
  return moved;
}

/** The first web address in some text, if any. */
export function findUrl(text: string): string | null {
  const m = text.match(/\bhttps?:\/\/[^\s<>"')]+/i);
  return m ? m[0].replace(/[.,;:!?]+$/, "") : null;
}
