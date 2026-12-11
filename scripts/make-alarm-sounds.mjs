// Generates the alarm sounds (WAV) for the website (public/sounds) and the
// iPhone app (ios/Reminders/Sounds). Run with `node scripts/make-alarm-sounds.mjs`.
import { mkdirSync, writeFileSync } from "node:fs";

const rate = 22050;
const TAU = 2 * Math.PI;

/** Tones: [start s, length s, frequency Hz (or [from, to] sweep), kind, volume]. */
function render(total, tones) {
  const out = new Float32Array(Math.round(total * rate));
  for (const [start, len, freq, kind = "square", vol = 0.9] of tones) {
    const n = Math.round(len * rate);
    const s0 = Math.round(start * rate);
    let phase = 0;
    for (let i = 0; i < n && s0 + i < out.length; i++) {
      const t = i / rate;
      const f = Array.isArray(freq) ? freq[0] + (freq[1] - freq[0]) * (i / n) : freq;
      phase += (TAU * f) / rate;
      let v;
      if (kind === "square") v = Math.sin(phase) + Math.sin(3 * phase) / 3 + Math.sin(5 * phase) / 5;
      else if (kind === "bell") v = (Math.sin(phase) + 0.5 * Math.sin(2.76 * phase) + 0.25 * Math.sin(5.4 * phase)) * Math.exp(-3.2 * t);
      else if (kind === "marimba") v = (Math.sin(phase) + 0.3 * Math.sin(4 * phase)) * Math.exp(-6 * t);
      else v = Math.sin(phase);
      const edge = Math.min(1, i / 60, (n - i) / 60);
      out[s0 + i] += v * vol * edge;
    }
  }
  return out;
}

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const beeps = (f, at, count, on = 0.12, off = 0.06) => Array.from({ length: count }, (_, i) => [at + i * (on + off), on, f]);

const SOUNDS = {
  // The original: two groups of four sharp beeps.
  classic: render(2.16, [...beeps(1760, 0, 4), ...beeps(1318, 1.08, 4)]),
  // Fast digital-watch chirps.
  digital: render(1.6, [...beeps(2093, 0, 4, 0.07, 0.05), ...beeps(2093, 0.8, 4, 0.07, 0.05)]),
  // Ringing bells, high to low.
  chimes: render(3.2, [[0, 1.4, 1568, "bell", 0.6], [0.4, 1.4, 1319, "bell", 0.6], [0.8, 1.4, 1047, "bell", 0.6], [1.6, 1.6, 784, "bell", 0.7]]),
  // A soft rising marimba pattern, for gentler wake-ups.
  gentle: render(2.4, [[0, 0.5, 523, "marimba", 0.7], [0.3, 0.5, 659, "marimba", 0.7], [0.6, 0.5, 784, "marimba", 0.7], [0.9, 0.8, 1047, "marimba", 0.75]]),
  // Rising sweeps, like a beacon.
  beacon: render(2.0, [[0, 0.45, [600, 1400], "sine", 0.9], [0.5, 0.45, [600, 1400], "sine", 0.9], [1.0, 0.45, [600, 1400], "sine", 0.9]]),
  // Up-and-down wail.
  siren: render(2.0, [[0, 1.0, [700, 1500], "square", 0.6], [1.0, 1.0, [1500, 700], "square", 0.6]]),
};

const web = new URL("../public/sounds/", import.meta.url);
const ios = new URL("../ios/Reminders/Sounds/", import.meta.url);
mkdirSync(web, { recursive: true });
mkdirSync(ios, { recursive: true });
for (const [name, s] of Object.entries(SOUNDS)) {
  const file = wav(s);
  writeFileSync(new URL(`${name}.wav`, web), file);
  writeFileSync(new URL(`alarm-${name}.wav`, ios), file);
  console.log(name, (s.length / rate).toFixed(2), "s");
}
