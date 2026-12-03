// Durations like "20m", "20 min", "1h30m", "1 hour and 30 minutes", "90 seconds".

const PART = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])/gi;

const unitMs = (u: string) => {
  const c = u[0].toLowerCase();
  return c === "h" ? 3_600_000 : c === "m" ? 60_000 : 1_000;
};

/** Finds the first duration in `text`. Returns its length in ms and where it sits. */
export function findDuration(text: string): { ms: number; index: number; length: number } | null {
  const parts = [...text.matchAll(PART)];
  if (!parts.length) return null;
  const first = parts[0];
  let ms = Number(first[1]) * unitMs(first[2]);
  let end = first.index! + first[0].length;
  // Absorb directly following parts: "1h 30m", "1 hour and 30 minutes".
  for (const p of parts.slice(1)) {
    if (!/^\s*(?:and\s+)?$/i.test(text.slice(end, p.index))) break;
    ms += Number(p[1]) * unitMs(p[2]);
    end = p.index! + p[0].length;
  }
  return ms > 0 ? { ms: Math.round(ms), index: first.index!, length: end - first.index! } : null;
}

/** "12:05", "1:02:03" */
export function formatCountdown(ms: number): string {
  const t = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function describeDuration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return `${Math.round(ms / 1000)} sec`;
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}
