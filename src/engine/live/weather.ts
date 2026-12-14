import type { HourlyWindPoint, LiveWeatherSnapshot, QuayStatus } from '../types';

const WEATHER_CACHE_KEY = 'estacade:weather-v2';
export const WEATHER_CACHE_TTL_SEC = 60 * 60;

const COMPASS_FR = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'] as const;

/** Strict numeric guard: rejects null/undefined/strings/NaN (unlike Number(null) === 0). */
function toFiniteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function formatCompassFr(degrees: number): string {
  if (!Number.isFinite(degrees)) return '';
  const idx = Math.round((((degrees % 360) + 360) % 360) / 45) % 8;
  return COMPASS_FR[idx]!;
}

export function isRainyWeatherCode(code: number): boolean {
  // WMO weather codes: 51-67 drizzle/rain, 80-82 showers, 95-99 thunderstorm
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
}

export function describeWeatherShortFr(code: number): string | null {
  if (code >= 95) return 'orage';
  if ((code >= 63 && code <= 67) || (code >= 81 && code <= 82)) return 'pluie soutenue';
  if ((code >= 51 && code <= 61) || code === 80) return 'pluie / bruine';
  if (code === 45 || code === 48) return 'brouillard';
  return null;
}

interface RawOpenMeteoResponse {
  current?: {
    wind_speed_10m?: unknown;
    wind_gusts_10m?: unknown;
    wind_direction_10m?: unknown;
    weather_code?: unknown;
    temperature_2m?: unknown;
  };
  hourly?: {
    time?: unknown[];
    wind_speed_10m?: unknown[];
    wind_gusts_10m?: unknown[];
    wind_direction_10m?: unknown[];
    weather_code?: unknown[];
  };
}

/**
 * Pure parser for Open-Meteo Météo-France AROME HD (1.5 km) forecast JSON.
 * Strictly rejects null/missing values instead of coercing them to 0 ("N 0 km/h").
 */
export function parseOpenMeteoWeather(
  payload: unknown,
  nowTsSec: number,
): LiveWeatherSnapshot | null {
  if (!payload || typeof payload !== 'object') return null;
  const raw = payload as RawOpenMeteoResponse;
  const cur = raw.current;

  const currentWindKmh = toFiniteNumber(cur?.wind_speed_10m);
  const currentGustKmh = toFiniteNumber(cur?.wind_gusts_10m) ?? currentWindKmh;
  const currentWindDirDeg = toFiniteNumber(cur?.wind_direction_10m);
  const currentWeatherCode = toFiniteNumber(cur?.weather_code);
  const currentTempC = toFiniteNumber(cur?.temperature_2m);

  const hourly: HourlyWindPoint[] = [];
  if (
    raw.hourly &&
    Array.isArray(raw.hourly.time) &&
    Array.isArray(raw.hourly.wind_speed_10m) &&
    Array.isArray(raw.hourly.wind_direction_10m)
  ) {
    const times = raw.hourly.time;
    const winds = raw.hourly.wind_speed_10m;
    const gusts = Array.isArray(raw.hourly.wind_gusts_10m) ? raw.hourly.wind_gusts_10m : [];
    const dirs = raw.hourly.wind_direction_10m;
    const codes = Array.isArray(raw.hourly.weather_code) ? raw.hourly.weather_code : [];

    for (let i = 0; i < times.length; i++) {
      const tStr = times[i];
      if (typeof tStr !== 'string') continue;
      // Open-Meteo requested in UTC so Date.parse is deterministic across every browser TZ
      const withZ = /(?:Z|[+-]\d{2}:\d{2})$/.test(tStr) ? tStr : `${tStr}Z`;
      const ms = Date.parse(withZ);
      const w = toFiniteNumber(winds[i]);
      const d = toFiniteNumber(dirs[i]);
      if (!Number.isFinite(ms) || w === null || d === null) continue;
      const g = toFiniteNumber(gusts[i]) ?? w;
      const c = toFiniteNumber(codes[i]) ?? 0;
      hourly.push({
        ts: Math.floor(ms / 1000),
        windKmh: w,
        gustKmh: g,
        windDirDeg: d,
        weatherCode: c,
      });
    }
  }

  if (hourly.length === 0 && (currentWindKmh === null || currentWindDirDeg === null)) {
    return null;
  }

  return {
    fetchedAtTs: nowTsSec,
    currentWindKmh,
    currentGustKmh,
    currentWindDirDeg,
    currentWeatherCode,
    currentTempC,
    hourly,
  };
}

