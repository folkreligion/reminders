import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import sharp, { type Sharp } from "sharp";
import { getDb, schema } from "@/db";
import type { Photo } from "@/db/schema";
import type { PhotoDTO } from "./types";

const { photos, reminders } = schema;

/** Vercel caps request bodies at 4.5 MB. */
export const MAX_UPLOAD_BYTES = 4_400_000;
export const MAX_PHOTOS_PER_REMINDER = 10;

export class PhotoError extends Error {}

/** Re-encode any image as a ~1600px JPEG plus a small thumbnail, fixing phone rotation. */
export async function processImage(input: Buffer) {
  let base: Sharp;
  try {
    base = sharp(input, { failOn: "none" }).rotate();
    await base.metadata();
  } catch {
    throw new PhotoError("That file isn't an image this app can read. Try a JPEG or PNG.");
  }
  const main = await base
    .clone()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 72, mozjpeg: true })
    .toBuffer({ resolveWithObject: true })
    .catch(() => {
      throw new PhotoError("That file isn't an image this app can read. Try a JPEG or PNG.");
    });
  const thumb = await base.clone().resize({ width: 240, height: 240, fit: "cover", position: "top" }).jpeg({ quality: 70 }).toBuffer();
  return { data: main.data, width: main.info.width, height: main.info.height, thumb };
}

export function photoDTO(p: Pick<Photo, "id" | "width" | "height" | "text">): PhotoDTO {
  return { id: p.id, width: p.width, height: p.height, text: p.text };
}

export async function addPhoto(userId: string, reminderId: string, input: Buffer, text = "") {
  if (input.length > MAX_UPLOAD_BYTES) throw new PhotoError("That photo is too large (over 4 MB).");
  const db = await getDb();
  const [r] = await db
    .select({ id: reminders.id })
    .from(reminders)
    .where(and(eq(reminders.id, reminderId), eq(reminders.userId, userId)));
  if (!r) throw new PhotoError("Reminder not found");
  const existing = await db.select({ id: photos.id }).from(photos).where(eq(photos.reminderId, reminderId));
  if (existing.length >= MAX_PHOTOS_PER_REMINDER) throw new PhotoError(`Up to ${MAX_PHOTOS_PER_REMINDER} photos per reminder.`);
  const img = await processImage(input);
  const [p] = await db
    .insert(photos)
    .values({ userId, reminderId, ...img, text: text.slice(0, 5000) })
    .returning({ id: photos.id, width: photos.width, height: photos.height, text: photos.text });
  return photoDTO(p);
}

/** Photo details (no image bytes) for the given reminders, grouped by reminder. */
export async function photosByReminder(userId: string, reminderIds: string[]) {
  const out = new Map<string, PhotoDTO[]>();
  if (!reminderIds.length) return out;
  const db = await getDb();
  const rows = await db
    .select({ id: photos.id, reminderId: photos.reminderId, width: photos.width, height: photos.height, text: photos.text })
    .from(photos)
    .where(and(eq(photos.userId, userId), inArray(photos.reminderId, reminderIds)))
    .orderBy(photos.createdAt);
  for (const p of rows) {
    const list = out.get(p.reminderId) ?? [];
    list.push(photoDTO(p));
    out.set(p.reminderId, list);
  }
  return out;
}

export async function getPhotoBytes(userId: string, id: string, thumb: boolean) {
  const db = await getDb();
  const [p] = await db
    .select({ bytes: thumb ? photos.thumb : photos.data })
    .from(photos)
    .where(and(eq(photos.id, id), eq(photos.userId, userId)));
  return p?.bytes ?? null;
}

export async function setPhotoText(userId: string, id: string, text: string) {
  const db = await getDb();
  const [p] = await db
    .update(photos)
    .set({ text: text.slice(0, 5000) })
    .where(and(eq(photos.id, id), eq(photos.userId, userId)))
    .returning({ id: photos.id, width: photos.width, height: photos.height, text: photos.text });
  return p ? photoDTO(p) : null;
}

export async function deletePhoto(userId: string, id: string) {
  const db = await getDb();
  const rows = await db.delete(photos).where(and(eq(photos.id, id), eq(photos.userId, userId))).returning({ id: photos.id });
  return rows.length > 0;
}

/** Pull an image file out of a multipart form, whatever the field is called. */
export function imageFromForm(form: FormData): File | null {
  for (const [, v] of form.entries()) if (typeof v !== "string" && v.size > 0) return v;
  return null;
}
