import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";

export async function userByToken(token: string | null | undefined) {
  if (!token || token.length < 10) return null;
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.inboxToken, token));
  return u ?? null;
}
