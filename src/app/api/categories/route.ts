import { z } from "zod";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { CategoryError, categoryDTO, createCategory, ensureCollections, listCategories } from "@/lib/reminders";

export const dynamic = "force-dynamic";

export const GET = handler(async () => {
  const u = await requireUser();
  await ensureCollections(u);
  return Response.json((await listCategories(u.id)).map(categoryDTO));
});

const Body = z.object({ name: z.string().trim().min(1).max(60), parentId: z.string().uuid().nullable().optional() });

/** A new category, or a section of one with parentId. */
export const POST = handler(async (req: Request) => {
  const u = await requireUser();
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Give the category a name");
  try {
    return Response.json(categoryDTO(await createCategory(u.id, body.data.name, undefined, body.data.parentId)), { status: 201 });
  } catch (e) {
    if (e instanceof CategoryError) throw new HttpError(400, e.message);
    throw e;
  }
});
