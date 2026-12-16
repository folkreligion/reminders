import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { assertSectionParent, CategoryError, categoryDTO } from "@/lib/reminders";

type Ctx = { params: Promise<{ id: string }> };
const { categories } = schema;

const Patch = z
  .object({
    name: z.string().trim().min(1).max(60),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    position: z.number().int().min(0),
    kind: z.enum(["normal", "list", "kitchen", "longterm", "recipes", "places", "media", "groceries", "daily", "notes"]),
    subLayout: z.enum(["list", "row"]),
    // Make it a section of another category, or top-level again with null.
    parentId: z.string().uuid().nullable(),
    icon: z.string().regex(/^[a-z0-9-]{1,40}$/).nullable(),
  })
  .partial();

export const PATCH = handler(async (req: Request, { params }: Ctx) => {
  const u = await requireUser();
  const { id } = await params;
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Invalid input");
  if (parsed.data.parentId) {
    try {
      await assertSectionParent(u.id, parsed.data.parentId, id);
    } catch (e) {
      if (e instanceof CategoryError) throw new HttpError(400, e.message);
      throw e;
    }
  }
  const db = await getDb();
  const [c] = await db
    .update(categories)
    .set(parsed.data)
    .where(and(eq(categories.id, id), eq(categories.userId, u.id)))
    .returning();
  if (!c) throw new HttpError(404, "Not found");
  return Response.json(categoryDTO(c));
});

// Deleting a category moves its reminders back to the Inbox.
export const DELETE = handler(async (_req: Request, { params }: Ctx) => {
  const u = await requireUser();
  const { id } = await params;
  const db = await getDb();
  const res = await db
    .delete(categories)
    .where(and(eq(categories.id, id), eq(categories.userId, u.id)))
    .returning({ id: categories.id });
  if (!res.length) throw new HttpError(404, "Not found");
  return Response.json({ ok: true });
});
