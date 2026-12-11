"use client";
import { useEffect, useState } from "react";
import type { Prefs } from "@/lib/types";

// The signed-in person's all-day time ("09:00") and account settings, loaded once and shared.
let allDayTime = "09:00";
let prefs: Prefs = {};
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setAllDayTime(t: string) {
  allDayTime = t;
  emit();
}

function load() {
  loading ??= fetch("/api/me")
    .then((r) => (r.ok ? r.json() : null))
    .then((me: { allDayTime?: string; prefs?: Prefs } | null) => {
      if (me?.allDayTime) allDayTime = me.allDayTime;
      if (me?.prefs) prefs = me.prefs;
      emit();
    })
    .catch(() => {
      loading = null;
    });
}

function useShared<T>(get: () => T): T {
  const [v, setV] = useState(get);
  useEffect(() => {
    const l = () => setV(get);
    listeners.add(l);
    load();
    l();
    return () => void listeners.delete(l);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}

/** When all-day reminders go off, "HH:MM" (9:00 until loaded). */
export const useAllDayTime = () => useShared(() => allDayTime);

/** Account-wide settings (shared by every device). */
export const usePrefs = () => useShared(() => prefs);

/** Changes some settings here at once and saves them to the account. */
export async function savePrefs(patch: Partial<Prefs>) {
  prefs = { ...prefs, ...patch };
  emit();
  await fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ prefs: patch }) }).catch(() => {});
}

/** Fold or unfold a sidebar / home group. */
export function toggleCollapsed(key: string) {
  const set = new Set(prefs.collapsed ?? []);
  if (set.has(key)) set.delete(key);
  else set.add(key);
  return savePrefs({ collapsed: [...set] });
}
