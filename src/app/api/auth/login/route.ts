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
  const token = await signSession(user.id);
  // The iPhone app keeps the token itself (sent back as a Bearer header); browsers get a cookie.
  if (req.headers.get("x-client") === "ios") return Response.json({ ok: true, token });
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions);
  return Response.json({ ok: true });
});
