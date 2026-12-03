// Generates public/alarm.wav: a loud, insistent two-tone beep pattern that
// loops cleanly. Run with `node scripts/make-alarm-sound.mjs`.
import { writeFileSync } from "node:fs";

const rate = 22050;
const pattern = [
  // [frequency Hz, seconds]; 0 = silence
  [1760, 0.12], [0, 0.06], [1760, 0.12], [0, 0.06], [1760, 0.12], [0, 0.06], [1760, 0.12], [0, 0.5],
  [1318, 0.12], [0, 0.06], [1318, 0.12], [0, 0.06], [1318, 0.12], [0, 0.06], [1318, 0.12], [0, 0.5],
];
const samples = [];
for (const [f, s] of pattern) {
  const n = Math.round(rate * s);
  for (let i = 0; i < n; i++) {
    if (!f) { samples.push(0); continue; }
    const t = i / rate;
    // Square-ish wave (fundamental + odd harmonics) is much louder to the ear than a sine.
    let v = Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * 3 * f * t) / 3 + Math.sin(2 * Math.PI * 5 * f * t) / 5;
    const edge = Math.min(1, i / 60, (n - i) / 60); // short fades avoid clicks
    samples.push(Math.max(-1, Math.min(1, v * 0.9)) * edge);
  }
}
const data = Buffer.alloc(samples.length * 2);
samples.forEach((v, i) => data.writeInt16LE(Math.round(v * 32767), i * 2));
const h = Buffer.alloc(44);
h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8);
h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
h.write("data", 36); h.writeUInt32LE(data.length, 40);
writeFileSync(new URL("../public/alarm.wav", import.meta.url), Buffer.concat([h, data]));
console.log("wrote public/alarm.wav", samples.length / rate, "s");
