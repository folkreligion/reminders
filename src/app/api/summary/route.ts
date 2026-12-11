import { handler, requireUser } from "@/lib/auth";
import { buildSummary } from "@/lib/summary";

export const dynamic = "force-dynamic";

/** The morning summary: still-to-do, focus, today's all-day items, and the weather. */
export const GET = handler(async () => {
  const u = await requireUser();
  return Response.json(await buildSummary(u));
});
