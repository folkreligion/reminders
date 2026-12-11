/** Alarm sounds, the same on the website (public/sounds) and the iPhone app. */
export const ALARM_SOUNDS = [
  { key: "classic", label: "Classic beeps" },
  { key: "digital", label: "Digital" },
  { key: "chimes", label: "Chimes" },
  { key: "gentle", label: "Gentle marimba" },
  { key: "beacon", label: "Beacon" },
  { key: "siren", label: "Siren" },
] as const;

export const soundUrl = (key: string | undefined) =>
  `/sounds/${ALARM_SOUNDS.some((s) => s.key === key) ? key : "classic"}.wav`;
