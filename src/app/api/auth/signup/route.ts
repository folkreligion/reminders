import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { handler, HttpError, newToken } from "@/lib/auth";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/session";
import { createCategory } from "@/lib/reminders";
import { validTz } from "@/lib/tz";

const Body = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  timezone: z.string().optional(),
});

export const POST = handler(async (req: Request) => {
  if (process.env.ALLOW_SIGNUPS === "false") throw new HttpError(403, "Sign-ups are closed");
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid input");
  const { email, password } = parsed.data;
  const timezone = validTz(parsed.data.timezone) ?? "America/New_York";

  const db = await getDb();
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
  if (exists) throw new HttpError(409, "An account with that email already exists");

  const [user] = await db
    .insert(schema.users)
    .values({ email, passwordHash: await bcrypt.hash(password, 10), timezone, inboxToken: newToken() })
    .returning();
  for (const name of ["Personal", "Work", "Errands", "Kitchen"]) await createCategory(user.id, name);

  const token = await signSession(user.id);
  // The iPhone app keeps the token itself (sent back as a Bearer header); browsers get a cookie.
  if (req.headers.get("x-client") === "ios") return Response.json({ ok: true, token });
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions);
  return Response.json({ ok: true });
});

