import "server-only";
import { getCache } from "@vercel/functions";
import { needsCheckFrom, type Plan } from "./wake-plan";

/**
 * Lets the every-minute notification check skip the database when nothing can
 * be due, so the database can go to sleep between reminders (Neon bills for
 * every minute it is awake).
 *
 * After each real check the dispatcher saves when the next thing is due (a
 * reminder, a nag, an early alert, a morning summary). Any change made through
 * the API marks the plan stale, so the next minute's check reads the database
 * again. The cache is a hint only: if it is empty or unreachable, the check
 * simply runs.
 */

/** Even with nothing due, look at the database this often, just in case. */
export const MAX_SLEEP_MS = 3 * 3600_000;

const cache = () => getCache({ namespace: "dispatch" });


/** Called after any API write: the saved plan may be out of date. */
export async function markChanged() {
  try {
    await cache().set("changedAt", Date.now(), { ttl: 86_400 });
  } catch {
    // If this fails the plan still ends within MAX_SLEEP_MS.
  }
}

/** True when the database has to be checked this minute. */
export async function needsCheck(now: number) {
  try {
    const c = cache();
    const [plan, changedAt] = (await Promise.all([c.get("plan"), c.get("changedAt")])) as [Plan | null, number | null];
    return needsCheckFrom(plan, changedAt, now);
  } catch {
    return true;
  }
}

/** `at` is when the check began reading, so a change during it still counts. */
export async function savePlan(at: number, nextAt: number) {
  try {
    await cache().set("plan", { at, nextAt: Math.min(nextAt, at + MAX_SLEEP_MS) } satisfies Plan, { ttl: 86_400 });
  } catch {
    // Next minute will just check again.
  }
}
