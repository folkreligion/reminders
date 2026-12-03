import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { handler, HttpError, requireUser } from "@/lib/auth";

const Sub = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string(), auth: z.string() }),
});

export const POST = handler(async (req: Request) => {
  const u = await requireUser();
  const parsed = Sub.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Invalid subscription");
  const { endpoint, keys } = parsed.data;
  const db = await getDb();
  await db
    .insert(schema.pushSubscriptions)
    .values({ userId: u.id, endpoint, p256dh: keys.p256dh, auth: keys.auth })
    .onConflictDoUpdate({
      target: schema.pushSubscriptions.endpoint,
      set: { userId: u.id, p256dh: keys.p256dh, auth: keys.auth },
    });
  return Response.json({ ok: true });
});

export const DELETE = handler(async (req: Request) => {
  const u = await requireUser();
  const { endpoint } = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (!endpoint) throw new HttpError(400, "Missing endpoint");
  const db = await getDb();
  await db
    .delete(schema.pushSubscriptions)
    .where(and(eq(schema.pushSubscriptions.endpoint, endpoint), eq(schema.pushSubscriptions.userId, u.id)));
  return Response.json({ ok: true });
});
