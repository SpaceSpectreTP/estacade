import type { TideExtremum } from '../types';
import { findExtrema, ROSCOFF_MODEL, type HarmonicModel } from './harmonic';

const WINDOW_HALF_SEC = 7 * 3600;

/**
 * Estimate French Brest-scale tidal coefficient (20..120) from a Roscoff High Water
 * height and mean adjacent Low Water height (calibrated on 233 official HWs, MAE 1.5 pts).
 */
export function estimateCoefficient(
  hwHeight: number,
  meanAdjacentLwHeight: number,
  model: HarmonicModel = ROSCOFF_MODEL,
): number {
  const { intercept, hwAboveZ0Weight, rangeWeight } = model.coefficientModel;
  const range = hwHeight - meanAdjacentLwHeight;
  const raw = intercept + hwAboveZ0Weight * (hwHeight - model.z0) + rangeWeight * range;
  return Math.max(20, Math.min(120, Math.round(raw)));
}

/** Attach estimated coefficients to every PM extremum in a list (using adjacent BMs). */
export function attachCoefficients(
  extrema: TideExtremum[],
  model: HarmonicModel = ROSCOFF_MODEL,
): TideExtremum[] {
  const lws = extrema.filter((e) => e.type === 'BM');
  return extrema.map((e) => {
    if (e.type !== 'PM') return e;
    const adj = lws.filter((lw) => Math.abs(lw.ts - e.ts) < 9 * 3600);
    const meanLw =
      adj.length > 0
        ? adj.reduce((acc, lw) => acc + lw.height, 0) / adj.length
        : model.z0 - (e.height - model.z0);
    return {
      ...e,
      coeff: estimateCoefficient(e.height, meanLw, model),
    };
  });
}

/**
 * Find the nearest High Water (PM) to any UTC timestamp tsSec in a continuous
 * [tsSec - 7h, tsSec + 7h] window (immune to midnight & DST calendar boundaries).
 */
export function findNearestHighWater(
  tsSec: number,
  model: HarmonicModel = ROSCOFF_MODEL,
): TideExtremum {
  // Search wider (+/- 14h) so adjacent BMs are always available for coefficient estimation
  const all = attachCoefficients(
    findExtrema(tsSec - 14 * 3600, tsSec + 14 * 3600, model),
    model,
  );
  const hws = all.filter((e) => e.type === 'PM' && Math.abs(e.ts - tsSec) <= WINDOW_HALF_SEC);
  const pool = hws.length > 0 ? hws : all.filter((e) => e.type === 'PM');
  if (pool.length === 0) {
    throw new Error(`No High Water found around timestamp ${tsSec}`);
  }
  let best = pool[0]!;
  let bestDist = Math.abs(best.ts - tsSec);
  for (let i = 1; i < pool.length; i++) {
    const candidate = pool[i]!;
    const dist = Math.abs(candidate.ts - tsSec);
    if (dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }
  return best;
}

/** Get all PM/BM extrema falling within [startTs, endTs] with coefficients attached on PMs. */
export function getWindowExtrema(
  startTs: number,
  endTs: number,
  model: HarmonicModel = ROSCOFF_MODEL,
): TideExtremum[] {
  const padded = attachCoefficients(
    findExtrema(startTs - 9 * 3600, endTs + 9 * 3600, model),
    model,
  );
  return padded.filter((e) => e.ts >= startTs && e.ts < endTs);
}
