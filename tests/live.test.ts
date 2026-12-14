import { describe, expect, it } from 'vitest';
import { parseShomObservations } from '../src/engine/live/shom';
import {
  formatCompassFr,
  getCrossingExposureNote,
  parseOpenMeteoWeather,
} from '../src/engine/live/weather';
import { predictHeight } from '../src/engine/tide/harmonic';

describe('SHOM REFMAR 54 live parser robustness', () => {
  const nowTs = Date.UTC(2026, 11, 14, 10, 0, 0) / 1000;
  const fmt = (ts: number) => new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 19);

  it('computes robust median surge while rejecting single-minute spikes and wrong stations', () => {
    const t1 = nowTs - 600;
    const t2 = nowTs - 480;
    const t3 = nowTs - 360;
    const t4 = nowTs - 300;

    const payload = {
      data: [
        // Wrong station: must be ignored
        { idstation: 55, idsource: 1, value: 9.9, timestamp: fmt(t4) },
        // Valid observations with ~+0.20 m surge
        { idstation: 54, idsource: 1, value: predictHeight(t1) + 0.19, timestamp: fmt(t1) },
        { idstation: 54, idsource: 1, value: predictHeight(t2) + 0.21, timestamp: fmt(t2) },
        // Impossible 4 m sensor glitch: must be discarded by residual filter
        { idstation: 54, idsource: 1, value: predictHeight(t3) + 4.2, timestamp: fmt(t3) },
        // Slight 1-min blip (+0.45 m) softened by median
        { idstation: 54, idsource: 1, value: predictHeight(t4) + 0.45, timestamp: fmt(t4) },
      ],
    };

    const obs = parseShomObservations(payload, nowTs);
    expect(obs).not.toBeNull();
    expect(obs!.stationId).toBe(54);
    expect(obs!.sampleCount).toBe(3);
    expect(obs!.observedAtTs).toBe(t4);
    // Median of [0.19, 0.21, 0.45] is 0.21
    expect(obs!.surgeMeters).toBeCloseTo(0.21, 3);
  });

  it('rejects fewer than 3 distinct timestamps so a lone glitch cannot flip a quay', () => {
    const t1 = nowTs - 300;
    const t2 = nowTs - 240;

    // 1 sample -> null
    expect(
      parseShomObservations(
        [{ idstation: 54, value: predictHeight(t1) - 1.0, timestamp: fmt(t1) }],
        nowTs,
      ),
    ).toBeNull();

    // 2 samples -> null
    expect(
      parseShomObservations(
        [
          { idstation: 54, value: predictHeight(t1) - 0.8, timestamp: fmt(t1) },
          { idstation: 54, value: predictHeight(t2) - 0.8, timestamp: fmt(t2) },
        ],
        nowTs,
      ),
    ).toBeNull();

    // 3 duplicate rows with the same timestamp -> still null (must be 3 distinct timestamps)
    expect(
      parseShomObservations(
        [
          { idstation: 54, value: predictHeight(t1) - 0.8, timestamp: fmt(t1) },
          { idstation: 54, value: predictHeight(t1) - 0.8, timestamp: fmt(t1) },
          { idstation: 54, value: predictHeight(t1) - 0.8, timestamp: fmt(t1) },
        ],
        nowTs,
      ),
    ).toBeNull();
  });

  it('returns null when observations are stale (> 35 min) or future-skewed', () => {
    const staleTs = nowTs - 40 * 60;
    const futureTs = nowTs + 10 * 60;

    expect(
      parseShomObservations(
        [
          { idstation: 54, value: predictHeight(staleTs - 120), timestamp: fmt(staleTs - 120) },
          { idstation: 54, value: predictHeight(staleTs - 60), timestamp: fmt(staleTs - 60) },
          { idstation: 54, value: predictHeight(staleTs), timestamp: fmt(staleTs) },
        ],
        nowTs,
      ),
    ).toBeNull();

    expect(
      parseShomObservations(
        [
          { idstation: 54, value: predictHeight(futureTs), timestamp: fmt(futureTs) },
          { idstation: 54, value: predictHeight(futureTs + 60), timestamp: fmt(futureTs + 60) },
          { idstation: 54, value: predictHeight(futureTs + 120), timestamp: fmt(futureTs + 120) },
        ],
        nowTs,
      ),
    ).toBeNull();
  });
});

describe('Open-Meteo AROME HD wind & pier exposure parser', () => {
  it('maps compass degrees to French cardinals accurately', () => {
    expect(formatCompassFr(0)).toBe('N');
    expect(formatCompassFr(45)).toBe('NE');
    expect(formatCompassFr(90)).toBe('E');
    expect(formatCompassFr(225)).toBe('SO');
    expect(formatCompassFr(270)).toBe('O');
    expect(formatCompassFr(315)).toBe('NO');
    expect(formatCompassFr(359)).toBe('N');
  });

  it('rejects null wind entries instead of coercing to N 0 km/h and allows missing current when hourly exists', () => {
    const nowTs = Date.UTC(2026, 11, 14, 14, 0, 0) / 1000;

    // All null -> null snapshot
    expect(
      parseOpenMeteoWeather(
        {
          current: { wind_speed_10m: null, wind_direction_10m: null },
          hourly: {
            time: ['2026-12-14T14:00'],
            wind_speed_10m: [null],
            wind_direction_10m: [null],
          },
        },
        nowTs,
      ),
    ).toBeNull();

    // Missing `current`, mixed null & valid in `hourly` -> keeps only valid hourly point
    const snap = parseOpenMeteoWeather(
      {
        hourly: {
          time: ['2026-12-14T14:00', '2026-12-14T15:00'],
          wind_speed_10m: [null, 32],
          wind_gusts_10m: [null, 46],
          wind_direction_10m: [null, 270],
          weather_code: [null, 61],
        },
      },
      nowTs,
    );
    expect(snap).not.toBeNull();
    expect(snap!.hourly).toHaveLength(1);
    expect(snap!.hourly[0]!.windKmh).toBe(32);
    expect(snap!.hourly[0]!.windDirDeg).toBe(270);
  });

  it('surfaces exposure notes only when actionable (quiet on calm Vieux Port, clear on windy Estacade)', () => {
    const nowTs = Date.UTC(2026, 11, 14, 14, 0, 0) / 1000;
    const snap = parseOpenMeteoWeather(
      {
        current: {
          wind_speed_10m: 30,
          wind_gusts_10m: 44,
          wind_direction_10m: 310,
          weather_code: 61,
          temperature_2m: 11,
        },
        hourly: {
          time: ['2026-12-14T14:00', '2026-12-14T15:00'],
          wind_speed_10m: [30, 48],
          wind_gusts_10m: [44, 68],
          wind_direction_10m: [310, 290],
          weather_code: [61, 63],
        },
      },
      nowTs,
    );

    expect(snap).not.toBeNull();
    expect(getCrossingExposureNote(snap, nowTs, 'vieux-port')).toBeNull();
    const pierNote = getCrossingExposureNote(snap, nowTs, 'estacade');
    expect(pierNote?.severity).toBe('info');
    expect(pierNote?.text).toContain('NO 30 km/h');
    expect(pierNote?.text).toContain('rafales 44');

    const galeNote = getCrossingExposureNote(snap, nowTs + 3600, 'vieux-port');
    expect(galeNote?.severity).toBe('strong');
    expect(galeNote?.text).toContain('Vent fort');
  });
});
