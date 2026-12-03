import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { handler, HttpError } from "@/lib/auth";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/session";

export const POST = handler(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  const email = String(body.email ?? "").trim().toLowerCase();
  const db = await getDb();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  const ok = user && (await bcrypt.compare(String(body.password ?? ""), user.passwordHash));
  if (!ok) throw new HttpError(401, "Wrong email or password");
  (await cookies()).set(SESSION_COOKIE, await signSession(user.id), sessionCookieOptions);
  return Response.json({ ok: true });
});
