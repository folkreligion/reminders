"use client";
import { useEffect, useState } from "react";
import { addMinutes, format } from "date-fns";
import type { ReminderDTO } from "@/lib/types";
import { leadText, ringingAlert } from "@/lib/alerts";
import { useNow } from "./snooze";
import { usePrefs } from "./prefs";
import { soundUrl } from "@/lib/sounds";

// One shared <audio> element. Phones only let a page make sound after the
// person has tapped it, so we "prime" this element on the first tap; after
// that it can start ringing by itself while the app is open.
let audio: HTMLAudioElement | null = null;
let ringing = false;
let soundSrc = soundUrl("classic");
function alarmAudio() {
  if (!audio) {
    audio = new Audio(soundSrc);
    audio.loop = true;
    audio.preload = "auto";
  }
  return audio;
}

/** Switch the alarm sound (Settings › Alarms), keeping the primed element. */
function useAlarmSound() {
  const prefs = usePrefs();
  useEffect(() => {
    const src = soundUrl(prefs.alarmSound);
    if (src === soundSrc) return;
    soundSrc = src;
    if (audio && !ringing) audio.src = src;
  }, [prefs.alarmSound]);
}

function useUnlockAudio() {
  useEffect(() => {
    // iOS 17+: play through the silent switch, like the Clock app.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    try {
      if (nav.audioSession) nav.audioSession.type = "playback";
    } catch {}
    const unlock = () => {
      const a = alarmAudio();
      if (ringing || !a.paused) return;
      a.muted = true;
      a.play()
        .then(() => {
          if (!ringing) {
            a.pause();
            a.currentTime = 0;
          }
        })
        .catch(() => {})
        .finally(() => (a.muted = false));
    };
    document.addEventListener("pointerdown", unlock, { once: true, capture: true });
    return () => document.removeEventListener("pointerdown", unlock, { capture: true });
  }, []);
}

/** Keeps the screen on while `on` and the page is visible, so an alarm can ring in the open app. */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const request = async () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (stopped) lock.release();
      } catch {}
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", request);
      lock?.release().catch(() => {});
    };
  }, [on]);
}

const isRinging = (r: ReminderDTO, now: number) => r.alarm && !!r.dueAt && !r.completedAt && +new Date(r.dueAt) <= now;

/**
 * Full-screen alarm: a loud looping sound that only stops when you choose
 * Stop, Snooze or Silence. Tapping outside does nothing.
 */