/** Find the closest hourly AROME wind sample within ±90 min of targetTs. */
export function getWindAtTimestamp(
  weather: LiveWeatherSnapshot | null,
  targetTs: number,
): HourlyWindPoint | null {
  if (!weather || weather.hourly.length === 0) return null;
  let best: HourlyWindPoint | null = null;
  let bestDist = Infinity;
  for (const pt of weather.hourly) {
    const dist = Math.abs(pt.ts - targetTs);
    if (dist < bestDist) {
      bestDist = dist;
      best = pt;
    }
  }
  return best && bestDist <= 90 * 60 ? best : null;
}

export interface CrossingExposureNote {
  severity: 'info' | 'strong';
  text: string;
}

/**
 * Actionable one-line exposure note for walking the 590 m open pier (only shown when genuinely useful).
 */
export function getCrossingExposureNote(
  weather: LiveWeatherSnapshot | null,
  targetTs: number,
  status: QuayStatus,
): CrossingExposureNote | null {
  const pt = getWindAtTimestamp(weather, targetTs);
  if (!pt) return null;

  const wind = Math.round(pt.windKmh);
  const gust = Math.round(pt.gustKmh);
  const dir = formatCompassFr(pt.windDirDeg);
  const precip = describeWeatherShortFr(pt.weatherCode);

  const isStrongGale = gust >= 55 || wind >= 40;
  const isNoticeableOnPier = gust >= 35 || wind >= 25 || precip !== null;

  if (isStrongGale) {
    const extra = precip ? ` · ${precip}` : '';
    return {
      severity: 'strong',
      text: `Vent fort ${dir} ${wind} km/h (rafales ${gust})${extra} — traversée ou passerelle très exposée`,
    };
  }

  // On Vieux Port with moderate weather, stay quiet so the screen stays calm
  if (status === 'vieux-port') return null;
  if (!isNoticeableOnPier) return null;

  const gustPart = gust >= wind + 10 ? ` (rafales ${gust})` : '';
  const precipPart = precip ? ` · ${precip}` : '';
  return {
    severity: 'info',
    text: `Passerelle exposée : vent ${dir} ${wind} km/h${gustPart}${precipPart}`,
  };
}

export function readCachedWeather(nowTsSec: number): LiveWeatherSnapshot | null {
  try {
    const raw = window.localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveWeatherSnapshot;
    if (!parsed || typeof parsed.fetchedAtTs !== 'number') return null;
    if (nowTsSec - parsed.fetchedAtTs > WEATHER_CACHE_TTL_SEC) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function fetchLiveWeather(
  latitude: number,
  longitude: number,
  nowTsSec: number,
  timeoutMs = 5000,
): Promise<LiveWeatherSnapshot | null> {
  const url =
    `https://api.open-meteo.com/v1/meteofrance?latitude=${latitude}&longitude=${longitude}` +
    `&current=wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code,temperature_2m` +
    `&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code` +
    `&forecast_days=2&timezone=UTC&models=meteofrance_arome_france_hd`;

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json: unknown = await res.json();
    const parsed = parseOpenMeteoWeather(json, nowTsSec);
    if (parsed) {
      try {
        window.localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(parsed));
      } catch {
        // ignore storage quota
      }
    }
    return parsed;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}
