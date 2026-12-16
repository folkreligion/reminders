import "server-only";
import { cookies, headers } from "next/headers";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { SESSION_COOKIE, verifySession } from "./session";
import { markChanged } from "./wake";

/**
 * The signed-in user: the browser's session cookie, or for the iPhone app the
 * same signed session sent as "Authorization: Bearer <token>".
 */
export async function currentUserId(): Promise<string | null> {
  const jar = await cookies();
  const fromCookie = await verifySession(jar.get(SESSION_COOKIE)?.value);
  if (fromCookie) return fromCookie;
  const auth = (await headers()).get("authorization");
  const bearer = auth?.match(/^Bearer\s+(.+)$/i)?.[1];
  return bearer ? verifySession(bearer) : null;
}

export async function currentUser() {
  const id = await currentUserId();
  if (!id) return null;
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, id));
  return u ?? null;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** For route handlers. Clears a login cookie whose account no longer exists. */
export async function requireUser() {
  const u = await currentUser();
  if (!u) {
    const jar = await cookies();
    if (jar.has(SESSION_COOKIE)) jar.delete(SESSION_COOKIE);
    throw new HttpError(401, "Not signed in");
  }
  return u;
}

/**
 * Wrap a route handler so HttpErrors become JSON responses. After any write,
 * the notification check is told to look at the database again.
 */
export function handler<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    const req = args[0];
    const writes = req instanceof Request && req.method !== "GET" && req.method !== "HEAD";
    try {
      return await fn(...args);
    } catch (e) {
      // `message` too, so a Siri Shortcut showing "message" also shows errors.
      if (e instanceof HttpError) return Response.json({ error: e.message, message: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: "Something went wrong" }, { status: 500 });
    } finally {
      if (writes) await markChanged();
    }
  };
}

export function newToken(bytes = 18) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, bytes * 2);
}
