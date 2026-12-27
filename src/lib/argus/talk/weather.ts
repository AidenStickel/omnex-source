// Weather for Argus's briefings from open-meteo (free, no key, no account). Rust fetches it (argus_weather) so the
// app's network rules stay in one place; this turns the answer into words. Pure: tests in tests/ui/argusTalk.test.mjs.

export interface Weather {
  temp: number;
  code: number;
  hi: number | null;
  lo: number | null;
  /** Today's highest chance of rain or snow, percent. */
  rain: number | null;
  unit: "F" | "C";
}

/** WMO weather codes as plain words. */
export function codeWords(code: number): string {
  if (code === 0) return "clear";
  if (code === 1) return "mostly clear";
  if (code === 2) return "partly cloudy";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "foggy";
  if (code >= 51 && code <= 57) return "drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return code === 65 || code === 82 ? "heavy rain" : "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "thunderstorms";
  return "mixed weather";
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** open-meteo's forecast JSON (current + daily) to a Weather, or null. */
export function parseWeather(j: unknown, unit: "F" | "C"): Weather | null {
  const o = j as { current?: Record<string, unknown>; daily?: Record<string, unknown[]> } | null;
  const temp = num(o?.current?.temperature_2m);
  const code = num(o?.current?.weather_code);
  if (temp === null || code === null) return null;
  const d = o?.daily ?? {};
  return { temp, code, hi: num(d.temperature_2m_max?.[0]), lo: num(d.temperature_2m_min?.[0]), rain: num(d.precipitation_probability_max?.[0]), unit };
}

/** "In Denver it's 41 degrees and partly cloudy, with a high of 50. 60 percent chance of rain." */
export function weatherSay(w: Weather, place: string): { say: string; line: string } {
  const t = Math.round(w.temp);
  const words = codeWords(w.code);
  const where = place ? `In ${place} it's` : "It's";
  const hi = w.hi !== null ? `, with a high of ${Math.round(w.hi)}` : "";
  const rain = w.rain !== null && w.rain >= 30 ? ` ${Math.round(w.rain)} percent chance of rain.` : "";
  const line = `${t}°${w.unit}, ${words}${w.hi !== null && w.lo !== null ? ` · ${Math.round(w.hi)}° / ${Math.round(w.lo)}°` : ""}${w.rain !== null && w.rain >= 30 ? ` · rain ${Math.round(w.rain)}%` : ""}`;
  return { say: `${where} ${t} degrees and ${words}${hi}.${rain}`, line };
}
