import "server-only";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { SESSION_COOKIE, verifySession } from "./session";

export async function currentUserId(): Promise<string | null> {
  const jar = await cookies();
  return verifySession(jar.get(SESSION_COOKIE)?.value);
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

/** Wrap a route handler so HttpErrors become JSON responses. */
export function handler<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (e) {
      // `message` too, so a Siri Shortcut showing "message" also shows errors.
      if (e instanceof HttpError) return Response.json({ error: e.message, message: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: "Something went wrong" }, { status: 500 });
    }
  };
}

export function newToken(bytes = 18) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, bytes * 2);
}
