"use client";
import { useEffect, useState } from "react";

// The signed-in person's all-day time ("09:00"), loaded once and shared.
let allDayTime = "09:00";
let loading: Promise<void> | null = null;
const listeners = new Set<(t: string) => void>();

export function setAllDayTime(t: string) {
  allDayTime = t;
  for (const l of listeners) l(t);
}

function load() {
  loading ??= fetch("/api/me")
    .then((r) => (r.ok ? r.json() : null))
    .then((me: { allDayTime?: string } | null) => {
      if (me?.allDayTime) setAllDayTime(me.allDayTime);
    })
    .catch(() => {
      loading = null;
    });
}

/** When all-day reminders go off, "HH:MM" (9:00 until loaded). */
export function useAllDayTime() {
  const [t, setT] = useState(allDayTime);
  useEffect(() => {
    listeners.add(setT);
    load();
    setT(allDayTime);
    return () => void listeners.delete(setT);
  }, []);
  return t;
}
