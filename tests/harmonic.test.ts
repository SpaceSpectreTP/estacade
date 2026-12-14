import { describe, expect, it } from 'vitest';
import crossCheck from './fixtures/roscoff-cross-check.json';
import refmarHeldOut from './fixtures/roscoff-refmar-30d-hw.json';
import { findExtrema, predictHeight } from '../src/engine/tide/harmonic';
import { getWindowExtrema } from '../src/engine/tide/window';
import { parisDateTimeToUnix } from '../src/engine/time/paris';

// Official SHOM High Waters (PM) for Roscoff from maree.info/72 (Dec 14-20, 2026, CET UTC+1)
const MAREE_INFO_DEC_2026_HW: Array<{ date: string; time: string; height: number; coef: number }> = [
  { date: '2026-12-14', time: '08:48', height: 7.93, coef: 60 },
  { date: '2026-12-14', time: '21:10', height: 7.54, coef: 57 },
  { date: '2026-12-15', time: '09:27', height: 7.7, coef: 55 },
  { date: '2026-12-15', time: '21:53', height: 7.32, coef: 52 },
  { date: '2026-12-16', time: '10:13', height: 7.46, coef: 49 },
  { date: '2026-12-16', time: '22:43', height: 7.13, coef: 47 },
  { date: '2026-12-17', time: '11:06', height: 7.27, coef: 45 },
  { date: '2026-12-17', time: '23:42', height: 7.03, coef: 44 },
  { date: '2026-12-18', time: '12:09', height: 7.18, coef: 44 },
  { date: '2026-12-19', time: '00:48', height: 7.08, coef: 45 },
  { date: '2026-12-19', time: '13:17', height: 7.25, coef: 48 },
  { date: '2026-12-20', time: '01:57', height: 7.31, coef: 51 },
  { date: '2026-12-20', time: '14:26', height: 7.49, coef: 55 },
];

describe('harmonic tide engine (Roscoff REFMAR 54)', () => {
  it('matches Python fitter to < 0.01 cm across 1,000 timestamps (2026-2028)', () => {
    let maxDiffMeters = 0;
    for (const sample of crossCheck) {
      const predicted = predictHeight(sample.ts);
      const diff = Math.abs(predicted - sample.h);
      if (diff > maxDiffMeters) maxDiffMeters = diff;
    }
    expect(crossCheck.length).toBe(1000);
    expect(maxDiffMeters).toBeLessThan(0.0001); // < 0.01 cm (100x tighter than 1 cm)
  });

  it('predicts High Water times within median < 5 min and p95 < 10 min vs maree.info/72', () => {
    const startTs = parisDateTimeToUnix('2026-12-13', '20:00');
    const endTs = parisDateTimeToUnix('2026-12-21', '04:00');
    const extrema = getWindowExtrema(startTs, endTs);
    const hws = extrema.filter((e) => e.type === 'PM');

    const timeErrorsMin: number[] = [];
    const coefErrors: number[] = [];

    for (const ref of MAREE_INFO_DEC_2026_HW) {
      const refTs = parisDateTimeToUnix(ref.date, ref.time);
      const nearest = hws.reduce((best, cur) =>
        Math.abs(cur.ts - refTs) < Math.abs(best.ts - refTs) ? cur : best,
      );
      timeErrorsMin.push(Math.abs(nearest.ts - refTs) / 60);
      coefErrors.push(Math.abs((nearest.coeff ?? 0) - ref.coef));
    }

    const sortedTime = [...timeErrorsMin].sort((a, b) => a - b);
    const median = sortedTime[Math.floor(sortedTime.length / 2)]!;
    const p95 = sortedTime[Math.min(sortedTime.length - 1, Math.ceil(sortedTime.length * 0.95) - 1)]!;
    const maxErr = sortedTime[sortedTime.length - 1]!;
    const maxCoefErr = Math.max(...coefErrors);

    expect(median).toBeLessThan(5);
    expect(p95).toBeLessThan(10);
    expect(maxErr).toBeLessThan(6);
    expect(maxCoefErr).toBeLessThanOrEqual(4);
  });

  it('meets HW timing release gate (median < 5 min, p95 < 10 min) on >= 30 distinct held-out REFMAR 2026 days', () => {
    const distinctDays = new Set(refmarHeldOut.map((r) => r.utcDate));
    expect(distinctDays.size).toBeGreaterThanOrEqual(30);

    const minTs = Math.min(...refmarHeldOut.map((r) => r.obsHwTs)) - 12 * 3600;
    const maxTs = Math.max(...refmarHeldOut.map((r) => r.obsHwTs)) + 12 * 3600;
    const predHws = findExtrema(minTs, maxTs).filter((e) => e.type === 'PM');

    const errorsMin = refmarHeldOut.map((obs) => {
      const nearest = predHws.reduce((best, cur) =>
        Math.abs(cur.ts - obs.obsHwTs) < Math.abs(best.ts - obs.obsHwTs) ? cur : best,
      );
      return Math.abs(nearest.ts - obs.obsHwTs) / 60;
    });

    const sorted = [...errorsMin].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)]!;
    const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]!;

    expect(median).toBeLessThan(5);
    expect(p95).toBeLessThan(10);
  });

  it('detects spring tides >= 95 during equinox March 2027', () => {
    const startTs = parisDateTimeToUnix('2027-03-08', '00:00');
    const endTs = parisDateTimeToUnix('2027-03-13', '00:00');
    const extrema = getWindowExtrema(startTs, endTs);
    const maxCoef = Math.max(...extrema.filter((e) => e.type === 'PM').map((e) => e.coeff ?? 0));
    expect(maxCoef).toBeGreaterThanOrEqual(95);
    expect(findExtrema(startTs, endTs).length).toBeGreaterThanOrEqual(18);
  });
});