export function AlarmOverlay({
  reminders,
  onStop,
  onSnooze,
  onSilence,
  onDismissEarly,
  onSnoozeEarly,
}: {
  reminders: ReminderDTO[];
  onStop: (r: ReminderDTO) => void;
  onSnooze: (r: ReminderDTO, at: Date) => void;
  onSilence: (r: ReminderDTO) => void;
  /** Stop an early alarm ("1 hour before"); the reminder stays as it is. */
  onDismissEarly: (r: ReminderDTO, at: number) => void;
  /** Snooze an early alarm: it rings again then, still before the due time. */
  onSnoozeEarly: (r: ReminderDTO, at: number, until: Date) => void;
}) {
  useUnlockAudio();
  useAlarmSound();
  const watching = reminders.some((r) => r.alarm && r.dueAt && !r.completedAt);
  const now = useNow(watching);
  const ringingList = reminders
    .filter((r) => isRinging(r, now))
    .sort((a, b) => +new Date(a.dueAt!) - +new Date(b.dueAt!));
  // Early alarms ring only when nothing is due right now.
  const earlyList = ringingList.length
    ? []
    : reminders.flatMap((x) => {
        const a = ringingAlert(x, now, Intl.DateTimeFormat().resolvedOptions().timeZone);
        return a ? [{ r: x, a }] : [];
      });
  const early = earlyList[0]?.a ?? null;
  const r = ringingList[0] ?? earlyList[0]?.r;
  const [blocked, setBlocked] = useState(false);

  // Keep the screen awake during an alarm countdown, so the open app can ring on time.
  const countingDown = reminders.some(
    (x) => x.alarm && x.timerStartedAt && x.dueAt && !x.completedAt && +new Date(x.dueAt) > now,
  );
  useWakeLock(countingDown || !!r);

  const ringId = r ? `${r.id}:${early?.at ?? "due"}` : undefined;
  useEffect(() => {
    if (!ringId) return;
    const a = alarmAudio();
    ringing = true;
    a.muted = false;
    a.currentTime = 0;
    a.play().then(() => setBlocked(false), () => setBlocked(true));
    navigator.vibrate?.([600, 300, 600, 300, 600]);
    const buzz = setInterval(() => navigator.vibrate?.([600, 300, 600, 300, 600]), 3000);
    return () => {
      ringing = false;
      a.pause();
      clearInterval(buzz);
      navigator.vibrate?.(0);
    };
  }, [ringId]);

  if (!r) return null;

  const startSound = () => {
    if (!blocked) return;
    alarmAudio().play().then(() => setBlocked(false), () => {});
  };
  const snoozes = [5, 10, 30].map((m) => ({ label: `${m} min`, at: addMinutes(new Date(), m) }));

  // Several alarms at once: one list, each with its own Stop and Snooze.
  if (!early && ringingList.length > 1)
    return (
      <div
        className="fixed inset-0 z-[60] flex flex-col bg-red-600 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))] text-white"
        role="alertdialog"
        aria-modal="true"
        aria-label={`${ringingList.length} alarms`}
        onPointerDown={startSound}
      >
        <div className="text-center">
          <div className="animate-bounce text-5xl" aria-hidden>⏰</div>
          <h2 className="mt-2 text-2xl font-bold">{ringingList.length} alarms</h2>
          {blocked && (
            <button onClick={startSound} className="mt-3 rounded-full bg-white/20 px-4 py-2 text-sm font-medium">
              🔇 Tap to turn on the sound
            </button>
          )}
        </div>
        <ul className="mx-auto mt-4 w-full max-w-lg flex-1 space-y-2 overflow-y-auto">
          {ringingList.map((x) => (
            <li key={x.id} className="rounded-2xl bg-white/15 p-3">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-lg font-bold leading-tight">{x.title}</div>
                  <div className="text-xs text-white/75">{format(new Date(x.dueAt!), "h:mm a")}</div>
                </div>
                <button onClick={() => onStop(x)} className="rounded-xl bg-white px-4 py-2 font-bold text-red-600">Stop</button>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {snoozes.map((s) => (
                  <button key={s.label} onClick={() => onSnooze(x, s.at)} className="rounded-lg bg-white/20 py-1.5 text-sm font-semibold active:bg-white/30">
                    {s.label}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <div className="mx-auto mt-3 grid w-full max-w-lg grid-cols-2 gap-2">
          <button onClick={() => ringingList.forEach((x) => onStop(x))} className="rounded-2xl bg-white py-4 text-lg font-bold text-red-600">
            Stop all
          </button>
          <button onClick={() => ringingList.forEach((x) => onSnooze(x, snoozes[1].at))} className="rounded-2xl bg-white/20 py-4 text-lg font-semibold">
            Snooze all 10 min
          </button>
        </div>
      </div>
    );

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col items-center justify-between bg-red-600 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(3rem,env(safe-area-inset-top))] text-white"
      role="alertdialog"
      aria-modal="true"
      aria-label={`Alarm: ${r.title}`}
      onPointerDown={startSound}
    >
      <div className="text-center">
        <div className="animate-bounce text-6xl" aria-hidden>⏰</div>
        <p className="mt-4 text-sm font-semibold uppercase tracking-widest text-white/80">
          {early ? `${leadText(early.min)} · ${format(new Date(r.dueAt!), "EEE h:mm a")}` : `${r.timerStartedAt ? "Timer's up" : "Alarm"} · ${format(new Date(r.dueAt!), "h:mm a")}`}
        </p>
        <h2 className="mt-2 text-3xl font-bold leading-tight">{r.title}</h2>
        {r.notes && <p className="mt-3 whitespace-pre-wrap text-white/85">{r.notes}</p>}
        {ringingList.length + earlyList.length > 1 && (
          <p className="mt-3 text-sm text-white/80">+{ringingList.length + earlyList.length - 1} more ringing</p>
        )}
        {blocked && (
          <button onClick={startSound} className="mt-6 rounded-full bg-white/20 px-4 py-2 text-sm font-medium">
            🔇 Tap to turn on the sound
          </button>
        )}
      </div>

      {early ? (
        <div className="w-full max-w-sm">
          <button
            onClick={() => onDismissEarly(r, early.at)}
            className="w-full rounded-3xl bg-white py-5 text-2xl font-bold text-red-600 shadow-xl active:scale-[0.98]"
          >
            Stop
          </button>
          <p className="mt-1 text-center text-xs text-white/75">Still reminds you at {format(new Date(r.dueAt!), "h:mm a")}</p>
          {(() => {
            // Snoozes that still come before the reminder's own time.
            const opts = [5, 10, 30]
              .map((m) => ({ label: `${m} min`, at: addMinutes(new Date(), m) }))
              .filter((o) => +o.at < +new Date(r.dueAt!));
            return opts.length ? (
              <>
                <p className="mb-2 mt-5 text-center text-xs font-semibold uppercase tracking-wide text-white/75">Snooze</p>
                <div className="grid grid-cols-3 gap-2">
                  {opts.map((o) => (
                    <button
                      key={o.label}
                      onClick={() => onSnoozeEarly(r, early.at, o.at)}
                      className="rounded-2xl bg-white/20 py-3 text-base font-semibold active:bg-white/30"
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </>
            ) : null;
          })()}
          <button onClick={() => onStop(r)} className="mt-4 w-full rounded-2xl py-3 text-sm font-medium text-white/85">
            Mark done
          </button>
        </div>
      ) : (
      <div className="w-full max-w-sm">
        <button
          onClick={() => onStop(r)}
          className="w-full rounded-3xl bg-white py-5 text-2xl font-bold text-red-600 shadow-xl active:scale-[0.98]"
        >
          Stop
        </button>
        <p className="mt-1 text-center text-xs text-white/75">Marks it done</p>
        <p className="mb-2 mt-5 text-center text-xs font-semibold uppercase tracking-wide text-white/75">Snooze</p>
        <div className="grid grid-cols-3 gap-2">
          {snoozes.map((s) => (
            <button
              key={s.label}
              onClick={() => onSnooze(r, s.at)}
              className="rounded-2xl bg-white/20 py-3 text-base font-semibold active:bg-white/30"
            >
              {s.label}
            </button>
          ))}
        </div>
        <button onClick={() => onSilence(r)} className="mt-4 w-full rounded-2xl py-3 text-sm font-medium text-white/85">
          Silence (keep the reminder, turn off its alarm)
        </button>
      </div>
      )}
    </div>
  );
}
