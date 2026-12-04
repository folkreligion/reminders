import "server-only";
import * as webpush from "web-push";
import { eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db";

let configured = false;
export function pushConfigured() {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  if (!configured) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@example.com", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    configured = true;
  }
  return true;
}

export type PushPayload = {
  title: string;
  body?: string;
  tag?: string;
  url?: string;
  reminderId?: string;
  renotify?: boolean;
  /** Rings as an alarm: the notification's Snooze is short (10 min). */
  alarm?: boolean;
  /** An early alert ("1 hour before"): Snooze snoozes just this alert. */
  alertAt?: number;
};

/** Send to every device the user has enabled. Returns how many got it. */
export async function sendToUser(userId: string, payload: PushPayload) {
  if (!pushConfigured()) return 0;
  const db = await getDb();
  const subs = await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId));
  const dead: string[] = [];
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 60 * 60 },
        );
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) dead.push(s.id);
        else console.error("push failed", code, e);
      }
    }),
  );
  if (dead.length) await db.delete(schema.pushSubscriptions).where(inArray(schema.pushSubscriptions.id, dead));
  return sent;
}
