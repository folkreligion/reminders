"use client";
import { addDaysToDate, expiryLabel, LEAD_DAYS, localDate, STORAGE_ICON, STORAGE_LABEL, STORAGES, type Storage } from "@/lib/kitchen";
import type { ReminderDTO } from "@/lib/types";
import { clockLabel } from "@/lib/alerts";
import { useAllDayTime } from "./prefs";
import type { Patch } from "./api";

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const todayLocal = () => localDate(new Date(), tz());

const TONE = {
  expired: "font-medium text-red-600",
  soon: "font-medium text-amber-600",
  ok: "",
};

export function ExpiryBadge({ expiresOn }: { expiresOn: string }) {
  const { text, tone } = expiryLabel(expiresOn, todayLocal());
  return <span className={TONE[tone]}>{text}</span>;
}

/** Where it's kept and when it expires, in a kitchen item's details. */
export function KitchenFields({ r, onPatch, field }: { r: ReminderDTO; onPatch: (p: Patch) => void; field: string }) {
  const allDayTime = useAllDayTime();
  const storage: Storage = r.storage ?? "fridge";
  const today = todayLocal();
  const set = (expiresOn: string | null) => onPatch({ expiresOn, ...(r.storage ? {} : { storage }) });
  const lead = LEAD_DAYS[storage];
  return (
    <div className="space-y-2">
      <div className="inline-flex rounded-lg bg-black/5 p-0.5 text-sm dark:bg-white/10" role="radiogroup" aria-label="Kept in">
        {STORAGES.map((s) => (
          <button
            key={s}
            role="radio"
            aria-checked={storage === s}
            onClick={() => onPatch({ storage: s })}
            className={`rounded-md px-2.5 py-1 ${storage === s ? "bg-white font-medium shadow-sm dark:bg-neutral-700" : "text-neutral-500"}`}
          >
            {STORAGE_ICON[s]} {STORAGE_LABEL[s]}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs font-medium text-neutral-500" htmlFor={`exp-${r.id}`}>Expires</label>
        <input
          id={`exp-${r.id}`}
          type="date"
          value={r.expiresOn ?? ""}
          onChange={(e) => set(e.target.value || null)}
          className={field}
        />
        {[
          ["3 days", 3],
          ["4 days", 4],
          ["5 days", 5],
          ["1 week", 7],
          ["1 month", 30],
          ["3 months", 90],
        ].map(([label, days]) => (
          <button
            key={label}
            onClick={() => set(addDaysToDate(today, days as number))}
            className="rounded-lg bg-black/5 px-2.5 py-1 text-sm font-medium hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15"
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-xs text-neutral-500">
        {r.expiresOn
          ? `${expiryLabel(r.expiresOn, today).text}. You'll get a reminder ${lead === 0 ? "that morning" : lead === 1 ? "the day before" : "a week before"} at ${clockLabel(allDayTime)}.`
          : "No expiration date. Pick one to get a reminder before it goes bad."}
      </p>
    </div>
  );
}
