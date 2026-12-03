import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { validTz } from "@/lib/tz";

export const dynamic = "force-dynamic";

export const GET = handler(async (req: Request) => {
  const u = await requireUser();
  const origin = new URL(req.url).origin;
  const inbound = process.env.INBOUND_EMAIL_ADDRESS; // e.g. abc123@inbound.postmarkapp.com
  const [local, domain] = inbound?.split("@") ?? [];
  return Response.json({
    email: u.email,
    timezone: u.timezone,
    captureUrl: `${origin}/api/capture?token=${u.inboxToken}`,
    inboxEmail: local && domain ? `${local}+${u.inboxToken}@${domain}` : null,
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? null,
  });
});

export const PATCH = handler(async (req: Request) => {
  const u = await requireUser();
  const body = (await req.json().catch(() => ({}))) as { timezone?: string };
  const tz = validTz(body.timezone);
  if (!tz) throw new HttpError(400, "Unknown time zone");
  const db = await getDb();
  await db.update(schema.users).set({ timezone: tz }).where(eq(schema.users.id, u.id));
  return Response.json({ ok: true });
});
