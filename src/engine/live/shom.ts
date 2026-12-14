import { predictHeight, ROSCOFF_MODEL, type HarmonicModel } from '../tide/harmonic';
import type { LiveSurgeObservation } from '../types';

const SHOM_STATION_ID = 54;
const SHOM_BASE_URL = `https://services.data.shom.fr/maregraphie/observation/json/${SHOM_STATION_ID}`;
const CACHE_KEY = 'estacade:shom-surge-v2';

/** Minimum number of distinct valid timestamps required before trusting a raw source=1 surge reading. */
export const MIN_SHOM_DISTINCT_SAMPLES = 3;
/** Maximum acceptable age (seconds) for a live SHOM observation to still influence forecasts. */
export const MAX_SHOM_OBS_AGE_SEC = 35 * 60;
/** Maximum acceptable residual |h_obs - h_astro| (m) before rejecting a sensor spike. */
export const MAX_PLAUSIBLE_RESIDUAL_METERS = 1.5;
/** Physical plausible range for Roscoff water level above Chart Datum (m). */
const MIN_PLAUSIBLE_HEIGHT_METERS = -1.0;
const MAX_PLAUSIBLE_HEIGHT_METERS = 12.0;

interface RawShomRow {
  idstation?: unknown;
  idsource?: unknown;
  value?: unknown;
  timestamp?: unknown;
}

function parseShomUtcTimestamp(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  // SHOM REFMAR formats timestamps as "YYYY/MM/DD HH:MM:SS" or ISO "YYYY-MM-DDTHH:MM:SSZ" (UTC)
  const normalized = raw.trim().replace(/\//g, '-').replace(' ', 'T');
  const withZone = /(?:Z|[+-]\d{2}:\d{2})$/.test(normalized) ? normalized : `${normalized}Z`;
  const ms = Date.parse(withZone);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Pure parser & spike-resistant median filter for SHOM REFMAR station 54 JSON responses.
 * Rejects wrong station IDs, stale/future timestamps, and single-minute sensor spikes.
 */
export function parseShomObservations(
  payload: unknown,
  nowTsSec: number,
  model: HarmonicModel = ROSCOFF_MODEL,
  stationId: number = SHOM_STATION_ID,
): LiveSurgeObservation | null {
  const rawList: unknown[] = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
      ? ((payload as { data: unknown[] }).data)
      : [];

  if (rawList.length === 0) return null;

  const validPoints: { ts: number; obs: number; astro: number; res: number }[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const row = item as RawShomRow;

    if (row.idstation !== undefined && Number(row.idstation) !== stationId) {
      continue;
    }

    const ts = parseShomUtcTimestamp(row.timestamp);
    if (ts === null) continue;
    // Reject future clock skew > 3 min or observations older than 35 min
    if (ts > nowTsSec + 180 || nowTsSec - ts > MAX_SHOM_OBS_AGE_SEC) {
      continue;
    }

    const obs = Number(row.value);
    if (
      !Number.isFinite(obs) ||
      obs < MIN_PLAUSIBLE_HEIGHT_METERS ||
      obs > MAX_PLAUSIBLE_HEIGHT_METERS
    ) {
      continue;
    }

    const astro = predictHeight(ts, model);
    const res = obs - astro;
    if (Math.abs(res) > MAX_PLAUSIBLE_RESIDUAL_METERS) {
      continue;
    }

    validPoints.push({ ts, obs, astro, res });
  }

  if (validPoints.length < MIN_SHOM_DISTINCT_SAMPLES) return null;

  // Deduplicate by timestamp (keep latest entry per timestamp) and sort chronologically
  const byTs = new Map<number, { ts: number; obs: number; astro: number; res: number }>();
  for (const pt of validPoints) {
    byTs.set(pt.ts, pt);
  }
  const uniquePoints = [...byTs.values()].sort((a, b) => a.ts - b.ts);
  if (uniquePoints.length < MIN_SHOM_DISTINCT_SAMPLES) return null;

  // Keep up to the 5 latest distinct valid readings within 10 min of the newest one
  const latest = uniquePoints[uniquePoints.length - 1]!;
  const recentWindow = uniquePoints.filter((p) => latest.ts - p.ts <= 10 * 60).slice(-5);
  if (recentWindow.length < MIN_SHOM_DISTINCT_SAMPLES) return null;

  const robustSurge = median(recentWindow.map((p) => p.res));

  return {
    stationId,
    observedAtTs: latest.ts,
    observedHeightMeters: latest.astro + robustSurge,
    astroHeightMeters: latest.astro,
    surgeMeters: robustSurge,
    sampleCount: recentWindow.length,
    fromCache: false,
  };
}

function formatShomQueryDate(tsSec: number): string {
  // SHOM accepts ISO UTC strings: YYYY-MM-DDTHH:MM:SSZ
  return new Date(tsSec * 1000).toISOString().slice(0, 19) + 'Z';
}

export function readCachedShomSurge(nowTsSec: number): LiveSurgeObservation | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveSurgeObservation;
    if (
      !parsed ||
      typeof parsed.observedAtTs !== 'number' ||
      typeof parsed.surgeMeters !== 'number' ||
      !Number.isFinite(parsed.surgeMeters)
    ) {
      return null;
    }
    if (nowTsSec - parsed.observedAtTs > MAX_SHOM_OBS_AGE_SEC || parsed.observedAtTs > nowTsSec + 180) {
      return null;
    }
    return { ...parsed, fromCache: true };
  } catch {
    return null;
  }
}

function writeCachedShomSurge(obs: LiveSurgeObservation): void {
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(obs));
  } catch {
    // ignore private-mode quota errors
  }
}

/**
 * Fetch latest 30 minutes of 1-minute live readings from SHOM REFMAR Station 54 (Roscoff).
 * Direct browser CORS (Access-Control-Allow-Origin: *), Etalab 2.0 Open Licence, 5s timeout.
 */
export async function fetchLiveShomSurge(
  nowTsSec: number,
  timeoutMs = 5000,
): Promise<LiveSurgeObservation | null> {
  const startSec = nowTsSec - 35 * 60;
  const endSec = nowTsSec + 60;
  const url = `${SHOM_BASE_URL}?sources=1&dtStart=${encodeURIComponent(
    formatShomQueryDate(startSec),
  )}&dtEnd=${encodeURIComponent(formatShomQueryDate(endSec))}`;

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json: unknown = await res.json();
    const obs = parseShomObservations(json, nowTsSec);
    if (obs) {
      writeCachedShomSurge(obs);
    }
    return obs;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}
