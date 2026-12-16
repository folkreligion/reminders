/** The dispatcher's saved plan: checked at `at`, next thing due at `nextAt`. */
export type Plan = { at: number; nextAt: number };

/** Check the database if there is no plan, something changed since it was made, or its time has come. */
export function needsCheckFrom(plan: Plan | null, changedAt: number | null, now: number) {
  if (!plan || typeof plan.nextAt !== "number") return true;
  if (changedAt != null && changedAt >= plan.at) return true;
  return now >= plan.nextAt;
}
