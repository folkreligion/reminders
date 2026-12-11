"use client";
import { useEffect, useState } from "react";
import type { ReminderDTO } from "@/lib/types";
import { findCity, type Weather } from "@/lib/weather";
import { Modal } from "./Modal";
import { savePrefs, usePrefs } from "./prefs";
import { dueLabel } from "./format";

type Summary = { date: string; weather: Weather | null; triggered: ReminderDTO[]; focus: ReminderDTO[]; allDay: ReminderDTO[]; later: ReminderDTO[] };

/** The morning summary: weather, what's still to do, focus tasks and today's all-day items. */
export function MorningSummary({ onClose, onOpen, onDone }: { onClose: () => void; onOpen: (r: ReminderDTO) => void; onDone: (r: ReminderDTO) => void }) {
  const [s, setS] = useState<Summary | null>(null);
  const [err, setErr] = useState(false);
  const [gone, setGone] = useState<Set<string>>(new Set());
  useEffect(() => {
    fetch("/api/summary", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setS)
      .catch(() => setErr(true));
  }, []);
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const group = (label: string, items: ReminderDTO[], tone = "") => {
    const left = items.filter((r) => !gone.has(r.id));
    if (!left.length) return null;
    return (
      <section>
        <h3 className={`mb-1 text-xs font-bold uppercase tracking-wide ${tone || "text-neutral-500"}`}>{label}</h3>
        <ul className="divide-y divide-black/5 rounded-xl bg-white ring-1 ring-black/5 dark:divide-white/10 dark:bg-[#13233a] dark:ring-white/10">
          {left.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2">
              <button
                aria-label={`Mark “${r.title}” done`}
                onClick={() => {
                  setGone((g) => new Set(g).add(r.id));
                  onDone(r);
                }}
                className="h-5 w-5 shrink-0 rounded-md border-2 border-neutral-300 hover:border-teal-600"
              />
              <button className="min-w-0 flex-1 text-left" onClick={() => onOpen(r)}>
                <span className="block truncate text-sm">{r.title}</span>
                {r.dueAt && <span className="text-xs text-neutral-500">{dueLabel(r.dueAt, r.allDay)}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  };
  return (
    <Modal title={`☀️ ${hello}`} onClose={onClose}>
      <div className="space-y-4 p-4">
        {err && <p className="text-sm text-red-600">Couldn’t load the summary.</p>}
        {!s && !err && <p className="text-sm text-neutral-500">Loading…</p>}
        {s && (
          <>
            {s.weather ? (
              <div className="rounded-2xl bg-gradient-to-br from-sky-100 to-teal-50 p-4 dark:from-sky-950 dark:to-teal-950">
                <div className="text-3xl font-bold">{s.weather.icon} {s.weather.temp}°{s.weather.unit}</div>
                <div className="text-sm text-neutral-600 dark:text-neutral-300">
                  {s.weather.text} · high {s.weather.high}° · low {s.weather.low}°{s.weather.rain != null ? ` · ${s.weather.rain}% rain` : ""}
                  {s.weather.place ? ` · ${s.weather.place}` : ""}
                </div>
              </div>
            ) : (
              <p className="rounded-xl bg-black/5 px-3 py-2 text-xs text-neutral-500 dark:bg-white/5">Add your city in Settings › Morning summary to see the weather here.</p>
            )}
            {group("Still to do", s.triggered, "text-red-600")}
            {group("★ Focus", s.focus, "text-amber-600")}
            {group("Today", s.allDay)}
            {group("Later today", s.later)}
            {!s.triggered.length && !s.focus.length && !s.allDay.length && !s.later.length && (
              <p className="py-6 text-center text-sm text-neutral-500">Nothing waiting on you. Enjoy the day!</p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

/** Settings: turn the morning summary on, pick its time and the weather's city. */
export function MorningSettings() {
  const prefs = usePrefs();
  const m = prefs.morning ?? { on: false, time: "07:30" };
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ place: string; lat: number; lng: number }[] | null>(null);
  const save = (p: Partial<typeof m>) => savePrefs({ morning: { ...m, ...p } });
  const field = "rounded-lg border border-black/10 bg-transparent px-2 py-1.5 dark:border-white/15";
  return (
    <div className="space-y-3 text-sm">
      <label className="flex items-center justify-between gap-3">
        <span>
          <span className="block font-medium">Send a summary every morning</span>
          <span className="block text-xs text-neutral-500">What went off and isn’t done, focus tasks, today’s all-day reminders and the weather. Needs notifications on.</span>
        </span>
        <input type="checkbox" checked={m.on} onChange={(e) => save({ on: e.target.checked })} className="h-5 w-5 accent-teal-600" />
      </label>
      <label className="flex items-center justify-between gap-3">
        <span className="font-medium">At</span>
        <input type="time" value={m.time} onChange={(e) => e.target.value && save({ time: e.target.value })} className={field} />
      </label>
      <div>
        <span className="font-medium">Weather for</span>{" "}
        <span className="text-neutral-500">{m.place ?? (m.lat !== undefined ? "your location" : "not set")}</span>
        <form
          className="mt-1.5 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (q.trim()) setFound(await findCity(q.trim()).catch(() => []));
          }}
        >
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="City, e.g. Austin" className={`${field} min-w-0 flex-1`} aria-label="City for the weather" />
          <button className="rounded-lg bg-teal-600 px-3 py-1.5 font-medium text-white">Find</button>
          <button
            type="button"
            className="rounded-lg bg-black/5 px-3 py-1.5 font-medium dark:bg-white/10"
            onClick={() =>
              navigator.geolocation?.getCurrentPosition((p) =>
                save({ lat: Math.round(p.coords.latitude * 100) / 100, lng: Math.round(p.coords.longitude * 100) / 100, place: undefined }),
              )
            }
          >
            Use my location
          </button>
        </form>
        {found && (
          <ul className="mt-1.5 rounded-lg ring-1 ring-black/5 dark:ring-white/10">
            {found.length === 0 && <li className="px-3 py-2 text-xs text-neutral-500">No city by that name.</li>}
            {found.map((c) => (
              <li key={`${c.lat},${c.lng}`}>
                <button
                  className="w-full px-3 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5"
                  onClick={() => {
                    save({ lat: c.lat, lng: c.lng, place: c.place });
                    setFound(null);
                    setQ("");
                  }}
                >
                  {c.place}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-neutral-500">Shared with the iPhone app, which shows the same summary as a notification.</p>
    </div>
  );
}

