/** Today's weather from Open-Meteo (free, no key). Runs on the server and in the browser. */
export type Weather = {
  temp: number;
  high: number;
  low: number;
  rain: number | null;
  code: number;
  text: string;
  icon: string;
  unit: "F" | "C";
  place?: string;
};

/** WMO weather codes → words and an emoji. */
export function describeCode(code: number): { text: string; icon: string } {
  if (code === 0) return { text: "Clear", icon: "☀️" };
  if (code <= 2) return { text: "Partly cloudy", icon: "⛅" };
  if (code === 3) return { text: "Cloudy", icon: "☁️" };
  if (code <= 48) return { text: "Foggy", icon: "🌫️" };
  if (code <= 57) return { text: "Drizzle", icon: "🌦️" };
  if (code <= 67) return { text: "Rain", icon: "🌧️" };
  if (code <= 77) return { text: "Snow", icon: "🌨️" };
  if (code <= 82) return { text: "Showers", icon: "🌦️" };
  if (code <= 86) return { text: "Snow showers", icon: "🌨️" };
  return { text: "Thunderstorms", icon: "⛈️" };
}

/** Fahrenheit for the US and a few others, Celsius elsewhere (by time zone). */
export const unitFor = (tz: string): "F" | "C" => (/^(America\/(?!Sao_Paulo|Argentina|Santiago|Bogota|Lima|Caracas|Montevideo|Asuncion|La_Paz)|US\/|Pacific\/Honolulu)/.test(tz) ? "F" : "C");

export async function getWeather(lat: number, lng: number, unit: "F" | "C", f: typeof fetch = fetch): Promise<Weather | null> {
  const q = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    current: "temperature_2m,weather_code",
    daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code",
    temperature_unit: unit === "F" ? "fahrenheit" : "celsius",
    timezone: "auto",
    forecast_days: "1",
  });
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await f(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const d = (await res.json()) as {
      current?: { temperature_2m: number; weather_code: number };
      daily?: { temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: (number | null)[]; weather_code: number[] };
    };
    if (!d.current || !d.daily) return null;
    const code = d.daily.weather_code[0] ?? d.current.weather_code;
    return {
      temp: Math.round(d.current.temperature_2m),
      high: Math.round(d.daily.temperature_2m_max[0]),
      low: Math.round(d.daily.temperature_2m_min[0]),
      rain: d.daily.precipitation_probability_max[0] ?? null,
      code,
      ...describeCode(code),
      unit,
    };
  } catch {
    return null;
  }
}

/** "☁️ 54° · Cloudy · high 61° · 40% rain" */
export function weatherLine(w: Weather) {
  return [`${w.icon} ${w.temp}°`, w.text, `high ${w.high}°`, w.rain && w.rain >= 20 ? `${w.rain}% rain` : null].filter(Boolean).join(" · ");
}

/** Search for a city by name (for the summary's weather). */
export async function findCity(name: string, f: typeof fetch = fetch) {
  const res = await f(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: "5" })}`);
  if (!res.ok) return [];
  const d = (await res.json()) as { results?: { name: string; admin1?: string; country_code?: string; latitude: number; longitude: number }[] };
  return (d.results ?? []).map((r) => ({ place: [r.name, r.admin1, r.country_code].filter(Boolean).join(", "), lat: r.latitude, lng: r.longitude }));
}
