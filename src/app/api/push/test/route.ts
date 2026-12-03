import { handler, HttpError, requireUser } from "@/lib/auth";
import { pushConfigured, sendToUser } from "@/lib/push";

export const POST = handler(async () => {
  const u = await requireUser();
  if (!pushConfigured()) throw new HttpError(503, "Push isn't set up on the server yet (VAPID keys missing)");
  const sent = await sendToUser(u.id, { title: "Notifications are working", body: "You'll get reminders here.", tag: "test" });
  return Response.json({ sent });
});
