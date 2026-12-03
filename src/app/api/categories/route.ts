import { handler, HttpError, requireUser } from "@/lib/auth";
import { categoryDTO, createCategory, listCategories } from "@/lib/reminders";

export const dynamic = "force-dynamic";

export const GET = handler(async () => {
  const u = await requireUser();
  return Response.json((await listCategories(u.id)).map(categoryDTO));
});

export const POST = handler(async (req: Request) => {
  const u = await requireUser();
  const { name } = (await req.json().catch(() => ({}))) as { name?: string };
  if (!name?.trim()) throw new HttpError(400, "Give the category a name");
  return Response.json(categoryDTO(await createCategory(u.id, name)), { status: 201 });
});
