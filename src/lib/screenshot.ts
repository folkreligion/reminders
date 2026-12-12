import "server-only";
import type { User } from "@/db/schema";
import { mediaRoot, sectionTarget, sortScreenshot, type Sorted } from "./media-capture";
import { addPhoto, PhotoError } from "./photos";
import { createFromText, deleteReminder, listCategories } from "./reminders";
import { catLabel } from "./category-tree";
import type { PhotoDTO } from "./types";

/**
 * A new reminder from a screenshot: look up what it shows, file it in the
 * right Media section (when it's sent to Media, or from home), and attach
 * the photo. Typed text with a #tag still decides the list.
 */
export async function addScreenshot(
  user: User,
  o: { typed: string; imageText: string; image: Buffer | null; categoryId: string | null; notes?: string; source?: string },
) {
  const sorted: Sorted = await sortScreenshot(o.imageText).catch(() => ({
    section: null, title: "Screenshot", notes: "", links: [], url: null, matches: [],
  }));
  const cats = await listCategories(user.id);
  let categoryId = o.categoryId;
  const tagged = /(^|\s)#[\p{L}\p{N}_-]+/u.test(o.typed);
  if (sorted.section && !tagged) {
    const root = mediaRoot(cats, categoryId) ?? (!categoryId ? cats.find((c) => c.kind === "media" && !c.parentId) ?? null : null);
    if (root) categoryId = sectionTarget(cats, root.id, sorted.section);
  }
  const notes = [sorted.notes, o.notes].filter(Boolean).join("\n\n") || undefined;
  const r = await createFromText(user, o.typed, { source: o.source, categoryId, title: sorted.title, notes, cover: sorted.cover ?? null, release: sorted.matches[0]?.release ?? null });
  let photo: PhotoDTO | null = null;
  if (o.image) {
    try {
      photo = await addPhoto(user.id, r.id, o.image, o.imageText);
    } catch (e) {
      await deleteReminder(user.id, r.id);
      throw e;
    }
  }
  const cat = cats.find((c) => c.id === r.categoryId);
  return { r, photo, sorted, where: cat ? catLabel(cat, cats) : "Inbox" };
}
export { PhotoError };
