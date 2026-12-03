import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { handler, newToken, requireUser } from "@/lib/auth";

// Issue a new capture token (invalidates the old Shortcut URL and email address).
export const POST = handler(async () => {
  const u = await requireUser();
  const db = await getDb();
  await db.update(schema.users).set({ inboxToken: newToken() }).where(eq(schema.users.id, u.id));
  return Response.json({ ok: true });
});
